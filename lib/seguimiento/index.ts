// Seguimiento de publicaciones de la competencia (pedido de Fer, 10/10;
// tablas en db/seguimiento.sql). En cada producto se eligen publicaciones de
// otros vendedores y Laucen las relee cada tantos días: precio, estado, tipo
// de publicación, vendedor, envío. Más adelante, reglas de precio.
//
// Mercado Libre no deja buscar ni leer publicaciones ajenas por la API
// (probado de todas las maneras, bitácora: prueba 35 de /admin/meli), así que:
// - Buscar para elegir: Apify (ACTOR_ML de lib/apify.ts), unos
//   unos US$ 0,06 por búsqueda de 50 resultados. Se guarda la última por producto.
// - Leer las seguidas de catálogo: la API (/products/{id}/items), gratis.
// - Leer las seguidas comunes: Apify (ACTOR_ML, modo «product»), por su dirección.
// Todo lo pago respeta el tope mensual (config 'seguimiento').

import { DIAS_VIGENCIA } from "@/lib/seguimiento/regla-calculo";
import { consulta, una, enTransaccion, ErrorErp } from "@/lib/erp/base";
import { ACTOR_ML, correrConEntrada, costosFinales, entradaBusquedaMl } from "@/lib/apify";
import { ml, cuentasDe, type CuentaMl } from "@/lib/mercadolibre/api";
import { revisarReglasDe } from "@/lib/seguimiento/regla";
import { SQL_A_LA_VENTA } from "@/lib/seguimiento/a-la-venta";

// Lo que cobra el actor (bitácora #102): US$ 2 cada 1.000 resultados; con el detalle de cada publicación, 8.
const POR_RESULTADO = { busqueda: 0.0012, lectura: 0.004 };

// ── Configuración general ───────────────────────────────────

/** `demoraDias`: una publicación que tarda más que esto en llegar no compite (se esconde en la búsqueda y se marca en rojo). */
/** `autoMax`: cuántas publicaciones comparables sigue sola la búsqueda de precio de mercado en cada producto (0 = ninguna). */
/** `pausadasDias` / `pausadasMeses` (Fer, 22/10): una publicación de la competencia que está pausada se relee cada
 *  `pausadasDias`, y después de `pausadasMeses` pausada deja de releerse sola hasta que alguien toca «Reanudar» (0 = nunca deja). */
/** `importantesDias` / `importanteUsd` (Fer, 14/12): en un producto con la regla de precio prendida y al menos `importanteUsd`
 *  de stock (a costo), las seguidas que usa la regla se leen cada `importantesDias`; en los demás, cada `frecuenciaDias`. */
export type ConfigSeguimiento = { frecuenciaDias: number; topeUsd: number; demoraDias: number; autoMax: number; pausadasDias: number; pausadasMeses: number; importantesDias: number; importanteUsd: number;
  /** Día en que arranca el mes de gasto (Fer, 21/12): el del período de facturación de Apify, en hora UTC, para que el tope
   *  cuente lo mismo que Apify. 1 = mes calendario. */
  diaCorte: number };
export const CONFIG_DEFECTO: ConfigSeguimiento = { frecuenciaDias: 7, topeUsd: 30, demoraDias: 10, autoMax: 8, pausadasDias: 30, pausadasMeses: 3, importantesDias: 3, importanteUsd: 100, diaCorte: 1 };

export async function configSeguimiento(org: string): Promise<ConfigSeguimiento> {
  const r = await una<{ valor: { frecuencia_dias?: number; tope_usd?: number; demora_dias?: number; auto_max?: number; pausadas_dias?: number; pausadas_meses?: number; importantes_dias?: number; importante_usd?: number; dia_corte?: number } }>(
    "select valor from config_org where organizacion_id = $1 and clave = 'seguimiento'", [org]).catch(() => null);
  return {
    frecuenciaDias: Number(r?.valor?.frecuencia_dias) > 0 ? Number(r!.valor.frecuencia_dias) : CONFIG_DEFECTO.frecuenciaDias,
    topeUsd: r?.valor?.tope_usd != null && Number(r.valor.tope_usd) >= 0 ? Number(r.valor.tope_usd) : CONFIG_DEFECTO.topeUsd,
    demoraDias: Number(r?.valor?.demora_dias) > 0 ? Number(r!.valor.demora_dias) : CONFIG_DEFECTO.demoraDias,
    autoMax: r?.valor?.auto_max != null && Number(r.valor.auto_max) >= 0 ? Number(r.valor.auto_max) : CONFIG_DEFECTO.autoMax,
    pausadasDias: Number(r?.valor?.pausadas_dias) > 0 ? Number(r!.valor.pausadas_dias) : CONFIG_DEFECTO.pausadasDias,
    pausadasMeses: r?.valor?.pausadas_meses != null && Number(r.valor.pausadas_meses) >= 0 ? Number(r.valor.pausadas_meses) : CONFIG_DEFECTO.pausadasMeses,
    importantesDias: Number(r?.valor?.importantes_dias) > 0 ? Number(r!.valor.importantes_dias) : CONFIG_DEFECTO.importantesDias,
    importanteUsd: r?.valor?.importante_usd != null && Number(r.valor.importante_usd) >= 0 ? Number(r.valor.importante_usd) : CONFIG_DEFECTO.importanteUsd,
    diaCorte: Number.isInteger(Number(r?.valor?.dia_corte)) && Number(r!.valor.dia_corte) >= 1 && Number(r!.valor.dia_corte) <= 28 ? Number(r!.valor.dia_corte) : CONFIG_DEFECTO.diaCorte,
  };
}

export async function guardarConfigSeguimiento(org: string, c: ConfigSeguimiento): Promise<void> {
  if (!Number.isInteger(c.frecuenciaDias) || c.frecuenciaDias < 1 || c.frecuenciaDias > 90) throw new ErrorErp("Cada cuántos días: de 1 a 90.");
  if (!(c.topeUsd >= 0) || c.topeUsd > 1000) throw new ErrorErp("El tope de gasto va de US$ 0 a US$ 1.000 por mes.");
  if (!Number.isInteger(c.demoraDias) || c.demoraDias < 1 || c.demoraDias > 120) throw new ErrorErp("«No compite si tarda más de»: de 1 a 120 días.");
  if (!Number.isInteger(c.autoMax) || c.autoMax < 0 || c.autoMax > 30) throw new ErrorErp("«Seguir solas por producto»: de 0 a 30.");
  if (!Number.isInteger(c.pausadasDias) || c.pausadasDias < 1 || c.pausadasDias > 365) throw new ErrorErp("«Pausadas: leer cada»: de 1 a 365 días.");
  if (!Number.isInteger(c.pausadasMeses) || c.pausadasMeses < 0 || c.pausadasMeses > 36) throw new ErrorErp("«Pausadas: dejar de leer después de»: de 0 a 36 meses (0 = nunca).");
  if (!Number.isInteger(c.importantesDias) || c.importantesDias < 1 || c.importantesDias > c.frecuenciaDias) throw new ErrorErp("«Con mucho stock: leer cada»: de 1 día a lo de «Leer cada».");
  if (!(c.importanteUsd >= 0) || c.importanteUsd > 1_000_000) throw new ErrorErp("«Mucho stock desde»: de US$ 0 en adelante.");
  if (!Number.isInteger(c.diaCorte) || c.diaCorte < 1 || c.diaCorte > 28) throw new ErrorErp("«El mes de gasto empieza el día»: del 1 al 28.");
  if (c.frecuenciaDias + 1 > DIAS_VIGENCIA) throw new ErrorErp(`«Leer cada» va hasta ${DIAS_VIGENCIA - 1} días: la regla de precio usa lecturas de hasta ${DIAS_VIGENCIA} días.`);
  await consulta(`
    insert into config_org (organizacion_id, clave, valor) values ($1, 'seguimiento', $2::jsonb)
    on conflict (coalesce(organizacion_id, ''), clave) do update set valor = excluded.valor, actualizado_ts = now()`,
    [org, JSON.stringify({ frecuencia_dias: c.frecuenciaDias, tope_usd: c.topeUsd, demora_dias: c.demoraDias, auto_max: c.autoMax, pausadas_dias: c.pausadasDias, pausadas_meses: c.pausadasMeses, importantes_dias: c.importantesDias, importante_usd: c.importanteUsd, dia_corte: c.diaCorte })]);
}

/** Desde cuándo cuenta el mes de gasto: el último día «diaCorte» a las 0 h UTC, como el período de facturación de Apify. Pura. */
export function inicioPeriodo(ahora: Date, diaCorte: number): Date {
  const a = ahora.getUTCFullYear(), m = ahora.getUTCMonth();
  const este = new Date(Date.UTC(a, m, diaCorte));
  return ahora >= este ? este : new Date(Date.UTC(a, m - 1, diaCorte));
}

/** Lo gastado en Apify por el seguimiento en el mes de gasto (desde `inicioPeriodo`). */
export async function gastoDelMes(org: string): Promise<number> {
  const { diaCorte } = await configSeguimiento(org);
  const r = await una<{ usd: number }>(`
    select coalesce(sum(costo_usd), 0)::float8 usd from seguimiento_corrida where organizacion_id = $1 and ts >= $2`,
    [org, inicioPeriodo(new Date(), diaCorte).toISOString()]);
  return Number(r?.usd ?? 0);
}

/** Apify asienta el cobro un rato después de la corrida: se relee el costo de las de los últimos días
 *  (nunca por debajo de lo que cobra por resultado), así el tope cuenta bien. */
