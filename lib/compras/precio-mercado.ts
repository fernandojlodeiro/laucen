// Precio de mercado (pedido de Fer, 13/10): ¿la Clásica está al día? Una búsqueda en Mercado Libre por producto (Apify,
// el mismo actor del seguimiento de publicaciones y dentro de su tope de gasto del mes) con el título del producto.
// Cada resultado de catálogo se abre en sus vendedores (API, gratis) y se marcan las nuestras (por cuenta y por número
// de publicación), las internacionales y cuánto tardan en llegar. Después la IA dice cuáles son el mismo producto
// (lib/seguimiento/comparables.ts): con ésas, el mínimo, el cuarto más barato (p25) y la mediana. La búsqueda queda
// guardada en el producto (pestaña Seguimiento, con la marca de la IA) y las comparables más baratas se siguen solas,
// sin confirmar (lib/seguimiento/auto.ts). Se pide en tandas desde la Sugerencia de compra; cada vuelta procesa unos
// cuantos productos a la vez y se relanza sola hasta terminar (/api/precios-mercado). Tablas en db/compras.sql.
// No cambia precios.

import { verTodo, sqlVentaVisible } from "@/lib/ver-todo";
import { revalidateTag } from "next/cache";
import { consulta, una, ErrorErp } from "@/lib/erp/base";
import { ACTOR_ML, correrConEntrada, entradaBusquedaMl } from "@/lib/apify";
import { aPubEncontrada, armarEncontradas, completar, nuestras, parecido, quedaParaGastar, ultimaBusqueda, type PubEncontrada } from "@/lib/seguimiento";
import { analizarBusqueda } from "@/lib/seguimiento/auto";
import type { PubJuzgada } from "@/lib/seguimiento/comparables";
import { urlPanel } from "@/lib/tienda/dominios";

/** Resultados por búsqueda y lo que cuesta cada uno con la herramienta de Apify (lib/apify.ts, ACTOR_ML: US$ 0,001 por
 *  resultado más US$ 0,005 por corrida, repartido). */
export const RESULTADOS_POR_BUSQUEDA = 30;
export const USD_POR_RESULTADO = 0.0012;
/** Productos que se buscan a la vez y segundos de trabajo por vuelta (antes de relanzarse). */
const A_LA_VEZ = 3;
/** Mercado Libre a veces frena la búsqueda con su control anti-robots (Fer, 28/10: 17 de 20 vacías). La corrida vuelve sin
 *  resultados y sin cobrar; el producto se reintenta a los 10 minutos, hasta estas veces. */
export const REINTENTOS_BLOQUEO = 3;
export const esBloqueoMl = (mensaje: string | null | undefined) => /anti-?bot|did not let this run/i.test(mensaje ?? "");
const SEGUNDOS_POR_VUELTA = 60; // + la última tanda de búsquedas (hasta ~3 minutos): entra en los 5 minutos de la ruta
/** Máximo de productos por tanda. */
export const TOPE_TANDA = 300;

/** Lo que se guarda de cada comparable (las 15 más baratas). */
export type PubMercado = { itemId: string; titulo: string; precio: number; vendedor: string | null; permalink: string | null; motivo: string | null; entregaDias?: number | null };

