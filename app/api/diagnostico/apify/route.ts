// Diagnóstico de Apify (Fer, 28/10: la búsqueda de precio de mercado devolvía vacías casi todas las búsquedas). La llama
// la base (pg_net) con ?clave= (tabla erp_llave) y la respuesta se lee de net._http_response. Sin llaves en la respuesta.
//   · ?accion=runs&ids=a,b,c: de cada corrida, estado, mensaje, entrada, cuántos resultados y el final del registro (sólo lee);
//   · ?accion=probar&q=texto: corre una búsqueda con la entrada de siempre y con la dirección del listado de Mercado Libre,
//     hasta 30 resultados cada una (unos centavos), y cuenta lo que trae cada forma;
//   · ?accion=tienda&q=mercado libre: las herramientas de la tienda de Apify que coinciden (nombre, usuarios, precio);
//   · ?accion=actor&actor=usuario~nombre&q=texto: corre esa herramienta con la entrada armada desde su esquema (hasta 20
//     resultados, tope US$ 0,25) y dice cuántos trajo, cuánto costó, el mensaje de estado y un ejemplo;
//   · ?accion=modelos: corre el banco de prueba de la IA de vendedores referentes con cada modelo (lib/compras/referentes-banco.ts);
//   · POST {accion: leer | ganancia}: leer publicaciones por link con Apify; recalcular la ganancia de una lista de SKU;
//   · POST {accion: seguidas, org, ids}: relee ya esas seguidas (aunque el producto no esté a la venta y aunque se hayan leído
//     hace poco), como «Leer ahora»; Fer, 1/12: lectura de todo C008/C009 antes de que Rodrigo revise;
//   · ?accion=cruce&org=uuid: rearma el cruce de Vendedores referentes (lib/compras/referentes.ts) sin gastar en Apify.

import { after } from "next/server";
import { pool } from "@/db";
import { ACTOR_ML, apifyToken, correrActor, correrConEntrada } from "@/lib/apify";
import { armarCruce } from "@/lib/compras/referentes";
import { candidatos, correrBanco } from "@/lib/compras/referentes-banco";
import { recalcularGanancia } from "@/lib/compras/sugerencia";
import { leerSeguidas } from "@/lib/seguimiento";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const API = "https://api.apify.com/v2";
const ACTOR = "scrapesage~mercadolibre-scraper";

/** POST (misma clave): {accion: "leer", urls: [...]} lee esas publicaciones con Apify (precio, título, vendedor, si hay stock);
 *  {accion: "ganancia", org, items: [{sku, fob, precio}]} recalcula la ganancia con la cuenta de Sugerencia de compra. */