export async function asentarCostos(org: string): Promise<void> {
  const filas = await consulta<{ id: number; run_id: string; tipo: "busqueda" | "lectura"; publicaciones: number }>(`
    select id::int, run_id, tipo, publicaciones from seguimiento_corrida
     where organizacion_id = $1 and run_id is not null and ts > now() - interval '3 days' and ts < now() - interval '3 minutes'`, [org]);
  if (!filas.length) return;
  const finales = await costosFinales(filas.map((f) => f.run_id));
  for (const f of filas) {
    const usd = Math.max(finales[f.run_id]?.usd ?? 0, f.publicaciones * POR_RESULTADO[f.tipo]);
    await consulta("update seguimiento_corrida set costo_usd = $2 where id = $1 and coalesce(costo_usd, 0) <> $2", [f.id, usd]);
  }
}

const costoDe = (tipo: "busqueda" | "lectura", usd: number | null, n: number) => Math.max(usd ?? 0, n * POR_RESULTADO[tipo]);

export async function quedaParaGastar(org: string): Promise<number> {
  await asentarCostos(org).catch(() => {});
  const [c, g] = await Promise.all([configSeguimiento(org), gastoDelMes(org)]);
  return Math.max(0, c.topeUsd - g);
}

// ── Lo que trae Apify de una publicación ────────────────────

export type PubEncontrada = {
  itemId: string; catalogoId: string | null; titulo: string; foto: string | null; permalink: string | null;
  vendedor: string | null; tiendaOficial: boolean | null; precio: number | null; precioOriginal: number | null; moneda: string | null;
  cuotas: string | null; envioGratis: boolean | null; publicidad: boolean; estado: string | null; tipoPublicacion: string | null;
  /** El resultado de la búsqueda es un producto de catálogo (no una publicación): se abre en sus vendedores por la API. */
  esCatalogo?: boolean;
  vendedorId?: number | null;
  /** En cuántos días llega (a un código postal de Capital), de las opciones de envío de ML. */
  entregaDias?: number | null;
  propia?: boolean;
  /** Vendedor de afuera o entrega internacional: no se compara (le faltan los impuestos). */
  internacional?: boolean;
};

/** ¿Es un pack o varias unidades? («Pack de 2», «5 X …», «x10», «kit», «combo», «lote», «10 unidades»). Pura. */
export function esPack(titulo: string): boolean {
  return /\b(pack|kit|combo|lote|set)\b|\b\d+\s*x\s|\bx\s*\d+\b|\b\d+\s*(unidades|unid|uds|u)\b/i.test(titulo);
}

const palabras = (t: string) => new Set(t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1));