/** El texto de búsqueda: el título sin lo que estorba (paréntesis, códigos SKU), hasta 60 letras. Pura. */
export function textoBusqueda(titulo: string): string {
  return titulo.replace(/\(.*?\)/g, " ").replace(/\bSKU\S*/gi, " ").replace(/[^\p{L}\p{N}.,+ -]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim();
}

/** Las comparables como se guardan en precio_mercado. Pura. */
export const aGuardar = (comparables: PubJuzgada[]): PubMercado[] => comparables.slice(0, 15).map((p) => ({
  itemId: p.itemId, titulo: p.titulo, precio: p.precio!, vendedor: p.vendedor, permalink: p.permalink, motivo: p.motivoIa ?? null, entregaDias: p.entregaDias ?? null,
}));

/** Analiza lo encontrado de un producto, lo guarda (búsqueda, seguidas automáticas y números) y lo da por hecho. */
async function cerrarProducto(org: string, productoId: number, texto: string, lista: PubEncontrada[], ts?: Date, sinPrecioPropio = false): Promise<void> {
  await guardarNumeros(org, productoId, await analizarBusqueda(org, productoId, texto, lista, { seguir: true, ts, sinPrecioPropio }));
}

async function guardarNumeros(org: string, productoId: number, a: Awaited<ReturnType<typeof analizarBusqueda>>): Promise<void> {
  await consulta(`update precio_mercado set estado = 'ok', error = null, ts = now(), encontradas = $3, minimo = $4, p25 = $5, mediana = $6, resultados = $7::jsonb
                   where organizacion_id = $1 and producto_id = $2`, [org, productoId, a.comparables.length, a.minimo, a.p25, a.mediana, JSON.stringify(aGuardar(a.comparables))]);
}

// ── Vendedores referentes: lo ya leído, gratis (Fer, 28/10) ─────────────

/** Mínimo de palabras de nuestro título que tiene que tener una publicación de un vendedor referente para pasársela a la IA,
 *  y cuántas como mucho (las más parecidas). */
export const PARECIDO_REFERENTE = 0.5;
export const CANDIDATAS_REFERENTE = 10;

/** Las publicaciones ya leídas de los vendedores referentes (lib/compras/vendedor-referente.ts), sin repetidas. */
export async function publicacionesReferentes(org: string): Promise<Record<string, unknown>[]> {
  const r = await consulta<{ x: Record<string, unknown> }>(`
    select distinct on (coalesce(x ->> 'itemId', x ->> 'id')) x from vendedor_referente v, jsonb_array_elements(v.items) x
     where v.organizacion_id = $1 and v.estado = 'terminada' order by coalesce(x ->> 'itemId', x ->> 'id'), v.id desc`, [org]);
  return r.map((f) => f.x);
}

/** Las publicaciones de los referentes que se parecen a nuestro título (la mitad de las palabras o más), las más parecidas
 *  primero. Pura. */
export function candidatasReferentes(texto: string, pubs: Record<string, unknown>[]): Record<string, unknown>[] {
  return pubs.map((x) => ({ x, p: parecido(texto, String(x.title ?? "")) })).filter((c) => c.p >= PARECIDO_REFERENTE)
    .sort((a, b) => b.p - a.p).slice(0, CANDIDATAS_REFERENTE).map((c) => c.x);
}

/** Prueba un producto con lo ya leído de los referentes: si la IA encuentra iguales, queda con precio sin gastar Apify. */
async function conReferentes(org: string, productoId: number, texto: string, pubs: Record<string, unknown>[]): Promise<boolean> {
  const cand = candidatasReferentes(texto, pubs);
  if (!cand.length) return false;
  const a = await analizarBusqueda(org, productoId, texto, await armarEncontradas(org, cand), { seguir: true, sinPrecioPropio: true });
  if (!a.comparables.length) return false;
  await guardarNumeros(org, productoId, a);
  return true;
}

/** Tope de gasto de Apify de la búsqueda «para todos» (Fer, 28/10: «usamos hasta ahí y vemos qué logró»). */
export const TOPE_TODOS_USD = 50;

/** Los productos para «precio de mercado para todos»: los que se vendieron en los últimos 6 años (sin notebooks) y no
 *  tienen precio de mercado (ni búsqueda con iguales ni una seguida que compita), de lo que más plata movió (en dólares de
 *  cada día) a lo que menos. */
export async function productosSinMercado(org: string): Promise<{ id: number; titulo: string; usd: number | null }[]> {
  const visible = sqlVentaVisible(await verTodo(), "e.pedido_id");
  return consulta(`
    with ventas as (
      select va.producto_id, (e.fecha at time zone 'America/Argentina/Buenos_Aires')::date dia, sum(coalesce(e.total, e.precio_unit * e.cantidad)) ars
        from venta_estadistica e join variacion va on va.id = e.variacion_id
        join producto pr on pr.id = va.producto_id left join familia fa on fa.id = pr.familia_id
       where e.organizacion_id = $1 and ${visible} and e.estado not in ('cancelled', 'cancelado', 'invalid') and e.cantidad > 0
         and e.fecha > now() - interval '6 years' and not es_notebook(pr.titulo) and not coalesce(fa.nombre ~* '^notebook', false)
       group by 1, 2),
    dias as (select dia, tc_del_dia($1, dia) tc from (select distinct dia from ventas) d),
    plata as (select v.producto_id, sum(v.ars / nullif(d.tc, 0)) usd from ventas v join dias d using (dia) group by 1)
    select p.id::int, p.titulo, plata.usd::float8 usd from plata join producto p on p.id = plata.producto_id
     where not exists (select 1 from precio_mercado pm where pm.producto_id = p.id and pm.estado = 'ok' and pm.minimo > 0)
       and not exists (select 1 from seguimiento_pub s where s.producto_id = p.id and s.estado = 'activa' and s.precio > 0
                          and coalesce(s.moneda, 'ARS') = 'ARS' and s.confirmada and not s.excluido and not coalesce(s.internacional, false))
     order by plata.usd desc nulls last, p.id`, [org]);
}

/** «Precio de mercado para todos»: una tanda con todos los que no tienen, en orden de plata, con tope de gasto propio y
 *  probando antes, gratis, con lo leído de los vendedores referentes. */
export async function pedirTandaTodos(org: string, usuarioId: string, topeUsd = TOPE_TODOS_USD): Promise<{ total: number }> {
  const lista = (await productosSinMercado(org)).filter((p) => textoBusqueda(p.titulo).length >= 3);
  if (!lista.length) throw new ErrorErp("Todos los productos ya tienen precio de mercado.");
  const t = await una<{ id: number; token: string }>(`insert into precio_mercado_tanda (organizacion_id, total, usuario_id, tope_usd, referentes)
    values ($1, $2, $3, $4, true) returning id::int, token::text`, [org, lista.length, usuarioId, topeUsd]);
  await consulta(`
    insert into precio_mercado (organizacion_id, producto_id, tanda_id, texto, estado, orden, ts)
    select $1, (x->>'id')::bigint, $2, x->>'texto', 'pendiente', (x->>'orden')::int, null from jsonb_array_elements($3::jsonb) x
    on conflict (organizacion_id, producto_id) do update set tanda_id = excluded.tanda_id, texto = excluded.texto, estado = 'pendiente', error = null, orden = excluded.orden, ts = null`,
    [org, t!.id, JSON.stringify(lista.map((p, i) => ({ id: p.id, texto: textoBusqueda(p.titulo), orden: i + 1 })))]);
  await relanzar(t!.id, t!.token);
  return { total: lista.length };
}

/** Pide una tanda: los productos quedan pendientes y arranca la primera vuelta. Devuelve cuántos y el costo estimado. */
export async function pedirTanda(org: string, usuarioId: string, productos: { id: number; titulo: string }[]): Promise<{ total: number; usd: number }> {
  const lista = productos.filter((p) => textoBusqueda(p.titulo).length >= 3).slice(0, TOPE_TANDA);
  if (!lista.length) throw new ErrorErp("No hay productos para buscar.");
  const usd = lista.length * RESULTADOS_POR_BUSQUEDA * USD_POR_RESULTADO;
  const queda = await quedaParaGastar(org);
  if (queda < usd) throw new ErrorErp(`La búsqueda costaría unos US$ ${usd.toFixed(2)} y en el mes quedan US$ ${queda.toFixed(2)} del tope del seguimiento (Configuración › Seguimiento de publicaciones).`);
  const t = await una<{ id: number; token: string }>("insert into precio_mercado_tanda (organizacion_id, total, usuario_id) values ($1, $2, $3) returning id::int, token::text", [org, lista.length, usuarioId]);
  await consulta(`
    insert into precio_mercado (organizacion_id, producto_id, tanda_id, texto, estado)
    select $1, (x->>'id')::bigint, $2, x->>'texto', 'pendiente' from jsonb_array_elements($3::jsonb) x
    on conflict (organizacion_id, producto_id) do update set tanda_id = excluded.tanda_id, texto = excluded.texto, estado = 'pendiente', error = null`,
    [org, t!.id, JSON.stringify(lista.map((p) => ({ id: p.id, texto: textoBusqueda(p.titulo) })))]);
  await relanzar(t!.id, t!.token);
  return { total: lista.length, usd };
}

/** Llama a la ruta que procesa la tanda (sin esperar a que termine). */
async function relanzar(tanda: number, token: string, extra = ""): Promise<void> {
  const base = urlPanel();
  if (!base) return;
  await fetch(`${base}/api/precios-mercado?tanda=${tanda}&token=${token}${extra}`, { cache: "no-store", signal: AbortSignal.timeout(3000) }).catch(() => {});
}

/** Una vuelta de la tanda: busca de a varios productos hasta el tiempo de la vuelta y, si quedan, se relanza. */
export async function procesarTanda(tanda: number, token: string): Promise<{ hechos: number; quedan: number; estado: string }> {
  const t = await una<{ organizacion_id: string; estado: string; tope_usd: number | null; referentes: boolean }>(
    "select organizacion_id, estado, tope_usd::float8, referentes from precio_mercado_tanda where id = $1 and token = $2::uuid", [tanda, token]);
  if (!t) throw new ErrorErp("Tanda desconocida.");
  if (t.estado !== "corriendo") return { hechos: 0, quedan: 0, estado: t.estado };
  const org = t.organizacion_id;
  // Marca que está trabajando (el reanudador de la base no la relanza mientras tanto).
  await consulta("update precio_mercado_tanda set actualizado_ts = now() where id = $1", [tanda]);
  const t0 = Date.now();
  let hechos = 0;
  // Lo ya leído de los vendedores referentes, una vez por vuelta (gratis).
  const referentes = t.referentes ? await publicacionesReferentes(org).catch(() => []) : [];
  while (Date.now() - t0 < SEGUNDOS_POR_VUELTA * 1000) {
    // Se toman de a varios marcándolos (otra vuelta en paralelo no los repite).
    const lote = await consulta<{ producto_id: number; texto: string }>(`
      update precio_mercado pm set ts = now() from producto p
       where pm.organizacion_id = $1 and pm.tanda_id = $2 and p.id = pm.producto_id
         and (pm.organizacion_id, pm.producto_id) in (
           select organizacion_id, producto_id from precio_mercado
            where organizacion_id = $1 and tanda_id = $2 and estado = 'pendiente' and (ts is null or ts < now() - interval '10 minutes')
            order by orden nulls last, producto_id limit $3 for update skip locked)
      returning pm.producto_id::int, pm.texto`, [org, tanda, A_LA_VEZ]);
    if (!lote.length) break;
    const queda = await quedaParaGastar(org);
    if (queda < lote.length * RESULTADOS_POR_BUSQUEDA * USD_POR_RESULTADO) {
      await consulta("update precio_mercado_tanda set estado = 'cortada', mensaje = 'Se llegó al tope de gasto del mes del seguimiento.', actualizado_ts = now() where id = $1", [tanda]);
      await consulta("update precio_mercado set ts = null where organizacion_id = $1 and tanda_id = $2 and estado = 'pendiente'", [org, tanda]);
      return { hechos, quedan: -1, estado: "cortada" };
    }
    // El tope propio de la tanda (la de «para todos»): antes de gastar más de lo que queda, se corta.
    if (t.tope_usd != null) {
      const g = await una<{ gastado: number }>("select gastado_usd::float8 gastado from precio_mercado_tanda where id = $1", [tanda]);
      if ((g?.gastado ?? 0) + lote.length * RESULTADOS_POR_BUSQUEDA * USD_POR_RESULTADO > t.tope_usd) {
        await consulta("update precio_mercado_tanda set estado = 'cortada', mensaje = $2, actualizado_ts = now() where id = $1",
          [tanda, `Se llegó al tope de esta búsqueda (US$ ${t.tope_usd}).`]);
        await consulta("update precio_mercado set ts = null where organizacion_id = $1 and tanda_id = $2 and estado = 'pendiente'", [org, tanda]);
        return { hechos, quedan: -1, estado: "cortada" };
      }
    }
    await Promise.all(lote.map(async (p) => {
      // Primero, gratis, con lo leído de los referentes; si ahí no hay iguales, la búsqueda en Mercado Libre.
      if (referentes.length && await conReferentes(org, p.producto_id, p.texto, referentes).catch(() => false)) return;
      const c = await correrConEntrada(ACTOR_ML, entradaBusquedaMl(p.texto, RESULTADOS_POR_BUSQUEDA),
        { max: RESULTADOS_POR_BUSQUEDA, esperaSeg: 120, topeUsd: 0.2 });
      const costo = Math.max(c.costoUsd ?? 0, c.items.length * USD_POR_RESULTADO);
      await consulta("update precio_mercado_tanda set gastado_usd = gastado_usd + $2 where id = $1", [tanda, costo]);
      await consulta("insert into seguimiento_corrida (organizacion_id, tipo, producto_id, run_id, costo_usd, publicaciones, error) values ($1, 'busqueda', $2, $3, $4, $5, $6)",
        [org, p.producto_id, c.runId ?? null, costo, c.items.length, c.error ?? null]);
      // La cuenta de Apify llegó a su límite del mes: no es error del producto, la tanda se corta (queda pendiente).
      if (!c.items.length && /usage hard limit|limit exceeded/i.test(c.error ?? "")) {
        await consulta("update precio_mercado set ts = null where organizacion_id = $1 and producto_id = $2", [org, p.producto_id]);
        await consulta("update precio_mercado_tanda set estado = 'cortada', mensaje = 'La cuenta de Apify llegó a su límite de uso del mes (se sube en Apify › Billing).', actualizado_ts = now() where id = $1", [tanda]);
        return;
      }
      if (!c.items.length) {
        // Frenado por el control anti-robots de Mercado Libre: queda pendiente y se reintenta más tarde (ts = ahora: la
        // vuelta no lo toma hasta dentro de 10 minutos), hasta REINTENTOS_BLOQUEO veces.
        const r = esBloqueoMl(c.mensaje) ? await una<{ intentos: number }>(
          "update precio_mercado set intentos = intentos + 1, ts = now() where organizacion_id = $1 and producto_id = $2 and intentos < $3 returning intentos",
          [org, p.producto_id, REINTENTOS_BLOQUEO]) : null;
        if (r) return;
        await consulta("update precio_mercado set estado = 'error', error = $3, ts = now() where organizacion_id = $1 and producto_id = $2",
          [org, p.producto_id, esBloqueoMl(c.mensaje) ? "Mercado Libre frenó la búsqueda (control anti-robots)" : c.error ? c.error.slice(0, 200) : "Sin resultados"]);
        return;
      }
      try {
        // En la de «para todos» (referentes), sin el filtro de precio contra nuestra Clásica: son productos sin precio cierto.
        await cerrarProducto(org, p.producto_id, p.texto, await armarEncontradas(org, c.items as Record<string, unknown>[]), undefined, t.referentes);
      } catch (e) {
        await consulta("update precio_mercado set estado = 'error', error = $3, ts = now() where organizacion_id = $1 and producto_id = $2",
          [org, p.producto_id, (e instanceof Error ? e.message : String(e)).slice(0, 200)]);
      }
    }));
    hechos += lote.length;
    const sigue = await una<{ estado: string }>("select estado from precio_mercado_tanda where id = $1", [tanda]);
    if (sigue?.estado !== "corriendo") {
      await consulta("update precio_mercado set ts = null where organizacion_id = $1 and tanda_id = $2 and estado = 'pendiente'", [org, tanda]);
      return { hechos, quedan: -1, estado: sigue?.estado ?? "cortada" };
    }
  }
  // La sugerencia de compra guarda su cálculo: se descarta para que muestre los precios nuevos.
  try { revalidateTag(`sugerencia-compra-${org}`); } catch { /* fuera de Next */ }
  const r = await una<{ n: number }>("select count(*)::int n from precio_mercado where organizacion_id = $1 and tanda_id = $2 and estado = 'pendiente'", [org, tanda]);
  const quedan = r?.n ?? 0;
  if (quedan > 0) {
    await consulta("update precio_mercado_tanda set actualizado_ts = now() where id = $1", [tanda]);
    // Si en esta vuelta no había nada para tomar (sólo quedan reintentos esperando), no se relanza ya: la retoma el
    // reanudador de la base a los pocos minutos.
    if (hechos > 0) await relanzar(tanda, token);
    return { hechos, quedan, estado: "corriendo" };
  }
  await consulta("update precio_mercado_tanda set estado = 'terminada', actualizado_ts = now() where id = $1", [tanda]);
  return { hechos, quedan: 0, estado: "terminada" };
}

/** Sigue las tandas que quedaron a medias (una vuelta que se cortó o que nunca arrancó): la llaman el cron del
 *  seguimiento (todas) y la Sugerencia de compra al abrirse (las de su organización). */
export async function seguirTandas(org?: string): Promise<number> {
  const ts = await consulta<{ id: number; token: string }>(`
    select id::int, token::text from precio_mercado_tanda
     where estado = 'corriendo' and actualizado_ts < now() - interval '7 minutes' and ($1::text is null or organizacion_id = $1)`, [org ?? null]);
  for (const t of ts) await relanzar(t.id, t.token);
  return ts.length;
}

/** La última tanda de la organización (para mostrar el avance). */
export async function ultimaTanda(org: string): Promise<{ id: number; total: number; hechos: number; errores: number; estado: string; mensaje: string | null; creado: Date; tope: number | null; gastado: number; conPrecio: number } | null> {
  return una(`
    select t.id::int, t.total, t.estado, t.mensaje, t.creado_ts creado, t.tope_usd::float8 tope, t.gastado_usd::float8 gastado,
           (select count(*)::int from precio_mercado pm where pm.tanda_id = t.id and pm.estado = 'ok' and pm.minimo > 0) "conPrecio",
           (select count(*)::int from precio_mercado pm where pm.tanda_id = t.id and pm.estado = 'ok') hechos,
           (select count(*)::int from precio_mercado pm where pm.tanda_id = t.id and pm.estado = 'error') errores
      from precio_mercado_tanda t where t.organizacion_id = $1 order by t.id desc limit 1`, [org]);
}

/** Precio de mercado de cada producto (los que tienen). */
export async function preciosDeMercado(org: string, productos: number[]): Promise<Map<number, { mediana: number | null; p25: number | null; minimo: number | null; encontradas: number; ts: Date }>> {
  if (!productos.length) return new Map();
  const r = await consulta<{ producto_id: number; mediana: number | null; p25: number | null; minimo: number | null; encontradas: number; ts: Date }>(`
    select producto_id::int, mediana::float8, p25::float8, minimo::float8, encontradas, ts from precio_mercado
     where organizacion_id = $1 and producto_id = any($2::bigint[]) and estado = 'ok'`, [org, productos]);
  return new Map(r.map((x) => [x.producto_id, x]));
}

/** El mejor precio de mercado de cada producto (Fer, 28/10): el más barato entre lo que juzgó igual la IA en la última
 *  búsqueda (precio_mercado.minimo) y las publicaciones de la competencia que se siguen (pestaña Seguimiento) que hoy
 *  compiten: activas, en pesos, revisadas, ni excluidas ni internacionales (el mismo criterio que la regla de precio). */
export async function mejorDelMercado(org: string, productos: number[]): Promise<Map<number, { precio: number; de: "busqueda" | "seguimiento"; vendedor: string | null; url: string | null; ts: Date | null }>> {
  if (!productos.length) return new Map();
  const r = await consulta<{ producto_id: number; precio: number; de: "busqueda" | "seguimiento"; vendedor: string | null; url: string | null; ts: Date | null }>(`
    select distinct on (producto_id) producto_id::int, precio::float8, de, vendedor, url, ts from (
      select pm.producto_id, pm.minimo precio, 'busqueda' de, pm.resultados -> 0 ->> 'vendedor' vendedor, pm.resultados -> 0 ->> 'permalink' url, pm.ts
        from precio_mercado pm where pm.organizacion_id = $1 and pm.producto_id = any($2::bigint[]) and pm.estado = 'ok' and pm.minimo > 0
      union all
      select sp.producto_id, sp.precio, 'seguimiento', sp.vendedor, sp.permalink, sp.leido_ts
        from seguimiento_pub sp where sp.organizacion_id = $1 and sp.producto_id = any($2::bigint[]) and sp.estado = 'activa' and sp.precio > 0
         and coalesce(sp.moneda, 'ARS') = 'ARS' and not sp.excluido and not coalesce(sp.internacional, false) and sp.confirmada) x
     order by producto_id, precio`, [org, productos]);
  return new Map(r.map(({ producto_id, ...x }) => [producto_id, x]));
}

/** Vuelve a analizar lo ya buscado, sin pagar otra búsqueda: la última búsqueda guardada del producto o, si no hay, lo
 *  que quedó en precio_mercado. Saca las nuestras, juzga con la IA, sigue las comparables y recalcula los números.
 *  Sirve para lo buscado antes de que existiera el seguimiento automático. Devuelve cuántos productos hizo. */
export async function reanalizarGuardados(org: string, o: { productos?: number[]; segundos?: number; antes?: Date; sinPrecioPropio?: boolean } = {}): Promise<{ hechos: number; quedan: number }> {
  const t0 = Date.now();
  const filas = await consulta<{ producto_id: number; texto: string; resultados: { itemId?: string; titulo: string; precio: number; vendedor: string | null; permalink: string | null }[] }>(`
    select producto_id::int, texto, resultados from precio_mercado
     where organizacion_id = $1 and ($2::bigint[] is null or producto_id = any($2::bigint[]))
       and (jsonb_array_length(resultados) > 0 or exists (select 1 from seguimiento_busqueda b where b.organizacion_id = $1 and b.producto_id = precio_mercado.producto_id))
       -- Lo ya analizado por la IA guarda el motivo de cada comparable; con «antes», se rehace lo analizado antes de esa hora.
       and (case when $3::timestamptz is null then not coalesce(resultados -> 0 ? 'motivo', false) else estado = 'ok' and ts < $3 end)
     order by producto_id`, [org, o.productos?.length ? o.productos : null, o.antes ?? null]);
  const { cuentas, apodos } = await nuestras(org);
  let n = 0;
  for (const f of filas) {
    if (o.segundos && Date.now() - t0 > o.segundos * 1000) break;
    try {
      const b = await ultimaBusqueda(org, f.producto_id).catch(() => null);
      let lista: PubEncontrada[];
      if (b?.resultados.length) lista = await completar(org, cuentas, apodos, b.resultados.map((x) => ({ ...x, propia: undefined })));
      else lista = await completar(org, cuentas, apodos, f.resultados
        .map((r) => aPubEncontrada({ id: r.itemId, url: r.permalink, title: r.titulo, price: r.precio, sellerName: r.vendedor, currency: "ARS" }))
        .filter((x): x is PubEncontrada => !!x));
      await cerrarProducto(org, f.producto_id, b?.texto ?? f.texto, lista, b?.ts, o.sinPrecioPropio);
    } catch (e) {
      console.error("[precios-mercado] reanalizar", f.producto_id, e);
      await consulta("update precio_mercado set error = $3 where organizacion_id = $1 and producto_id = $2",
        [org, f.producto_id, `Reanálisis: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`]).catch(() => {});
      continue;
    }
    n++;
  }
  try { revalidateTag(`sugerencia-compra-${org}`); } catch { /* fuera de Next */ }
  return { hechos: n, quedan: filas.length - n };
}

/** reanalizarGuardados de la organización de una tanda (la ruta lo pide con el token de la tanda). */
export async function reanalizarDeTanda(tanda: number, token: string, antes?: Date): Promise<number> {
  const t = await una<{ organizacion_id: string; referentes: boolean }>("select organizacion_id, referentes from precio_mercado_tanda where id = $1 and token = $2::uuid", [tanda, token]);
  if (!t) throw new ErrorErp("Tanda desconocida.");
  // La de «para todos»: se rehacen sólo sus productos que quedaron sin iguales, sin el filtro de precio contra la Clásica.
  const productos = t.referentes ? (await consulta<{ id: number }>(
    "select producto_id::int id from precio_mercado where tanda_id = $1 and estado = 'ok' and minimo is null", [tanda])).map((x) => x.id) : undefined;
  if (productos && !productos.length) return 0;
  // Hasta unos minutos por vuelta (la ruta tiene 5); si quedan, se relanza. Lo que pasó queda anotado en la tanda.
  let r: { hechos: number; quedan: number };
  try {
    r = await reanalizarGuardados(t.organizacion_id, { segundos: 180, antes, productos, sinPrecioPropio: t.referentes });
  } catch (e) {
    await consulta("update precio_mercado_tanda set mensaje = $2 where id = $1", [tanda, `Reanálisis: ${(e instanceof Error ? e.message : String(e)).slice(0, 300)}`]);
    throw e;
  }
  await consulta("update precio_mercado_tanda set mensaje = $2 where id = $1", [tanda, `Reanálisis: ${r.hechos} hechos, quedan ${r.quedan}.`]);
  if (r.quedan > 0 && r.hechos > 0) await relanzar(tanda, token, antes ? `&reanalizar=1&antes=${encodeURIComponent(antes.toISOString())}` : "&reanalizar=1");
  return r.hechos;
}