export async function POST(req: Request) {
  const clave = new URL(req.url).searchParams.get("clave");
  const ok = clave ? await pool.query("select 1 from erp_llave where id = 1 and clave = $1", [clave]) : null;
  if (!ok?.rowCount) return new Response("No", { status: 403 });
  const b = await req.json().catch(() => ({})) as { accion?: string; urls?: string[]; org?: string; via?: string; items?: { sku: string; fob: number | null; precio: number }[]; ids?: number[] };
  try {
    if (b.accion === "seguidas" && b.org && b.ids?.length) {
      // De a 20 (una vuelta de Apify en paralelo); se empiezan tandas sólo durante 90 s, así ninguna pasa los 300 s. Lo que
      // queda se manda a otra llamada a esta misma dirección (encadenada), hasta terminar.
      const ids = b.ids.filter((x) => Number.isInteger(x) && x > 0).slice(0, 5000);
      const fin = Date.now() + 90_000;
      const tot = { catalogo: 0, comunes: 0, sinPresupuesto: 0 };
      let hechas = 0;
      while (hechas < ids.length && Date.now() < fin) {
        // Varias cadenas pueden correr a la vez sobre la misma lista: se salta lo que otra ya intentó en los últimos 30 minutos.
        const tanda = ids.slice(hechas, hechas + 20);
        const frescas = new Set((await pool.query<{ id: number }>("select id::int from seguimiento_pub where id = any($1::bigint[]) and intento_ts > now() - interval '30 minutes'", [tanda])).rows.map((x) => x.id));
        const leer = tanda.filter((x) => !frescas.has(x));
        const r = leer.length ? await leerSeguidas(b.org, { ids: leer, todas: true }) : { catalogo: 0, comunes: 0, sinPresupuesto: 0 };
        tot.catalogo += r.catalogo; tot.comunes += r.comunes; tot.sinPresupuesto += r.sinPresupuesto;
        hechas += 20;
      }
      const resto = ids.slice(hechas);
      if (resto.length && !tot.sinPresupuesto) {
        after(() => fetch(req.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...b, ids: resto }), signal: AbortSignal.timeout(15_000) }).catch(() => {}));
      }
      return Response.json({ ...tot, hechas: Math.min(hechas, ids.length), quedan: resto.length });
    }
    // {accion: "recibir", org, recepcion}: recibe todas las cajas pendientes de una recepción de orden de compra (Fer, 4/12: C009).
    if (b.accion === "recibir" && b.org) {
      const { recibirCaja } = await import("@/lib/deposito/recepcion");
      const recId = Number((b as { recepcion?: number }).recepcion);
      const r = await pool.query<{ id: number; usuario_id: string }>(`select k.id::int, r.usuario_id from recepcion r join orden_compra_caja k on k.orden_id = r.orden_compra_id
        where r.id = $1 and r.organizacion_id = $2 and k.recibida_ts is null order by k.numero`, [recId, b.org]);
      const hechas = [];
      for (const k of r.rows) hechas.push(await recibirCaja(b.org, recId, k.id, {}, k.usuario_id));
      return Response.json({ hechas });
    }
    // {accion: "cotizar_pedido_ia", org, pedido}: lo que le contesta a Estela cotizar_pedido (sólo lee; Fer, 22/12).
    if (b.accion === "cotizar_pedido_ia" && b.org) {
      const { tiendaDeOrg } = await import("@/lib/tienda/tienda");
      const { cotizarPedidoIa } = await import("@/lib/mensajes/pedido-ia");
      const t = await tiendaDeOrg(b.org);
      return Response.json({ texto: t ? await cotizarPedidoIa(b.org, t, (b as { pedido?: Record<string, unknown> }).pedido ?? {}) : "sin tienda" });
    }
    // {accion: "reglas", org, aplicar}: reglas por defecto para todos los productos (Fer, 4/12; lib/seguimiento/regla.ts).
    if (b.accion === "reglas" && b.org) {
      const { reglasPorDefecto } = await import("@/lib/seguimiento/regla");
      return Response.json(await reglasPorDefecto(b.org, (b as { aplicar?: boolean }).aplicar === true));
    }
    if (b.accion === "ganancia" && b.org && b.items?.length) return Response.json(await recalcularGanancia(b.org, b.items.slice(0, 500), { via: b.via === "avion" ? "avion" : undefined }));
    if (b.accion === "leer" && b.urls?.length) {
      const urls = b.urls.filter((u) => /^https:\/\/[\w.]*mercadolibre\.com\.ar\//.test(u)).slice(0, 60);
      const c = await correrConEntrada(ACTOR_ML, { mode: "product", country: "AR", productUrls: urls, maxItems: urls.length,
        includeReviews: false, includeQuestions: false, includeVariations: false }, { max: urls.length, esperaSeg: 240, topeUsd: 0.5 });
      return Response.json({ estado: c.estado, error: c.error, mensaje: c.mensaje, costo: c.costoUsd, filas: (c.items as Record<string, unknown>[]).map((x) => ({
        url: x.url, entrada: x.inputUrl ?? x.startUrl ?? null, id: x.itemId ?? x.id, titulo: x.title, precio: x.price, original: x.originalPrice ?? x.oldPrice ?? null,
        vendedor: x.sellerName ?? x.seller, disponible: x.availability ?? null, catalogo: x.catalogProductId ?? null })) });
    }
    return Response.json({ error: "accion: leer o ganancia" });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const clave = q.get("clave");
  const ok = clave ? await pool.query("select 1 from erp_llave where id = 1 and clave = $1", [clave]) : null;
  if (!ok?.rowCount) return new Response("No", { status: 403 });
  const org = q.get("org") ?? "";
  if (q.get("accion") === "cruce" && /^[0-9a-f-]{36}$/i.test(org)) return Response.json(await armarCruce(org));
  if (q.get("accion") === "modelos") return Response.json(await Promise.all(candidatos().map(correrBanco)));
  // ?accion=ml&ruta=/products/MLA…/items?limit=5 (Fer, 2/12: los catálogos contestan 403): el mismo GET con cada cuenta
  // de Mercado Libre y sin llave, con el estado y el comienzo de la respuesta. Sólo lectura y sólo rutas de productos e ítems.
  if (q.get("accion") === "ml" && /^\/(products|items|users\/me)[\w/?=&.,-]*$/.test(q.get("ruta") ?? "")) {
    const ruta = q.get("ruta")!;
    const { ml } = await import("@/lib/mercadolibre/api");
    const cuentas = (await pool.query<{ id: number; nickname: string | null; organizacion_id: string }>("select id::int, nickname, organizacion_id from meli_cuenta order by id")).rows;
    const salida: unknown[] = [];
    for (const c of cuentas) {
      const cuenta = await (await import("@/lib/mercadolibre/api")).cuentaPorId(c.organizacion_id, c.id);
      if (!cuenta) continue;
      const r = await ml(cuenta, "GET", ruta);
      salida.push({ cuenta: c.nickname, status: r.status, datos: JSON.stringify(r.datos).slice(0, 600) });
    }
    const sin = await fetch(`https://api.mercadolibre.com${ruta}`, { headers: { accept: "application/json" }, cache: "no-store" }).catch(() => null);
    salida.push({ cuenta: "(sin llave)", status: sin?.status ?? 0, datos: sin ? (await sin.text()).slice(0, 600) : null });
    return Response.json(salida);
  }
  const token = apifyToken();
  if (!token) return Response.json({ error: "Falta APIFY_TOKEN" });
  try {
    if (q.get("accion") === "runs") {
      const ids = (q.get("ids") ?? "").split(",").filter((x) => /^[A-Za-z0-9]{10,}$/.test(x)).slice(0, 10);
      return Response.json(await Promise.all(ids.map(async (id) => {
        const run = await fetch(`${API}/actor-runs/${id}?token=${token}`, { cache: "no-store" }).then((r) => r.json()).then((x) => x.data).catch((e) => ({ error: String(e) }));
        const entrada = run?.defaultKeyValueStoreId
          ? await fetch(`${API}/key-value-stores/${run.defaultKeyValueStoreId}/records/INPUT?token=${token}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) : null;
        const registro = await fetch(`${API}/logs/${id}?token=${token}`, { cache: "no-store" }).then((r) => r.text()).catch(() => "");
        return {
          id, estado: run?.status, mensaje: run?.statusMessage, inicio: run?.startedAt, fin: run?.finishedAt, costo: run?.usageTotalUsd,
          resultados: run?.stats?.resultCount ?? null, actor: run?.actId, version: run?.buildNumber, entrada,
          registro: registro.split("\n").filter(Boolean).slice(-40).join("\n").replace(/token=[^&\s]+/g, "token=…"),
        };
      })));
    }
    if (q.get("accion") === "probar") {
      const texto = (q.get("q") ?? "").slice(0, 80);
      const formas: [string, Record<string, unknown>][] = [
        ["searchQueries", { site: "MLA", searchQueries: [texto], maxItems: 30, maxPagesPerQuery: 1, includeProductDetails: false }],
        ["startUrls listado", { site: "MLA", startUrls: [{ url: `https://listado.mercadolibre.com.ar/${encodeURIComponent(texto.toLowerCase().replace(/\s+/g, "-"))}` }], maxItems: 30, maxPagesPerQuery: 1, includeProductDetails: false }],
      ];
      return Response.json(await Promise.all(formas.map(async ([nombre, entrada]) => {
        const c = await correrConEntrada(ACTOR, entrada, { max: 30, esperaSeg: 150, topeUsd: 0.2 });
        return { forma: nombre, runId: c.runId, estado: c.estado, error: c.error, costo: c.costoUsd, resultados: c.items.length,
          ejemplo: (c.items as Record<string, unknown>[]).slice(0, 3).map((x) => ({ titulo: x.title, precio: x.price, url: x.url })) };
      })));
    }
    if (q.get("accion") === "tienda") {
      const r = await fetch(`${API}/store?search=${encodeURIComponent(q.get("q") ?? "mercado libre")}&limit=40&token=${token}`, { cache: "no-store" }).then((x) => x.json());
      return Response.json((r?.data?.items ?? []).map((x: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
        actor: `${x.username}~${x.name}`, titulo: x.title, usuarios: x.stats?.totalUsers, usuarios30: x.stats?.totalUsers30Days,
        modificado: x.modifiedAt, precio: x.currentPricingInfo ?? null,
      })));
    }
    if (q.get("accion") === "actor") {
      const actor = q.get("actor") ?? "";
      if (!/^[\w.-]+~[\w.-]+$/.test(actor)) return Response.json({ error: "actor inválido" });
      const r = await correrActor(actor, (q.get("q") ?? "").slice(0, 80), 20, 180);
      const run = r.runId ? await fetch(`${API}/actor-runs/${r.runId}?token=${token}`, { cache: "no-store" }).then((x) => x.json()).then((x) => x.data).catch(() => null) : null;
      const items = (r.items ?? []) as Record<string, unknown>[];
      return Response.json({ actor, ok: r.ok, error: r.error, estado: r.estado, mensaje: run?.statusMessage, costo: r.costo_usd, segundos: r.segundos,
        cantidad: r.cantidad, entrada: r.entrada, precio: r.precio, claves: items[0] ? Object.keys(items[0]).slice(0, 40) : [],
        ejemplo: items.slice(0, 3).map((x) => ({ titulo: x.title ?? x.name, precio: x.price ?? x.currentPrice, url: x.url ?? x.permalink ?? x.link })) });
    }
    if (q.get("accion") === "esquema") {
      // El esquema de entrada de una herramienta (para ver sus modos y campos).
      const actor = q.get("actor") ?? "";
      if (!/^[\w.-]+~[\w.-]+$/.test(actor)) return Response.json({ error: "actor inválido" });
      const info = await fetch(`${API}/acts/${actor}?token=${token}`, { cache: "no-store" }).then((x) => x.json()).then((x) => x.data);
      const build = info?.taggedBuilds?.latest?.buildId
        ? await fetch(`${API}/actor-builds/${info.taggedBuilds.latest.buildId}?token=${token}`, { cache: "no-store" }).then((x) => x.json()).then((x) => x.data) : null;
      const crudo = build?.inputSchema ?? build?.actorDefinition?.input;
      const esquema = typeof crudo === "string" ? JSON.parse(crudo) : crudo;
      return Response.json(Object.fromEntries(Object.entries((esquema?.properties ?? {}) as Record<string, Record<string, unknown>>).map(([k, c]) =>
        [k, { tipo: c.type, opciones: c.enum, defecto: c.default, ayuda: String(c.description ?? "").slice(0, 200) }])));
    }
    if (q.get("accion") === "correr") {
      // Una herramienta con la entrada exacta (JSON en ?entrada=), hasta 30 resultados y tope US$ 0,25.
      const actor = q.get("actor") ?? "";
      if (!/^[\w.-]+~[\w.-]+$/.test(actor)) return Response.json({ error: "actor inválido" });
      const t0 = Date.now();
      const c = await correrConEntrada(actor, JSON.parse(q.get("entrada") ?? "{}"), { max: 30, esperaSeg: 200, topeUsd: 0.25 });
      const items = c.items as Record<string, unknown>[];
      return Response.json({ actor, estado: c.estado, mensaje: c.mensaje, error: c.error, costo: c.costoUsd, cobros: c.cobros, segundos: Math.round((Date.now() - t0) / 1000),
        cantidad: items.length, ejemplo: items.slice(0, 2).map((x) => ({ titulo: x.title ?? x.name, precio: x.price, vendedor: x.sellerName ?? x.vendor_name, url: x.url ?? x.url_item })),
        // Los campos de cada resultado (sin textos largos), para ver qué trae.
        filas: items.slice(0, 5).map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => typeof v !== "object" || v === null).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 120) : v]))) });
    }
    return Response.json({ error: "accion: runs, probar, tienda, actor o correr" });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