/** Cuánto se parece un título al nuestro (0 a 1: palabras del nuestro que están en el otro). Pura. */
export function parecido(nuestro: string, otro: string): number {
  const a = palabras(nuestro), b = palabras(otro);
  if (!a.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / a.size;
}

const txt = (x: Record<string, unknown>, ...k: string[]) => {
  for (const c of k) {
    const v = x[c];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  }
  return null;
};
const num = (v: unknown) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const bool = (v: unknown) => (typeof v === "boolean" ? v : null);

/** Un resultado de Apify como publicación para seguir (null si no se reconoce su número). Pura. */
export function aPubEncontrada(x: Record<string, unknown>): PubEncontrada | null {
  const url = txt(x, "url", "permalink", "productUrl", "link");
  // La publicación: MLA… (9 cifras o más) o, la de un «producto de vendedor», MLAU….
  const id = (txt(x, "id", "itemId", "item_id", "publicationId") ?? "").replace("-", "").match(/^MLAU?\d{9,}$/)?.[0]
    ?? String(x.clickUrl ?? "").match(/[?&]wid=(MLA\d+)/)?.[1]
    ?? url?.match(/\/up\/(MLAU\d+)/)?.[1]
    ?? url?.match(/articulo\.mercadolibre\.com\.ar\/(MLA-?\d{9,})/)?.[1]?.replace("-", "") ?? null;
  if (!id) return null;
  // Un resultado con dirección /p/MLA… es un producto de catálogo: el número es el del catálogo, no el
  // de una publicación (la publicación sale de la API, con todos los que compiten).
  const enCatalogo = url?.match(/\/p\/(MLA\d+)/)?.[1] ?? null;
  // La herramienta de Apify a veces repite el número de la publicación como «catálogo»: ése no es un catálogo.
  const catalogoTxt = txt(x, "catalogProductId", "catalog_product_id");
  const catalogo = enCatalogo ?? (catalogoTxt && catalogoTxt !== id ? catalogoTxt : null);
  // El estado: el que informa la herramienta («listingStatus»: paused, under_review…) o, si no, la disponibilidad de la
  // página (InStock / OutOfStock…). Una publicación pausada sigue mostrando un precio (a veces de mentira, $ 135): sin
  // leer «listingStatus» quedaba como activa y mandaba en la regla (bug, Fer 1/12).
  const disp = (txt(x, "availability") ?? "").toLowerCase();
  const sinStock = num(x.availableQuantity) === 0;
  const estadoTxt = (txt(x, "listingStatus", "status", "itemStatus")
    ?? (disp ? (/instock/.test(disp) && !sinStock ? "active" : /outofstock|soldout|discontinued/.test(disp) || sinStock ? "paused" : "") : sinStock ? "paused" : "")).toLowerCase();
  return {
    itemId: id, catalogoId: catalogo, titulo: txt(x, "title", "name") ?? "(sin título)", foto: txt(x, "image", "thumbnail", "imageUrl", "images", "pictures"),
    permalink: url, vendedor: txt(x, "sellerName", "seller", "sellerNickname"), tiendaOficial: bool(x.officialStore ?? x.isOfficialStore),
    precio: num(x.price ?? x.currentPrice), precioOriginal: num(x.originalPrice), moneda: txt(x, "currency") ?? "ARS",
    // El envío gratis de la búsqueda de Apify no es confiable: el de verdad sale de la API (catálogo).
    cuotas: txt(x, "installments"), envioGratis: null, publicidad: x.sponsored === true, esCatalogo: !!enCatalogo,
    // «under_review», «inactive» y parecidos: no se puede comprar, cuenta como pausada.
    estado: /paus|review|inactiv|revis/.test(estadoTxt) ? "pausada" : /clos|finaliz/.test(estadoTxt) ? "cerrada" : /activ/.test(estadoTxt) ? "activa" : null,
    tipoPublicacion: txt(x, "listingType", "listing_type_id"),
  };
}

/** Nuestras cuentas (para marcar como propias las publicaciones que aparecen en la búsqueda). */
export async function nuestras(org: string): Promise<{ cuentas: CuentaMl[]; apodos: Set<string> }> {
  const cuentas = (await cuentasDe(org)).filter((c) => c.estado === "activa");
  // Los apodos de hoy y los que tuvieron antes (meli_cuenta.apodos_anteriores): los datos viejos traen el de entonces.
  const anteriores = await consulta<{ a: string }>("select unnest(apodos_anteriores) a from meli_cuenta where organizacion_id = $1", [org]);
  return { cuentas, apodos: new Set([...cuentas.map((c) => c.nickname ?? ""), ...anteriores.map((x) => x.a)].map((x) => x.toUpperCase().trim()).filter(Boolean)) };
}

// ── Buscar para elegir ──────────────────────────────────────

/** ¿Entrega internacional? (el campo international_delivery_mode de ML: "none" = local). Pura. */
export function esInternacional(modo: string | null | undefined, pais?: string | null): boolean {
  return (!!modo && modo !== "none") || (!!pais && pais !== "AR");
}

/** Lo que completa una lista de publicaciones encontradas (búsqueda o catálogo pegado): el apodo de cada vendedor,
 *  cuáles son nuestras y en cuántos días llegan (todo por la API, gratis). Sin repetidas. */
export async function completar(org: string, cuentas: CuentaMl[], apodos: Set<string>, lista: PubEncontrada[]): Promise<PubEncontrada[]> {
  // Los apodos de los vendedores (la API pública de usuarios), de a uno; los nuestros ya se saben.
  const ids = new Map(cuentas.map((x) => [x.meliUserId, x.nickname ?? "Nuestra"]));
  const nuestrosIds = new Set(cuentas.map((x) => x.meliUserId));
  // También su país: un vendedor de afuera es internacional (Fer, 12/10).
  const paises = new Map<number, string>();
  const sinApodo = [...new Set(lista.map((p) => p.vendedorId).filter((v): v is number => !!v && !ids.has(v)))].slice(0, 80);
  for (let i = 0; i < sinApodo.length; i += 10) {
    await Promise.all(sinApodo.slice(i, i + 10).map(async (v) => {
      const u = cuentas[0] ? await ml<{ nickname?: string; country_id?: string }>(cuentas[0], "GET", `/users/${v}`).catch(() => null) : null;
      if (u?.status === 200 && u.datos.nickname) ids.set(v, u.datos.nickname);
      if (u?.status === 200 && u.datos.country_id) paises.set(v, u.datos.country_id);
    }));
  }
  // Las nuestras: por el número de publicación o, en un «producto de vendedor» (MLAU…), por el suyo.
  const propiasIds = new Set((await consulta<{ id: string }>(`
    select item_id id from meli_item where organizacion_id = $1 and item_id = any($2::text[])
    union select datos_externos #>> '{ml,user_product_id}' from meli_item where organizacion_id = $1 and datos_externos #>> '{ml,user_product_id}' = any($2::text[])`,
    [org, lista.map((p) => p.itemId)])).map((r) => r.id));
  const vistos = new Set<string>();
  const resultados: PubEncontrada[] = lista
    .filter((p) => !vistos.has(p.itemId) && !!vistos.add(p.itemId))
    .map((p) => {
      const vendedor = p.vendedor ?? (p.vendedorId ? ids.get(p.vendedorId) ?? null : null);
      const internacional = !!p.internacional || esInternacional(null, p.vendedorId ? paises.get(p.vendedorId) : null);
      return { ...p, vendedor, internacional, propia: propiasIds.has(p.itemId) || (!!p.vendedorId && nuestrosIds.has(p.vendedorId)) || (!!vendedor && apodos.has(vendedor.toUpperCase().trim())) };
    });
  // Cuánto tardan en llegar (gratis, por la API), salvo las nuestras: las que tardan mucho no compiten.
  if (cuentas[0]) {
    const ajenas = resultados.filter((p) => !p.propia).slice(0, 150);
    for (let i = 0; i < ajenas.length; i += 10) {
      await Promise.all(ajenas.slice(i, i + 10).map(async (p) => { p.entregaDias = await diasDeEntrega(cuentas[0], p.itemId); }));
    }
  }
  return resultados;
}

/** Busca en Mercado Libre (Apify) y guarda el resultado como la última búsqueda del producto. */
export async function buscarParaSeguir(org: string, productoId: number, texto: string): Promise<{ cantidad: number; costoUsd: number | null }> {
  const q = texto.replace(/\s+/g, " ").trim();
  if (q.length < 3) throw new ErrorErp("Escribí qué buscar (al menos 3 letras).");
  const queda = await quedaParaGastar(org);
  if (queda < 0.2) throw new ErrorErp("Se llegó al tope de gasto del mes del seguimiento (Configuración › Seguimiento de publicaciones).");
  const c = await correrConEntrada(ACTOR_ML, entradaBusquedaMl(q, 50),
    { max: 50, esperaSeg: 240, topeUsd: Math.min(0.5, queda) });
  await consulta("insert into seguimiento_corrida (organizacion_id, tipo, producto_id, run_id, costo_usd, publicaciones, error) values ($1, 'busqueda', $2, $3, $4, $5, $6)",
    [org, productoId, c.runId ?? null, costoDe("busqueda", c.costoUsd, c.items.length), c.items.length, c.error ?? null]);
  if (!c.items.length) throw new ErrorErp(c.error ? `Mercado Libre no devolvió resultados (${c.error.slice(0, 120)}).` : "Mercado Libre no devolvió resultados para esa búsqueda.");
  const resultados = await armarEncontradas(org, c.items as Record<string, unknown>[]);
  await guardarBusqueda(org, productoId, q, resultados);
  return { cantidad: resultados.length, costoUsd: costoDe("busqueda", c.costoUsd, c.items.length) };
}

/** Lo que trajo una búsqueda de Apify, como publicaciones: cada producto de catálogo se abre en sus vendedores por la
 *  API (gratis: publicación, vendedor, precio, tipo y envío reales) y se completa (apodos, nuestras, entrega). */
export async function armarEncontradas(org: string, items: Record<string, unknown>[]): Promise<PubEncontrada[]> {
  const { cuentas, apodos } = await nuestras(org);
  const crudos = items.map(aPubEncontrada).filter((p): p is PubEncontrada => !!p);
  const lista: PubEncontrada[] = [];
  for (const p of crudos) {
    if (!p.esCatalogo || !cuentas[0]) { lista.push({ ...p, esCatalogo: false }); continue; }
    lista.push(...await vendedoresDelCatalogo(cuentas[0], p.catalogoId ?? p.itemId, p));
  }
  return completar(org, cuentas, apodos, lista);
}

/** Guarda una búsqueda como la última del producto (la que se ve en su pestaña Seguimiento). */
export async function guardarBusqueda(org: string, productoId: number, texto: string, resultados: PubEncontrada[]): Promise<void> {
  await consulta(`
    insert into seguimiento_busqueda (organizacion_id, producto_id, texto, ts, resultados) values ($1, $2, $3, now(), $4::jsonb)
    on conflict (organizacion_id, producto_id) do update set texto = excluded.texto, ts = now(), resultados = excluded.resultados`,
    [org, productoId, texto, JSON.stringify(resultados)]);
}

/** El código postal de referencia para calcular la entrega (Capital Federal). */
const CP_REFERENCIA = "1425";

/** En cuántos días llega una publicación (la opción de envío más rápida), por la API: las opciones de envío
 *  a un código postal sí se pueden leer de publicaciones ajenas. null si no se pudo. */
export async function diasDeEntrega(cuenta: CuentaMl, itemId: string): Promise<number | null> {
  if (!/^MLA\d+$/.test(itemId)) return null;
  const r = await ml<{ options?: { estimated_delivery_time?: { date?: string | null } }[] }>(cuenta, "GET", `/items/${itemId}/shipping_options?zip_code=${CP_REFERENCIA}`).catch(() => null);
  if (!r || r.status !== 200) return null;
  return diasHasta((r.datos.options ?? []).map((o) => o.estimated_delivery_time?.date).filter((d): d is string => !!d));
}

/** Días desde hoy hasta la fecha más cercana (redondeado para arriba; 0 = hoy). Pura. */
export function diasHasta(fechas: string[], hoy = new Date()): number | null {
  const ms = fechas.map((f) => Date.parse(f)).filter(Number.isFinite);
  if (!ms.length) return null;
  return Math.max(0, Math.ceil((Math.min(...ms) - hoy.getTime()) / 86_400_000));
}

/** Los vendedores que compiten en un producto de catálogo (API, gratis), como publicaciones para seguir. */
async function vendedoresDelCatalogo(cuenta: CuentaMl, catalogo: string, base: PubEncontrada): Promise<PubEncontrada[]> {
  const r = await ml<{ results?: { item_id: string; price?: number; original_price?: number | null; currency_id?: string; listing_type_id?: string; seller_id?: number;
    official_store_id?: number | null; shipping?: { free_shipping?: boolean }; international_delivery_mode?: string | null }[] }>(cuenta, "GET", `/products/${catalogo}/items?limit=30`).catch(() => null);
  if (!r || r.status !== 200 || !r.datos.results?.length) return [];
  // El título que ve el comprador es el del catálogo: el de la búsqueda puede ser el de una publicación (Fer, 11/10).
  const nombre = await nombreCatalogo(cuenta, catalogo);
  return r.datos.results.map((x) => ({
    ...base, titulo: nombre ?? base.titulo, itemId: x.item_id, catalogoId: catalogo, esCatalogo: false, permalink: enlaceDe(x.item_id), vendedor: null, vendedorId: x.seller_id ?? null,
    tiendaOficial: x.official_store_id != null, precio: x.price ?? null, precioOriginal: x.original_price ?? null, moneda: x.currency_id ?? "ARS",
    tipoPublicacion: x.listing_type_id ?? null, envioGratis: x.shipping?.free_shipping ?? null, estado: "activa", publicidad: false,
    internacional: esInternacional(x.international_delivery_mode),
  }));
}

/** El nombre de un producto de catálogo (el título que ve el comprador). */
async function nombreCatalogo(cuenta: CuentaMl, catalogo: string): Promise<string | null> {
  return (await datosCatalogo(cuenta, catalogo))?.nombre ?? null;
}

async function datosCatalogo(cuenta: CuentaMl, catalogo: string): Promise<{ nombre: string; foto: string | null; permalink: string | null } | null> {
  const r = await ml<{ name?: string; pictures?: { url?: string; secure_url?: string }[]; permalink?: string }>(cuenta, "GET", `/products/${catalogo}`).catch(() => null);
  if (r?.status !== 200 || !r.datos.name) return null;
  const f = r.datos.pictures?.[0];
  return { nombre: r.datos.name, foto: f?.secure_url ?? f?.url ?? null, permalink: r.datos.permalink ?? null };
}

// ── Un catálogo pegado: sus vendedores, para elegir ─────────

/** Lo que trae un renglón pegado en «Agregar por número». Pura.
 *  · link de catálogo con vendedor (…/p/MLA…?pdp_filters=item_id:MLA…) → esa publicación, en ese catálogo;
 *  · link de catálogo solo (…/p/MLA…) → el catálogo, para elegir vendedores;
 *  · si no, los números MLA/MLAU que tenga. */
export function leerRenglon(renglon: string): { catalogo: string | null; items: string[] } {
  const r = renglon.toUpperCase();
  const cat = r.match(/\/P\/(MLA\d{6,})/)?.[1] ?? null;
  const item = decodeURIComponent(r).match(/ITEM_ID[:=](MLAU?\d{6,})/)?.[1] ?? null;
  if (cat) return { catalogo: cat, items: item ? [item] : [] };
  return { catalogo: null, items: [...new Set((r.match(/MLAU?-?\d{9,}/g) ?? []).map((x) => x.replace("-", "")))] };
}

export type CatalogoPegado = { catalogoId: string; titulo: string | null; ts: Date; resultados: PubEncontrada[] };

/** Arma (o rearma) la lista de vendedores de un catálogo, por la API (gratis). */
export async function listarCatalogo(org: string, productoId: number, catalogo: string): Promise<number> {
  const { cuentas, apodos } = await nuestras(org);
  if (!cuentas[0]) throw new ErrorErp("No hay ninguna cuenta de Mercado Libre conectada para leer el catálogo.");
  const d = await datosCatalogo(cuentas[0], catalogo);
  if (!d) throw new ErrorErp(`Mercado Libre no encuentra el catálogo ${catalogo}.`);
  const base: PubEncontrada = {
    itemId: catalogo, catalogoId: catalogo, titulo: d.nombre, foto: d.foto, permalink: d.permalink, vendedor: null, tiendaOficial: null, precio: null,
    precioOriginal: null, moneda: "ARS", cuotas: null, envioGratis: null, publicidad: false, estado: "activa", tipoPublicacion: null,
  };
  const resultados = await completar(org, cuentas, apodos, await vendedoresDelCatalogo(cuentas[0], catalogo, base));
  await consulta(`
    insert into seguimiento_catalogo (organizacion_id, producto_id, catalogo_id, titulo, ts, resultados) values ($1, $2, $3, $4, now(), $5::jsonb)
    on conflict (organizacion_id, producto_id, catalogo_id) do update set titulo = excluded.titulo, ts = now(), resultados = excluded.resultados`,
    [org, productoId, catalogo, d.nombre, JSON.stringify(resultados)]);
  return resultados.length;
}

export function catalogosPegados(org: string, productoId: number): Promise<CatalogoPegado[]> {
  return consulta<CatalogoPegado>(`select catalogo_id "catalogoId", titulo, ts, resultados from seguimiento_catalogo
    where organizacion_id = $1 and producto_id = $2 order by ts desc`, [org, productoId]);
}

export async function cerrarCatalogo(org: string, productoId: number, catalogo: string): Promise<void> {
  await consulta("delete from seguimiento_catalogo where organizacion_id = $1 and producto_id = $2 and catalogo_id = $3", [org, productoId, catalogo]);
}

export async function ultimaBusqueda(org: string, productoId: number): Promise<{ texto: string; ts: Date; resultados: PubEncontrada[] } | null> {
  return una("select texto, ts, resultados from seguimiento_busqueda where organizacion_id = $1 and producto_id = $2", [org, productoId]);
}

/** La dirección de una publicación por su número (MLA… común, MLAU… producto de vendedor). */
export const enlaceDe = (id: string) => id.startsWith("MLAU")
  ? `https://www.mercadolibre.com.ar/up/${id}` : `https://articulo.mercadolibre.com.ar/${id.replace("MLA", "MLA-")}`;

// ── Seguir / dejar de seguir ────────────────────────────────

/** Sigue una publicación de la última búsqueda (con lo que trajo, que vale como primera lectura). */
export async function seguirDeBusqueda(org: string, productoId: number, itemId: string): Promise<void> {
  const b = await ultimaBusqueda(org, productoId);
  let p = b?.resultados.find((x) => x.itemId === itemId);
  let ts = b?.ts ?? new Date();
  // O de un catálogo pegado en «Agregar por número».
  if (!p) for (const c of await catalogosPegados(org, productoId)) {
    const x = c.resultados.find((y) => y.itemId === itemId);
    if (x) { p = x; ts = c.ts; break; }
  }
  if (!p) throw new ErrorErp("Esa publicación ya no está en la búsqueda: buscá de nuevo.");
  if (p.esCatalogo) throw new ErrorErp("Es un producto de catálogo: buscá de nuevo para ver a cada vendedor.");
  const r = await una<{ id: number }>(`
    insert into seguimiento_pub (organizacion_id, producto_id, item_id, catalogo_id, titulo, foto, permalink, vendedor, tienda_oficial,
                                 precio, precio_original, moneda, estado, tipo_publicacion, cuotas, envio_gratis, origen, leido_ts, intento_ts, vendedor_id, entrega_dias, internacional)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, coalesce($13, 'activa'), $14, $15, $16, 'busqueda', $17, $17, $18, $19, $20)
    on conflict (organizacion_id, producto_id, item_id) do nothing returning id::int`,
    [org, productoId, p.itemId, p.catalogoId, p.titulo, p.foto, p.permalink, p.vendedor, p.tiendaOficial, p.precio, p.precioOriginal, p.moneda,
      p.estado, p.tipoPublicacion, p.cuotas, p.envioGratis, ts, p.vendedorId ?? null, p.entregaDias ?? null, p.internacional ?? null]);
  if (r) await anotarLectura(org, r.id, "busqueda", p);
}

/** Sigue publicaciones pegadas a mano (links o números MLA). Se leen en la próxima vuelta. */
export async function seguirPorNumero(org: string, productoId: number, texto: string, origen: "manual" | "importado" = "manual"): Promise<{ nuevas: number; repetidas: number; ids: number[]; catalogos: string[] }> {
  const items = new Map<string, string | null>(); // número → catálogo (si vino en el link)
  const catalogos = new Set<string>();
  for (const renglon of texto.split(/[\n\s]+/).filter(Boolean)) {
    const r = leerRenglon(renglon);
    if (r.catalogo && !r.items.length) catalogos.add(r.catalogo);
    for (const it of r.items) items.set(it, r.catalogo ?? items.get(it) ?? null);
  }
  if (!items.size && !catalogos.size) throw new ErrorErp("Pegá links o números de publicación (MLA… o MLAU…), o el link de un catálogo (…/p/MLA…).");
  const nuevos: number[] = [];
  for (const [id, cat] of items) {
    const r = await una<{ id: number }>(`insert into seguimiento_pub (organizacion_id, producto_id, item_id, catalogo_id, origen, estado, permalink)
                          values ($1, $2, $3, $4, $5, 'sin_dato', $6) on conflict (organizacion_id, producto_id, item_id) do nothing returning id::int`,
      [org, productoId, id, cat, origen, enlaceDe(id)]);
    if (r) nuevos.push(r.id);
  }
  return { nuevas: nuevos.length, repetidas: items.size - nuevos.length, ids: nuevos, catalogos: [...catalogos] };
}

/** Las publicaciones que no se quieren seguir nunca en este producto (caja «Excluir» de la búsqueda; Fer, 22/10). */
export async function descartadas(org: string, productoId: number): Promise<Set<string>> {
  const r = await consulta<{ item_id: string }>("select item_id from seguimiento_descartada where organizacion_id = $1 and producto_id = $2", [org, productoId]);
  return new Set(r.map((x) => x.item_id));
}

export async function descartar(org: string, productoId: number, itemId: string, si: boolean, usuario: string | null): Promise<void> {
  if (si) await consulta(`insert into seguimiento_descartada (organizacion_id, producto_id, item_id, usuario_id) values ($1, $2, $3, $4)
                          on conflict do nothing`, [org, productoId, itemId, usuario]);
  else await consulta("delete from seguimiento_descartada where organizacion_id = $1 and producto_id = $2 and item_id = $3", [org, productoId, itemId]);
}

/** Las MLAU a las que Cowork les encontró la MLA (seguimiento_mlau_tarea; Fer, 23/10): se sigue la MLA en su lugar,
 *  con la misma revisión, origen y exclusión (y si era la elegida de una regla, pasa a serlo la MLA), y se deja de seguir la
 *  MLAU. La MLA queda sin leer: la toma la próxima lectura. Devuelve cuántas reemplazó. */
export async function aplicarMlauEncontradas(org: string): Promise<number> {
  const tareas = await consulta<{ seguimiento_id: number; producto_id: number; mla: string }>(`
    select t.seguimiento_id::int, t.producto_id::int, t.mla from seguimiento_mlau_tarea t
     where t.organizacion_id = $1 and t.resultado = 'encontrada' and t.mla is not null and t.aplicado_ts is null`, [org]);
  let n = 0;
  for (const t of tareas) {
    await enTransaccion(async (c) => {
      const viejo = await c.query("select id from seguimiento_pub where id = $1 and organizacion_id = $2", [t.seguimiento_id, org]);
      if (viejo.rowCount) {
        const nuevo = await c.query<{ id: number }>(`
          insert into seguimiento_pub (organizacion_id, producto_id, item_id, titulo, foto, permalink, vendedor, vendedor_id, tienda_oficial, precio, precio_original,
                                       moneda, estado, tipo_publicacion, origen, origen_detalle, confirmada, confirmada_ts, confirmada_por, motivo_ia, excluido, internacional)
          select organizacion_id, producto_id, $3, titulo, foto, $4, vendedor, vendedor_id, tienda_oficial, precio, precio_original,
                 moneda, 'sin_dato', tipo_publicacion, origen, coalesce(origen_detalle || ' · ', '') || 'MLA de ' || item_id, confirmada, confirmada_ts, confirmada_por, motivo_ia, excluido, internacional
            from seguimiento_pub where id = $1 and organizacion_id = $2
          on conflict (organizacion_id, producto_id, item_id) do update set confirmada = seguimiento_pub.confirmada or excluded.confirmada
          returning id::int`, [t.seguimiento_id, org, t.mla, enlaceDe(t.mla)]);
        await c.query("update seguimiento_regla set seguimiento_id = $2 where organizacion_id = $3 and seguimiento_id = $1", [t.seguimiento_id, nuevo.rows[0].id, org]);
        await c.query("delete from seguimiento_pub where id = $1 and organizacion_id = $2", [t.seguimiento_id, org]);
      }
      await c.query("update seguimiento_mlau_tarea set resultado = 'aplicada', aplicado_ts = now() where seguimiento_id = $1", [t.seguimiento_id]);
    });
    n++;
  }
  return n;
}

/** El mismo vendedor en SQL (alias a y b): por su número, o por el apodo sin el «(número)» que agrega Virtual Seller. */
const MISMO_VENDEDOR = `((a.vendedor_id is not null and a.vendedor_id = b.vendedor_id)
  or regexp_replace(upper(trim(a.vendedor)), '\\s*\\(\\d+\\)$', '') = regexp_replace(upper(trim(b.vendedor)), '\\s*\\(\\d+\\)$', ''))`;

/** Deja de seguir lo repetido de un mismo vendedor en un producto (Fer, 22/10): una publicación que no es Clásica si el
 *  vendedor tiene una Clásica, y una MLAU (que no se puede leer) si tiene una MLA. Devuelve cuántas borró. */
export async function limpiarRepetidas(org: string, productos?: number[]): Promise<number> {
  const r = await consulta<{ id: number }>(`
    delete from seguimiento_pub a where a.organizacion_id = $1 and ($2::bigint[] is null or a.producto_id = any($2::bigint[]))
       and ((a.tipo_publicacion is not null and a.tipo_publicacion <> 'gold_special'
             and exists (select 1 from seguimiento_pub b where b.producto_id = a.producto_id and b.id <> a.id and b.tipo_publicacion = 'gold_special' and ${MISMO_VENDEDOR}))
         or (a.item_id like 'MLAU%'
             and exists (select 1 from seguimiento_pub b where b.producto_id = a.producto_id and b.id <> a.id and b.item_id not like 'MLAU%' and ${MISMO_VENDEDOR})))
    returning a.id::int`, [org, productos?.length ? productos : null]);
  return r.length;
}

/** ¿Sobra esta publicación de una lista (búsqueda), porque el mismo vendedor tiene una Clásica (o una MLA, si es MLAU)? Pura. */
export function sobraDeVendedor(p: { itemId: string; vendedor?: string | null; vendedorId?: number | null; tipoPublicacion?: string | null },
  otras: { itemId: string; vendedor?: string | null; vendedorId?: number | null; tipoPublicacion?: string | null }[]): boolean {
  const nombre = (v?: string | null) => (v ?? "").trim().toUpperCase().replace(/\s*\(\d+\)$/, "");
  const mismo = (o: typeof otras[number]) => o.itemId !== p.itemId && ((p.vendedorId != null && o.vendedorId === p.vendedorId) || (!!nombre(p.vendedor) && nombre(o.vendedor) === nombre(p.vendedor)));
  if (p.tipoPublicacion && p.tipoPublicacion !== "gold_special" && otras.some((o) => mismo(o) && o.tipoPublicacion === "gold_special")) return true;
  if (p.itemId.startsWith("MLAU") && otras.some((o) => mismo(o) && !o.itemId.startsWith("MLAU"))) return true;
  return false;
}

/** «Reanudar» una pausada que dejó de releerse: vuelve a contar los meses desde hoy. */
export async function reanudarSeguida(org: string, id: number): Promise<void> {
  await consulta("update seguimiento_pub set pausada_desde = now() where id = $1 and organizacion_id = $2", [id, org]);
}

export async function dejarDeSeguir(org: string, id: number): Promise<void> {
  await consulta("delete from seguimiento_pub where id = $1 and organizacion_id = $2", [id, org]);
}

/** Sigue solas las publicaciones comparables (origen «auto», sin confirmar), con lo que trajo la búsqueda como
 *  primera lectura. Las que ya se siguen no se tocan. Devuelve cuántas agregó. */
export async function seguirAutomaticas(org: string, productoId: number, pubs: (PubEncontrada & { motivoIa?: string | null })[], ts: Date = new Date()): Promise<number> {
  // Las automáticas que nadie revisó y que esta búsqueda ya no elige se dejan de seguir (las revisadas quedan).
  await consulta(`delete from seguimiento_pub where organizacion_id = $1 and producto_id = $2 and origen = 'auto' and not confirmada
                   and not (item_id = any($3::text[]))`, [org, productoId, pubs.map((p) => p.itemId)]);
  let n = 0;
  const fuera = await descartadas(org, productoId);
  for (const p of pubs) {
    if (p.esCatalogo || p.propia || fuera.has(p.itemId)) continue;
    const r = await una<{ id: number }>(`
      insert into seguimiento_pub (organizacion_id, producto_id, item_id, catalogo_id, titulo, foto, permalink, vendedor, tienda_oficial,
                                   precio, precio_original, moneda, estado, tipo_publicacion, cuotas, envio_gratis, origen, leido_ts, intento_ts, vendedor_id,
                                   entrega_dias, internacional, confirmada, motivo_ia)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, coalesce($13, 'activa'), $14, $15, $16, 'auto', $17, $17, $18, $19, $20, false, $21)
      on conflict (organizacion_id, producto_id, item_id) do nothing returning id::int`,
      [org, productoId, p.itemId, p.catalogoId, p.titulo, p.foto, p.permalink, p.vendedor, p.tiendaOficial, p.precio, p.precioOriginal, p.moneda,
        p.estado, p.tipoPublicacion, p.cuotas, p.envioGratis, ts, p.vendedorId ?? null, p.entregaDias ?? null, p.internacional ?? null, p.motivoIa ?? null]);
    if (r) { await anotarLectura(org, r.id, "busqueda", p); n++; }
  }
  return n;
}

/** Una persona revisó (o des-revisó) seguidas: por id, o todas las sin confirmar del producto. Devuelve cuántas cambió. */
export async function confirmarSeguidas(org: string, productoId: number, o: { ids?: number[]; confirmada: boolean; usuario: string | null }): Promise<number> {
  const r = await consulta<{ id: number }>(`
    update seguimiento_pub set confirmada = $3, confirmada_ts = case when $3 then now() end, confirmada_por = case when $3 then $4 end
     where organizacion_id = $1 and producto_id = $2 and confirmada <> $3 and ($5::bigint[] is null or id = any($5::bigint[])) returning id::int`,
    [org, productoId, o.confirmada, o.usuario, o.ids?.length ? o.ids : null]);
  return r.length;
}

/** Marca las internacionales en la búsqueda guardada y en los catálogos pegados (por el país de cada vendedor, gratis):
 *  las búsquedas de antes no traían el dato. Devuelve cuántas marcó. */
export async function marcarInternacionales(org: string, productoId: number): Promise<number> {
  const { cuentas } = await nuestras(org);
  if (!cuentas[0]) return 0;
  const b = await ultimaBusqueda(org, productoId);
  const cats = await catalogosPegados(org, productoId);
  const todas = [...(b?.resultados ?? []), ...cats.flatMap((c) => c.resultados)];
  const vendedores = [...new Set(todas.filter((x) => x.internacional == null && x.vendedorId).map((x) => x.vendedorId!))].slice(0, 120);
  const afuera = new Set<number>();
  for (let i = 0; i < vendedores.length; i += 10) {
    await Promise.all(vendedores.slice(i, i + 10).map(async (v) => {
      const u = await ml<{ country_id?: string }>(cuentas[0], "GET", `/users/${v}`).catch(() => null);
      if (u?.status === 200 && esInternacional(null, u.datos.country_id)) afuera.add(v);
    }));
  }
  const marcar = (lista: PubEncontrada[]) => lista.map((x) => (x.internacional == null && x.vendedorId ? { ...x, internacional: afuera.has(x.vendedorId) } : x));
  if (b) await consulta("update seguimiento_busqueda set resultados = $3::jsonb where organizacion_id = $1 and producto_id = $2", [org, productoId, JSON.stringify(marcar(b.resultados))]);
  for (const c of cats) await consulta("update seguimiento_catalogo set resultados = $4::jsonb where organizacion_id = $1 and producto_id = $2 and catalogo_id = $3",
    [org, productoId, c.catalogoId, JSON.stringify(marcar(c.resultados))]);
  return afuera.size;
}

/** Seguirla pero que no cuente para la regla de precio (o volver a contarla). */
export async function excluirDeRegla(org: string, id: number, excluido: boolean): Promise<number | null> {
  const r = await una<{ producto_id: number }>("update seguimiento_pub set excluido = $3 where id = $1 and organizacion_id = $2 returning producto_id::int", [id, org, excluido]);
  return r?.producto_id ?? null;
}

// ── Leer las seguidas ───────────────────────────────────────

async function anotarLectura(org: string, segId: number, fuente: "api" | "apify" | "busqueda", p: Partial<PubEncontrada>, datos: unknown = {}) {
  await consulta(`insert into seguimiento_lectura (organizacion_id, seguimiento_id, fuente, precio, precio_original, estado, tipo_publicacion, datos)
                  values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [org, segId, fuente, p.precio ?? null, p.precioOriginal ?? null, p.estado ?? null, p.tipoPublicacion ?? null, JSON.stringify(datos ?? {})]);
}

type Seguida = { id: number; item_id: string; catalogo_id: string | null; permalink: string | null; producto_id: number; vendedor_id: number | null };

/** Las de catálogo, por la API (gratis): /products/{catálogo}/items trae a todos los que compiten. */
/** Lee las de catálogo por la API (gratis). Devuelve cuántas leyó y las que Mercado Libre no dejó leer (403/401 desde el
 *  1/12 en muchos catálogos): ésas se leen como comunes, con Apify, para no quedar con datos viejos. */
async function leerCatalogo(org: string, cuenta: CuentaMl, seguidas: Seguida[]): Promise<{ leidas: number; sinPermiso: Seguida[] }> {
  let leidas = 0;
  const sinPermiso: Seguida[] = [];
  const porCatalogo = new Map<string, Seguida[]>();
  for (const s of seguidas) porCatalogo.set(s.catalogo_id!, [...(porCatalogo.get(s.catalogo_id!) ?? []), s]);
  for (const [cat, lista] of porCatalogo) {
    // El título del catálogo (el que ve el comprador), también en la búsqueda guardada.
    const nombre = await nombreCatalogo(cuenta, cat);
    if (nombre) {
      await consulta("update seguimiento_pub set titulo = $3 where organizacion_id = $1 and catalogo_id = $2", [org, cat, nombre]);
      await consulta(`
        update seguimiento_busqueda b set resultados = (
          select jsonb_agg(case when e ->> 'catalogoId' = $2 then jsonb_set(e, '{titulo}', to_jsonb($3::text)) else e end order by n)
            from jsonb_array_elements(b.resultados) with ordinality t(e, n))
         where b.organizacion_id = $1 and b.resultados @> jsonb_build_array(jsonb_build_object('catalogoId', $2::text))`, [org, cat, nombre]);
    }
    const r = await ml<{ results?: { item_id: string; price?: number; original_price?: number | null; currency_id?: string; listing_type_id?: string; seller_id?: number;
      official_store_id?: number | null; shipping?: { free_shipping?: boolean }; international_delivery_mode?: string | null }[] }>(cuenta, "GET", `/products/${cat}/items?limit=100`);
    if (r.status === 403 || r.status === 401) { sinPermiso.push(...lista.filter((s) => !s.item_id.startsWith("MLAU"))); }
    for (const s of lista) {
      if (r.status !== 200) {
        // Si se acaba de leer con Apify (recién se supo que compite en un catálogo), no se pisa esa lectura con el error.
        await consulta(`update seguimiento_pub set intento_ts = now(), error = $2 where id = $1
                         and (leido_ts is null or leido_ts < now() - interval '10 minutes')`, [s.id, `Mercado Libre contestó ${r.status} al leer el catálogo ${cat}.`]);
        continue;
      }
      // Una MLAU (producto de vendedor) no figura por su número: se la reconoce por el vendedor.
      const x = (r.datos.results ?? []).find((y) => y.item_id === s.item_id)
        ?? (s.item_id.startsWith("MLAU") && s.vendedor_id ? (r.datos.results ?? []).find((y) => y.seller_id === s.vendedor_id) : undefined);
      const p: Partial<PubEncontrada> = x
        ? { precio: x.price ?? null, precioOriginal: x.original_price ?? null, moneda: x.currency_id ?? "ARS", estado: "activa", tipoPublicacion: x.listing_type_id ?? null,
            envioGratis: x.shipping?.free_shipping ?? null, tiendaOficial: x.official_store_id != null }
        // No figura entre los que compiten: pausada, sin stock o fuera del catálogo.
        : { estado: "no_figura" };
      if (x) p.entregaDias = await diasDeEntrega(cuenta, s.item_id);
      // El apodo del vendedor, si todavía no se sabe (las agregadas por número llegan sin él).
      // Y si es internacional (entrega internacional o vendedor de afuera): no cuenta para la regla.
      if (x?.seller_id) {
        const u = await ml<{ nickname?: string; country_id?: string }>(cuenta, "GET", `/users/${x.seller_id}`).catch(() => null);
        const ok = u?.status === 200;
        await consulta("update seguimiento_pub set vendedor = coalesce(vendedor, $2), internacional = $3 where id = $1",
          [s.id, ok ? u!.datos.nickname ?? null : null, esInternacional(x.international_delivery_mode, ok ? u!.datos.country_id : null)]);
      }
      await consulta(`update seguimiento_pub set precio = coalesce($2, precio), precio_original = $3, moneda = coalesce($4, moneda), estado = $5,
                             tipo_publicacion = coalesce($6, tipo_publicacion), envio_gratis = coalesce($7, envio_gratis), tienda_oficial = coalesce($8, tienda_oficial),
                             vendedor_id = coalesce($9, vendedor_id), entrega_dias = coalesce($10, entrega_dias), leido_ts = now(), intento_ts = now(), error = null where id = $1`,
        [s.id, p.precio ?? null, p.precioOriginal ?? null, p.moneda ?? null, p.estado, p.tipoPublicacion ?? null, p.envioGratis ?? null, p.tiendaOficial ?? null, x?.seller_id ?? null, p.entregaDias ?? null]);
      await anotarLectura(org, s.id, "api", p, x ?? { no_figura: true });
      leidas++;
    }
  }
  return { leidas, sinPermiso };
}

/** Las comunes, con Apify por su dirección, dentro del tope. De a tandas chicas que corren en paralelo (Fer, 12/10:
 *  una sola corrida de 33 tardaba más que los 5 minutos que tiene la vuelta, y se cortaba sin grabar nada). Cada
 *  corrida espera como mucho ESPERA_SEG: lo que trajo hasta ahí se graba igual y lo demás queda para la próxima vuelta. */
const TANDA_APIFY = 5;
const EN_PARALELO = 4;
const ESPERA_SEG = 200;

/** La dirección que se le pasa a Apify: con un número MLA, siempre la de la publicación (articulo.mercadolibre.com.ar/MLA-…);
 *  Apify no lee bien los links de catálogo (…/p/…) ni de producto de vendedor (…/up/…) aunque traigan el número. */
function urlParaLeer(s: Seguida): string {
  return /^MLA\d+$/.test(s.item_id) ? enlaceDe(s.item_id) : (s.permalink ?? enlaceDe(s.item_id));
}

async function leerComunes(org: string, seguidas: Seguida[]): Promise<{ leidas: number; sinPresupuesto: number }> {
  let leidas = 0, sinPresupuesto = 0;
  const tandas: Seguida[][] = [];
  for (let i = 0; i < seguidas.length; i += TANDA_APIFY) tandas.push(seguidas.slice(i, i + TANDA_APIFY));
  for (let g = 0; g < tandas.length; g += EN_PARALELO) {
    // El presupuesto se mira una vez por grupo y se reparte entre las corridas del grupo.
    let queda = await quedaParaGastar(org);
    const grupo: { tanda: Seguida[]; tope: number }[] = [];
    for (const tanda of tandas.slice(g, g + EN_PARALELO)) {
      const estimado = tanda.length * 0.01;
      if (queda < Math.max(0.05, estimado)) { sinPresupuesto += tanda.length; continue; }
      const tope = Math.min(queda, Math.max(0.2, estimado * 2));
      queda -= tope;
      grupo.push({ tanda, tope });
    }
    if (!grupo.length) { sinPresupuesto += tandas.slice(g + EN_PARALELO).reduce((a, t) => a + t.length, 0); break; }
    const resultados = await Promise.all(grupo.map(async ({ tanda, tope }) => ({
      tanda,
      c: await correrConEntrada(ACTOR_ML, { mode: "product", country: "AR", productUrls: tanda.map(urlParaLeer), maxItems: tanda.length,
        includeReviews: false, includeQuestions: false, includeVariations: false },
        { max: tanda.length, esperaSeg: ESPERA_SEG, topeUsd: tope }),
    })));
    for (const { tanda, c } of resultados) leidas += await grabarComunes(org, tanda, c);
  }
  return { leidas, sinPresupuesto };
}

/** Las seguidas de catálogo leídas por la página del catálogo (Fer, 2/12). Desde el 23/11 ML no deja leer la lista de
 *  ofertas por la API, y la página del catálogo (y el link de cada publicación, que redirige ahí o a OTRO catálogo) sólo
 *  muestra la oferta que gana: leída por su link, una publicación que no gana traía el precio y el stock de la ganadora
 *  con su número (SKU00707, MLA2104389731). Ahora: una lectura por catálogo; la seguida que gana queda activa con su
 *  precio; las demás, «sin dato» (no cuentan para la regla); si nadie vende (sin stock y sin precio), todas pausadas. */
async function leerPaginasCatalogo(org: string, seguidas: Seguida[]): Promise<{ leidas: number; sinPresupuesto: number }> {
  const cats = [...new Set(seguidas.map((s) => s.catalogo_id!))];
  let leidas = 0, sinPresupuesto = 0;
  for (let i = 0; i < cats.length; i += TANDA_APIFY * EN_PARALELO) {
    const grupo = cats.slice(i, i + TANDA_APIFY * EN_PARALELO);
    const queda = await quedaParaGastar(org);
    if (queda < Math.max(0.05, grupo.length * 0.01)) { sinPresupuesto += seguidas.filter((s) => grupo.includes(s.catalogo_id!)).length; continue; }
    const tandas: string[][] = [];
    for (let j = 0; j < grupo.length; j += TANDA_APIFY) tandas.push(grupo.slice(j, j + TANDA_APIFY));
    const corridas = await Promise.all(tandas.map((t) => correrConEntrada(ACTOR_ML, { mode: "product", country: "AR", productUrls: t.map((c) => `https://www.mercadolibre.com.ar/p/${c}`),
      maxItems: t.length, includeReviews: false, includeQuestions: false, includeVariations: false }, { max: t.length, esperaSeg: ESPERA_SEG, topeUsd: Math.min(queda, Math.max(0.2, t.length * 0.02)) })));
    for (const [k, c] of corridas.entries()) {
      await consulta("insert into seguimiento_corrida (organizacion_id, tipo, run_id, costo_usd, publicaciones, error) values ($1, 'lectura', $2, $3, $4, $5)",
        [org, c.runId ?? null, costoDe("lectura", c.costoUsd, c.items.length), c.items.length, c.error ?? null]);
      const porCat = new Map<string, { p: PubEncontrada | null; x: Record<string, unknown> }>();
      for (const x of c.items as Record<string, unknown>[]) {
        const url = String(x.url ?? "");
        const cat = url.match(/\/p\/(MLA\d+)/)?.[1] ?? (typeof x.catalogProductId === "string" ? x.catalogProductId : null);
        if (cat) porCat.set(cat, { p: aPubEncontrada(x), x });
      }
      for (const cat of tandas[k]) {
        const e = porCat.get(cat);
        for (const s of seguidas.filter((y) => y.catalogo_id === cat)) {
          if (!e) {
            await consulta("update seguimiento_pub set intento_ts = now(), error = $2 where id = $1",
              [s.id, c.error ? `No se pudo leer (${c.error.slice(0, 100)}).` : `No se pudo leer la página del catálogo ${cat}.`]);
            continue;
          }
          const gana = e.p?.itemId === s.item_id && e.p?.precio != null;
          const nadie = e.p?.precio == null && /outofstock/i.test(String(e.x.availability ?? ""));
          if (gana) {
            await consulta(`update seguimiento_pub set precio = $2, precio_original = $3, estado = coalesce($4, 'activa'), vendedor = coalesce(vendedor, $5),
                                   disponible = $6, vendidos = coalesce($7, vendidos), leido_ts = now(), intento_ts = now(), error = null where id = $1`,
              [s.id, e.p!.precio, e.p!.precioOriginal, e.p!.estado, e.p!.vendedor, ...stockDeApify(e.x)]);
            await anotarLectura(org, s.id, "apify", e.p!, e.x);
            leidas++;
          } else if (nadie) {
            await consulta("update seguimiento_pub set estado = 'pausada', leido_ts = now(), intento_ts = now(), error = null where id = $1", [s.id]);
            await anotarLectura(org, s.id, "apify", { estado: "pausada" }, e.x);
            leidas++;
          } else {
            // Compite pero no gana: ML no deja ver su precio. No cuenta para la regla (estado sin dato). Queda leída: la página
            // se pagó y lo que había que saber se supo; vuelve a tocarle en su turno (3 o 7 días), no a las 20 horas (Fer, 21/12:
            // releer cada día las que no ganan se llevaba casi todo el gasto del mes).
            await consulta(`update seguimiento_pub set estado = 'sin_dato', leido_ts = now(), intento_ts = now(),
                                   error = 'No gana el catálogo: Mercado Libre ya no deja ver su precio (sólo el de la que gana).' where id = $1`, [s.id]);
          }
        }
        if (e) leidas += await seguirGanador(org, cat, e, seguidas.filter((y) => y.catalogo_id === cat));
      }
    }
  }
  return { leidas, sinPresupuesto };
}

/** El que gana un catálogo y no es ninguna de las seguidas del producto se sigue solo (Fer, 4/12): sin él la regla no
 *  tiene contra quién compararse, porque ML sólo muestra el precio del ganador. Nace revisado si el producto ya tenía una
 *  revisada en ese catálogo (el catálogo ya se dio por comparable); si no, sin revisar, como las de la búsqueda. No se
 *  agrega si es nuestro o si alguien lo descartó en ese producto. Devuelve cuántas agregó. */
async function seguirGanador(org: string, cat: string, e: { p: PubEncontrada | null; x: Record<string, unknown> }, delCatalogo: Seguida[]): Promise<number> {
  const p = e.p;
  if (!p?.itemId || p.precio == null || delCatalogo.some((s) => s.item_id === p.itemId)) return 0;
  const { apodos } = await nuestras(org);
  const propia = (p.vendedor && apodos.has(p.vendedor.toUpperCase().trim()))
    || !!(await una("select 1 from meli_item where organizacion_id = $1 and (item_id = $2 or datos_externos #>> '{ml,user_product_id}' = $2) limit 1", [org, p.itemId]));
  if (propia) return 0;
  let n = 0;
  for (const productoId of new Set(delCatalogo.map((s) => s.producto_id))) {
    if ((await descartadas(org, productoId)).has(p.itemId)) continue;
    const r = await una<{ id: number }>(`
      insert into seguimiento_pub (organizacion_id, producto_id, item_id, catalogo_id, titulo, foto, permalink, vendedor, tienda_oficial,
                                   precio, precio_original, moneda, estado, tipo_publicacion, cuotas, envio_gratis, origen, origen_detalle,
                                   leido_ts, intento_ts, vendedor_id, confirmada, confirmada_ts, confirmada_por, disponible, vendidos)
      select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, coalesce($13, 'activa'), $14, $15, $16, 'auto', 'Gana el catálogo ' || $4,
             now(), now(), $17, r.revisado, case when r.revisado then now() end, case when r.revisado then 'Laucen (el catálogo ya estaba revisado)' end, $18, $19
        from (select coalesce(bool_or(confirmada), false) revisado from seguimiento_pub
               where organizacion_id = $1 and producto_id = $2 and catalogo_id = $4) r
      on conflict (organizacion_id, producto_id, item_id) do nothing returning id::int`,
      [org, productoId, p.itemId, cat, p.titulo, p.foto, p.permalink, p.vendedor, p.tiendaOficial, p.precio, p.precioOriginal, p.moneda,
        p.estado, p.tipoPublicacion, p.cuotas, p.envioGratis, p.vendedorId ?? null, ...stockDeApify(e.x)]);
    if (r) { await anotarLectura(org, r.id, "apify", p, e.x); n++; }
  }
  return n;
}

/** Graba lo que trajo una corrida de Apify para su tanda. Devuelve cuántas leyó. */
async function grabarComunes(org: string, tanda: Seguida[], c: Awaited<ReturnType<typeof correrConEntrada>>): Promise<number> {
  let leidas = 0;
  await consulta("insert into seguimiento_corrida (organizacion_id, tipo, run_id, costo_usd, publicaciones, error) values ($1, 'lectura', $2, $3, $4, $5)",
    [org, c.runId ?? null, costoDe("lectura", c.costoUsd, c.items.length), c.items.length, c.error ?? null]);
  const porId = new Map<string, { p: PubEncontrada; x: unknown }>();
  for (const x of c.items as Record<string, unknown>[]) {
    const p = aPubEncontrada(x);
    if (p) porId.set(p.itemId, { p, x });
  }
  for (const s of tanda) {
    const e = porId.get(s.item_id);
    if (!e) {
      // Apify anduvo y ML no la devolvió: deja de contar (no figura) hasta que una lectura la vuelva a ver (Fer, 2/12: su
      // precio viejo no puede mover la regla). Si la falla fue de Apify, queda como estaba y se reintenta.
      // Si Apify anduvo, queda leída (se pagó): vuelve a intentarse en su turno, no a las 20 horas (Fer, 21/12).
      await consulta(`update seguimiento_pub set intento_ts = now(), error = $2, leido_ts = case when $3 then now() else leido_ts end,
                             estado = case when $3 and estado in ('activa', 'sin_dato') then 'no_figura' else estado end where id = $1`,
        [s.id, c.error ? `No se pudo leer (${c.error.slice(0, 100)}).` : "Mercado Libre no devolvió esta publicación (puede estar terminada).", !c.error]);
      continue;
    }
    const p = e.p;
    // Si el link llevó a la página de un catálogo, lo que trae es la oferta que gana, no ésta (Fer, 2/12): no se toma; queda
    // marcada de catálogo y la próxima vuelta se lee por la página del catálogo (leerPaginasCatalogo).
    const catPagina = String((e.x as { url?: unknown }).url ?? "").match(/\/p\/(MLA\d+)/)?.[1] ?? null;
    if (catPagina) {
      await consulta(`update seguimiento_pub set catalogo_id = coalesce(catalogo_id, $2), estado = case when estado = 'activa' then 'sin_dato' else estado end,
                             intento_ts = now(), error = 'Es de catálogo: se lee por la página del catálogo en la próxima vuelta.' where id = $1`, [s.id, catPagina]);
      continue;
    }
    await consulta(`update seguimiento_pub set titulo = coalesce($2, titulo), foto = coalesce($3, foto), vendedor = coalesce($4, vendedor),
                           tienda_oficial = coalesce($5, tienda_oficial), precio = coalesce($6, precio), precio_original = $7, moneda = coalesce($8, moneda),
                           -- Sin estado informado, queda el que tenía: tener precio no quiere decir que esté activa (Fer, 1/12).
                           estado = coalesce($9, estado), tipo_publicacion = coalesce($10, tipo_publicacion),
                           cuotas = coalesce($11, cuotas), envio_gratis = coalesce($12, envio_gratis), catalogo_id = coalesce(catalogo_id, $13),
                           disponible = $14, vendidos = coalesce($15, vendidos),
                           leido_ts = now(), intento_ts = now(), error = null where id = $1`,
      [s.id, p.titulo !== "(sin título)" ? p.titulo : null, p.foto, p.vendedor, p.tiendaOficial, p.precio, p.precioOriginal, p.moneda, p.estado,
        p.tipoPublicacion, p.cuotas, p.envioGratis, p.catalogoId ?? catalogoDeApify(e.x, s.item_id), ...stockDeApify(e.x)]);
    await anotarLectura(org, s.id, "apify", p, e.x);
    leidas++;
  }
  return leidas;
}

/** Stock y vendidos de la publicación según Apify (availableQuantity / soldQuantity; null si no vino). Pura. */
export function stockDeApify(x: unknown): [number | null, number | null] {
  const o = (x ?? {}) as { availableQuantity?: unknown; soldQuantity?: unknown; stockText?: unknown };
  const n = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
  // Sin availableQuantity, el texto de la página: «+5 disponibles», «Último disponible».
  const texto = typeof o.stockText === "string" ? o.stockText : "";
  const deTexto = /último disponible/i.test(texto) ? 1 : n(texto.match(/(\d[\d.]*)\s*disponible/i)?.[1]?.replace(/\./g, ""));
  return [n(o.availableQuantity) ?? deTexto, n(o.soldQuantity)];
}

/** El catálogo en el que compite, según lo que trae Apify de la publicación («sku»: MLA… del producto de catálogo). Pura. */
export function catalogoDeApify(x: unknown, itemId: string): string | null {
  const sku = (x as { sku?: unknown } | null)?.sku;
  return typeof sku === "string" && /^MLA\d{8,}$/.test(sku) && sku !== itemId ? sku : null;
}

/** Una MLAU (producto de vendedor): la API dice de quién es y en qué catálogo compite, si lo hay. */
async function leerUserProduct(cuenta: CuentaMl, s: Seguida): Promise<boolean> {
  const r = await ml<{ user_id?: number; catalog_product_id?: string | null; name?: string }>(cuenta, "GET", `/user-products/${s.item_id}`).catch(() => null);
  if (!r || r.status !== 200) {
    await consulta("update seguimiento_pub set intento_ts = now(), error = $2 where id = $1",
      [s.id, `Mercado Libre no deja leer las publicaciones MLAU de otros vendedores (contestó ${r?.status ?? "sin respuesta"}). Seguí su número MLA si lo tenés.`]);
    return false;
  }
  await consulta("update seguimiento_pub set vendedor_id = coalesce($2, vendedor_id), catalogo_id = coalesce(catalogo_id, $3), titulo = coalesce(titulo, $4) where id = $1",
    [s.id, r.datos.user_id ?? null, r.datos.catalog_product_id ?? null, r.datos.name ?? null]);
  if (!r.datos.catalog_product_id) {
    await consulta("update seguimiento_pub set intento_ts = now(), error = $2 where id = $1",
      [s.id, "Es una publicación MLAU que no compite en un catálogo: Mercado Libre no deja leer su precio. Seguí su número MLA si lo tenés."]);
    return false;
  }
  s.catalogo_id = r.datos.catalog_product_id;
  s.vendedor_id = r.datos.user_id ?? s.vendedor_id;
  return true;
}

/** Lee las seguidas que tocan (pasaron los días de la configuración, o nunca se leyeron), o las de un producto. En la vuelta
 *  sola (sin producto ni ids), las comunes sólo de productos a la venta. */
export async function leerSeguidas(org: string, o: { productoId?: number; todas?: boolean; ids?: number[]; max?: number } = {}): Promise<{ catalogo: number; comunes: number; sinPresupuesto: number }> {
  const { frecuenciaDias, pausadasDias, pausadasMeses, importantesDias, importanteUsd } = await configSeguimiento(org);
  const seguidas = await consulta<Seguida>(`
    -- Las que importan para una regla prendida (Fer, 1/12): la elegida, las 3 más baratas de las que cuentan y las de
    -- catálogo. Se leen cada «importantes_dias» si el producto tiene al menos «importante_usd» de stock a costo, y si no
    -- cada «frecuencia_dias» (Fer, 14/12: leer todo todos los días costaba más de US$ 100 por mes).
    with regla as (select r.producto_id, r.seguimiento_id,
                          coalesce((select sum(st.cantidad * coalesce(va.costo_ultimo_usd, 0)) from stock st join variacion va on va.id = st.variacion_id
                                     where va.producto_id = r.producto_id), 0) >= $9::numeric importante
                     from seguimiento_regla r where r.organizacion_id = $1 and r.modo <> 'apagada'),
    rango as (select sp.id, row_number() over (partition by sp.producto_id order by sp.precio) n from seguimiento_pub sp join regla r on r.producto_id = sp.producto_id
               where sp.organizacion_id = $1 and sp.estado = 'activa' and sp.precio is not null and coalesce(sp.moneda, 'ARS') = 'ARS'
                 and not sp.excluido and not coalesce(sp.internacional, false) and sp.confirmada
                 -- Las MLAU sin catálogo no se pueden leer (ML contesta 403): no ocupan lugar entre las 3 más baratas.
                 and not (sp.item_id like 'MLAU%' and sp.catalogo_id is null)),
    diaria as (select sp.id, r.importante from seguimiento_pub sp join regla r on r.producto_id = sp.producto_id
                where sp.organizacion_id = $1 and sp.estado <> 'pausada'
                  and (sp.id = r.seguimiento_id or sp.catalogo_id is not null or sp.id in (select id from rango where n <= 3)))
    select sp.id::int, sp.item_id, sp.catalogo_id, sp.permalink, sp.producto_id::int, sp.vendedor_id::float8 vendedor_id from seguimiento_pub sp
     left join diaria d on d.id = sp.id
     where sp.organizacion_id = $1 and ($2::bigint is null or sp.producto_id = $2) and ($5::bigint[] is null or sp.id = any($5::bigint[]))
       -- Las pausadas de la competencia, cada «pausadas_dias» (Fer, 22/10; también las de un producto con regla, 14/12).
       and ($3 or sp.leido_ts is null or sp.leido_ts < now() - make_interval(days => case
              when sp.estado = 'pausada' then $7::int
              when d.importante then $10::int else $4::int end) + interval '2 hours')
       -- Lo que falló hace poco no se reintenta enseguida (salvo pedido a mano).
       and ($3 or sp.intento_ts is null or sp.intento_ts < now() - interval '20 hours')
       -- En la vuelta sola, sólo de productos a la venta: con publicación activa en Mercado Libre y stock disponible (Fer, 22/10).
       -- Las de catálogo también (Fer, 21/12): desde el 23/11 se leen con Apify por la página del catálogo, ya no gratis por la API.
       -- Las MLAU sin catálogo, sí: se leen gratis por la API.
       and (not $6::boolean or (sp.item_id like 'MLAU%' and sp.catalogo_id is null)
            or exists (select 1 from producto p where p.id = sp.producto_id and ${SQL_A_LA_VENTA}))
       -- Pausada hace más de «pausadas_meses»: frenada hasta «Reanudar».
       and (not $6::boolean or not (sp.estado = 'pausada' and $8::int > 0 and sp.pausada_desde < now() - make_interval(months => $8::int)))
     order by sp.leido_ts nulls first limit ${Math.max(1, Math.min(2000, Math.floor(o.max ?? 2000)))}`, [org, o.productoId ?? null, !!o.todas, frecuenciaDias, o.ids?.length ? o.ids : null, !o.productoId && !o.ids?.length, pausadasDias, pausadasMeses, importanteUsd, importantesDias]);
  if (!seguidas.length) return { catalogo: 0, comunes: 0, sinPresupuesto: 0 };
  const cuenta = (await nuestras(org)).cuentas[0];
  // Las MLAU (productos de vendedor) no se leen con Apify: la API dice en qué catálogo compiten (si compiten).
  const mlau = seguidas.filter((s) => s.item_id.startsWith("MLAU") && !s.catalogo_id);
  const mlauOk = new Set<number>();
  if (cuenta) for (const s of mlau) if (await leerUserProduct(cuenta, s)) mlauOk.add(s.id);
  const deCatalogo = cuenta ? seguidas.filter((s) => s.catalogo_id) : [];
  const lc = deCatalogo.length ? await leerCatalogo(org, cuenta, deCatalogo) : { leidas: 0, sinPermiso: [] as Seguida[] };
  let catalogo = lc.leidas;
  // Las de catálogo que la API no deja leer: por la página del catálogo con Apify (una por catálogo; sólo se ve la que gana).
  const pc = lc.sinPermiso.length ? await leerPaginasCatalogo(org, lc.sinPermiso) : { leidas: 0, sinPresupuesto: 0 };
  catalogo += pc.leidas;
  const comunes = seguidas.filter((s) => !deCatalogo.includes(s) && !mlau.includes(s));
  const r0 = await leerComunes(org, comunes);
  const leidas = r0.leidas, sinPresupuesto = r0.sinPresupuesto + pc.sinPresupuesto;
  if (cuenta) {
    // Si Apify dijo que compite en un catálogo, se completa por la API (gratis): vendedor, tipo y el título del catálogo.
    const ahoraCatalogo = await consulta<Seguida>(`select id::int, item_id, catalogo_id, permalink, producto_id::int, vendedor_id::float8 vendedor_id
      from seguimiento_pub where id = any($1::bigint[]) and catalogo_id is not null`, [comunes.map((s) => s.id)]);
    // (sin las que ya se leyeron con Apify porque el catálogo no dejaba)
    const otraVez = ahoraCatalogo.filter((c) => !lc.sinPermiso.some((x) => x.id === c.id));
    if (otraVez.length) catalogo += (await leerCatalogo(org, cuenta, otraVez)).leidas;
    // La entrega de las comunes, por la API (gratis), aunque no haya quedado presupuesto para leerlas con Apify.
    for (const x of comunes.filter((s) => !ahoraCatalogo.some((c) => c.id === s.id))) {
      const d = await diasDeEntrega(cuenta, x.item_id);
      if (d != null) await consulta("update seguimiento_pub set entrega_dias = $2 where id = $1", [x.id, d]);
    }
  }
  // Las que Mercado Libre dice terminadas se dejan de seguir (Fer, 22/10): una terminada no vuelve. Y lo repetido de un
  // mismo vendedor (no Clásica con Clásica, MLAU con MLA), que con la lectura recién se sabe.
  await consulta("delete from seguimiento_pub where organizacion_id = $1 and id = any($2::bigint[]) and estado = 'cerrada'", [org, seguidas.map((x) => x.id)]);
  await limpiarRepetidas(org, [...new Set(seguidas.map((x) => x.producto_id))]);
  // Con lo recién leído, la regla de precio de cada producto (lib/seguimiento/regla.ts).
  await revisarReglasDe(org, [...new Set(seguidas.map((x) => x.producto_id))]).catch((e) => console.error("[seguimiento] reglas", e));
  return { catalogo, comunes: leidas, sinPresupuesto };
}

/** Las organizaciones con algo seguido (para la vuelta diaria). */
export async function orgsConSeguimiento(): Promise<string[]> {
  return (await consulta<{ o: string }>("select distinct organizacion_id o from seguimiento_pub")).map((r) => r.o);
}
