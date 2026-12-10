// La regla de precio de un producto (pedido de Fer, 11/10): mirando las
// publicaciones que se siguen (lib/seguimiento/), baja el precio de la lista
// Clásicas del producto. Nunca toca Mercado Libre directo: desde la lista, el
// esquema de precios lo lleva a todas las cuentas y planes (lib/precios-ml).
//   · modo «propuesta»: deja el cambio esperando «Aplicar» en la pestaña Seguimiento.
//   · modo «automatico»: cambia la lista sola.
// Baja hasta el objetivo, nunca por debajo del piso, y si la Clásica está debajo del piso la sube al piso sola, en
// cualquier modo (Fer, 10/12). Debajo del piso sólo con «Vender debajo del piso» (doble confirmación): ahí la regla no lo
// toca y el producto figura en Para revisar › Debajo del piso hasta «Volver a la regla». El piso puede ser fijo en pesos o, desde el 1/12 (Fer), un margen
// mínimo sobre el costo: se calcula cada vez con el costo en dólares al dólar del día (lib/seguimiento/piso.ts), así
// sigue al dólar solo; la vuelta diaria del seguimiento revisa todas las reglas con piso por margen. Con «También subir» (Fer, 12/10), si el
// competidor sube (o cambia el más barato por uno más caro) sube hasta el objetivo, nunca por encima del techo.
// Se revisa después de cada lectura de las seguidas y con «Revisar ahora».

import { consulta, una, enTransaccion, ErrorErp } from "@/lib/erp/base";
import { guardarPrecio, precioDe } from "@/lib/precios";
import { canalesMl } from "@/lib/precios-ml/datos";
import { formatear } from "@/lib/moneda";

import { MODOS_REGLA, COMO_REGLA, objetivoDe, decidir, decidirVariacion, textoMargen, margenSobreCosto, sqlVigente, DIAS_VIGENCIA, pisoDe, type ModoRegla, type ComoRegla, type BasePiso, type Aviso } from "@/lib/seguimiento/regla-calculo";
import { basesPiso } from "@/lib/seguimiento/piso";
export { MODOS_REGLA, COMO_REGLA, objetivoDe, decidir, type ModoRegla, type ComoRegla };
/** El techo con que arranca una regla nueva (Fer, 1/12): sin competencia, el doble del costo. */
export const TECHO_MARGEN_GENERAL = 100;

export type Regla = {
  modo: ModoRegla; contra: "mas_barato" | "una"; seguimientoId: number | null; como: ComoRegla; diferencia: number; piso: number | null; subir: boolean; techo: number | null;
  /** Piso por margen: % mínimo de ganancia sobre el costo (null = piso fijo en pesos). */
  pisoMargen: number | null;
  /** Techo sin competencia: % sobre el costo (100 = el doble del costo). */
  techoMargen: number | null;
  revisadaTs: Date | null; resultado: string | null;
  /** «Vender debajo del piso» (Fer, 10/12): quién y cuándo lo mandó debajo del piso, y a qué precio. Mientras esté, la regla no lo toca. */
  bajoPiso: { ts: Date; por: string | null; precio: number } | null;
};

// Por defecto (Fer, 4/12): «X % abajo», 1 %.
const REGLA_VACIA: Regla = { modo: "apagada", contra: "mas_barato", seguimientoId: null, como: "pct", diferencia: 1, piso: null, subir: false, techo: null, pisoMargen: null, techoMargen: null, revisadaTs: null, resultado: null, bajoPiso: null };

export async function reglaDe(org: string, productoId: number): Promise<Regla> {
  const r = await una<{ modo: ModoRegla; contra: "mas_barato" | "una"; seguimiento_id: number | null; como: ComoRegla; diferencia: number; piso: number | null; subir: boolean; techo: number | null; piso_margen_pct: number | null; techo_margen_pct: number | null; revisada_ts: Date | null; resultado: string | null;
    bajo_piso_ts: Date | null; bajo_piso_por: string | null; bajo_piso_precio: number | null }>(`
    select r.modo, r.contra, r.seguimiento_id::int, r.como, r.diferencia::float8, r.piso::float8, r.subir, r.techo::float8, r.piso_margen_pct::float8, r.techo_margen_pct::float8, r.revisada_ts, r.resultado,
           r.bajo_piso_ts, coalesce(u.nombre, u.email, r.bajo_piso_por) bajo_piso_por, r.bajo_piso_precio::float8
      from seguimiento_regla r left join usuarios u on u.id::text = r.bajo_piso_por where r.organizacion_id = $1 and r.producto_id = $2`, [org, productoId]);
  return r ? { modo: r.modo, contra: r.contra, seguimientoId: r.seguimiento_id, como: r.como, diferencia: r.diferencia, piso: r.piso, subir: r.subir, techo: r.techo, pisoMargen: r.piso_margen_pct, techoMargen: r.techo_margen_pct, revisadaTs: r.revisada_ts, resultado: r.resultado,
    bajoPiso: r.bajo_piso_ts ? { ts: r.bajo_piso_ts, por: r.bajo_piso_por, precio: r.bajo_piso_precio ?? 0 } : null } : REGLA_VACIA;
}

export async function guardarRegla(org: string, productoId: number, r: Omit<Regla, "revisadaTs" | "resultado" | "bajoPiso">): Promise<void> {
  if (r.pisoMargen != null && !(r.pisoMargen >= 0 && r.pisoMargen < 100000)) throw new ErrorErp("El margen mínimo va de 0 % a 99.999 % sobre el costo.");
  if (r.modo !== "apagada" && r.pisoMargen == null && !(r.piso && r.piso > 0)) throw new ErrorErp("Para prenderla, cargá el piso: el margen mínimo sobre el costo o el precio más bajo al que puede llegar la Clásica.");
  // Sin tope práctico (Fer, 2/12: hay productos que se venden a más de 10 veces el costo).
  if (r.techoMargen != null && !(r.techoMargen >= 0 && r.techoMargen < 100000)) throw new ErrorErp("El techo va de 0 % a 99.999 % sobre el costo.");
  if (r.techoMargen != null && r.pisoMargen != null && r.techoMargen < r.pisoMargen) throw new ErrorErp("El techo (sin competencia) tiene que ser mayor que el margen mínimo del piso.");
  if (r.contra === "una" && !r.seguimientoId) throw new ErrorErp("Elegí contra qué publicación se compara.");
  if (r.como === "pct" && r.diferencia >= 100) throw new ErrorErp("El porcentaje tiene que ser menor a 100.");
  if (r.contra === "una") {
    const ok = await una("select 1 from seguimiento_pub where id = $1 and organizacion_id = $2 and producto_id = $3", [r.seguimientoId, org, productoId]);
    if (!ok) throw new ErrorErp("Esa publicación ya no se sigue.");
  }
  await consulta(`
    insert into seguimiento_regla (organizacion_id, producto_id, modo, contra, seguimiento_id, como, diferencia, piso, subir, techo, piso_margen_pct, techo_margen_pct)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
    on conflict (organizacion_id, producto_id) do update set modo = excluded.modo, contra = excluded.contra, seguimiento_id = excluded.seguimiento_id,
      como = excluded.como, diferencia = excluded.diferencia, piso = excluded.piso,
      subir = excluded.subir, techo = excluded.techo, piso_margen_pct = excluded.piso_margen_pct, techo_margen_pct = excluded.techo_margen_pct, actualizado_ts = now()`,
    [org, productoId, r.modo, r.contra, r.contra === "una" ? r.seguimientoId : null, r.como, r.como === "igual" ? 0 : r.diferencia, r.piso, r.subir, r.techo, r.pisoMargen, r.techoMargen]);
  // Al apagarla o pasarla a automático, lo que esperaba el clic ya no corre.
  if (r.modo !== "propuesta") await reemplazarPropuestas(org, productoId);
}

async function reemplazarPropuestas(org: string, productoId: number) {
  await consulta("update seguimiento_ajuste set estado = 'reemplazado', resuelto_ts = now() where organizacion_id = $1 and producto_id = $2 and estado = 'propuesto'", [org, productoId]);
}

/** La lista de la Clásica (la de las cuentas de Mercado Libre). */
export async function listaClasica(org: string): Promise<number> {
  const id = (await canalesMl(org)).find((c) => c.listaId)?.listaId;
  if (!id) throw new ErrorErp("No hay lista de la Clásica: ninguna cuenta de Mercado Libre tiene lista de precios.");
  return id;
}

/** La referencia: la más barata de las seguidas activas (o la elegida), con lo último leído. Si la elegida dejó de estar
 *  activa (pausada, terminada, excluida), la regla sigue con la más barata de las que quedan (Fer, 14/10) y lo dice. */
async function referenciaDe(org: string, productoId: number, r: Regla): Promise<{ id: number; precio: number; texto: string } | null> {
  const elegida = r.contra === "una" ? r.seguimientoId : null;
  const f = await una<{ id: number; precio: number; vendedor: string | null; item_id: string; es_elegida: boolean }>(`
    select id::int, precio::float8, vendedor, item_id, id = $3 es_elegida from seguimiento_pub
     where organizacion_id = $1 and producto_id = $2 and estado = 'activa' and precio is not null and coalesce(moneda, 'ARS') = 'ARS'
       -- Las excluidas a mano y las internacionales no cuentan (Fer, 12/10).
       and not excluido and not coalesce(internacional, false)
       -- Las que siguió sola la búsqueda de mercado cuentan recién cuando una persona las confirma (Fer, 13/10).
       and confirmada
       -- Y sólo con una lectura buena reciente (Fer, 2/12): un precio viejo o que ML no devolvió no mueve el precio.
       and ${sqlVigente("seguimiento_pub")}
     order by id = $3 desc nulls last, precio limit 1`, [org, productoId, elegida]);
  if (!f) return null;
  const texto = `${f.vendedor ?? f.item_id} a ${formatear(f.precio, "ARS")}`;
  return { id: f.id, precio: f.precio, texto: elegida && !f.es_elegida ? `${texto} (la elegida no está activa: se usa la más barata que sigue)` : texto };
}

const fmt = (n: number) => formatear(n, "ARS");

/** «15 % sobre el costo de US$ 3,02 al dólar de $ 1.630»: de dónde sale el piso por margen. */
export function textoPiso(margen: number, b: BasePiso): string {
  return `${margen.toLocaleString("es-AR")} % sobre el costo de ${formatear(b.costoUsd, "USD")} al dólar de ${fmt(b.tc)}`;
}

/** Revisa la regla de un producto con lo último leído y hace lo que corresponda. Devuelve lo que pasó, en criollo.
 *  Deja también los avisos para la pantalla «Para revisar» (en el piso, sin competencia, referencia rara, cambió quién
 *  manda): un aviso nuevo, o uno que cambió, vuelve a pedir que una persona lo mire. */
export async function revisarRegla(org: string, productoId: number, usuario: string | null = null): Promise<string> {
  const r = await reglaDe(org, productoId);
  if (r.modo === "apagada") return "La regla está apagada.";
  if (r.bajoPiso) {
    // Lo mandó una persona debajo del piso (Fer, 10/12): la regla no lo toca hasta «Volver a la regla».
    await reemplazarPropuestas(org, productoId);
    const t = `No se cambió nada: ${r.bajoPiso.por ?? "una persona"} lo mandó debajo del piso (${fmt(r.bajoPiso.precio)}) el ${new Date(r.bajoPiso.ts).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}. La regla no lo toca hasta «Volver a la regla».`;
    await consulta("update seguimiento_regla set revisada_ts = now(), resultado = $3 where organizacion_id = $1 and producto_id = $2", [org, productoId, t]);
    return t;
  }
  const ref = await referenciaDe(org, productoId, r);
  if (!ref) {
    // Sin referencia porque las activas no se leyeron hace poco: no se toca el precio (no va al techo con datos viejos).
    const viejas = await una<{ n: number }>(`select count(*)::int n from seguimiento_pub where organizacion_id = $1 and producto_id = $2 and estado = 'activa'
      and not excluido and not coalesce(internacional, false) and confirmada and not ${sqlVigente("seguimiento_pub")}`, [org, productoId]);
    if (viejas?.n) {
      await reemplazarPropuestas(org, productoId);
      const t = `No se cambió nada: ${viejas.n === 1 ? "la seguida activa no se leyó" : `las ${viejas.n} seguidas activas no se leyeron`} en los últimos ${DIAS_VIGENCIA} días (o Mercado Libre no las devolvió). Tocá «Leer ahora».`;
      const antes = await una<{ avisos: string[] }>("select avisos from seguimiento_regla where organizacion_id = $1 and producto_id = $2", [org, productoId]);
      const igual = JSON.stringify(antes?.avisos ?? []) === JSON.stringify(["sin_lectura"]);
      await consulta(`update seguimiento_regla set revisada_ts = now(), resultado = $3, avisos = '{sin_lectura}', avisos_ts = case when $4 then avisos_ts else now() end
                       where organizacion_id = $1 and producto_id = $2`, [org, productoId, t, igual]);
      return t;
    }
  }
  const lista = await listaClasica(org);
  const variaciones = await consulta<{ id: number; sku: string }>(
    "select id::int, sku from variacion where organizacion_id = $1 and producto_id = $2 and estado <> 'archivada' order by id", [org, productoId]);
  // porPiso: la Clásica estaba debajo del piso; ésos se cambian solos en cualquier modo (Fer, 10/12: nunca debajo del piso).
  const cambios: { variacion: number; sku: string; antes: number; nuevo: number; usd: number | null; porPiso: boolean }[] = [];
  const notas: string[] = [];
  const avisos = new Set<Aviso | "cambio">();
  const bases = r.pisoMargen != null || r.techoMargen != null ? await basesPiso(org, variaciones.map((v) => v.id)) : new Map<number, BasePiso | null>();
  for (const v of variaciones) {
    const p = await precioDe(org, v.id, lista);
    if (!p) { notas.push(`${v.sku}: no tiene precio en la lista`); continue; }
    const b = bases.get(v.id);
    const d = decidirVariacion(p.lista.ars, ref?.precio ?? null, r, b);
    d.avisos.forEach((a) => avisos.add(a));
    if (d.piso == null) { notas.push(`${v.sku}: ${d.motivo}`); continue; }
    const deDonde = [r.pisoMargen != null && b ? `piso ${fmt(d.piso)} (${textoPiso(r.pisoMargen, b)})` : null,
      !ref && d.techo != null && r.techoMargen != null && b ? `techo ${fmt(d.techo)} (${textoPiso(r.techoMargen, b)})` : null].filter(Boolean).join(", ");
    if (deDonde) notas.push(`${v.sku}: ${deDonde}`);
    if (d.nuevo == null) { notas.push(`${v.sku}: ${d.motivo} (${fmt(p.lista.ars)})`); continue; }
    // Un producto con precio en dólares sigue en dólares: se cambia en la misma proporción.
    cambios.push({ variacion: v.id, sku: v.sku, antes: p.lista.ars, nuevo: d.nuevo, usd: p.monedaOrigen === "USD" && p.lista.ars > 0 ? p.lista.usd * d.nuevo / p.lista.ars : null,
      porPiso: p.lista.ars < d.piso });
    if (d.motivo) notas.push(`${v.sku}: ${d.motivo}`);
  }
  const textoRef = ref ? ref.texto : "sin competencia activa";
  const base = ref ? `Referencia: ${ref.texto}; objetivo ${fmt(objetivoDe(ref.precio, r.como, r.diferencia))}.`
    : `Ninguna de las seguidas está activa con precio leído${r.techoMargen != null ? ": la Clásica sube al techo si está más abajo (el techo nunca la baja)" : ""}.`;
  // ¿Cambió quién manda? (contra la referencia de la revisión anterior; la primera vez no cuenta).
  const antes = await una<{ referencia_id: number | null; avisos: string[]; avisos_ts: Date | null; avisos_vistos_ts: Date | null }>(
    "select referencia_id::int, avisos, avisos_ts, avisos_vistos_ts from seguimiento_regla where organizacion_id = $1 and producto_id = $2", [org, productoId]);
  const cambioRef = !!antes && antes.referencia_id != null && antes.referencia_id !== (ref?.id ?? null);
  const pendiente = (antes?.avisos ?? []).includes("cambio") && (!antes?.avisos_vistos_ts || (antes.avisos_ts && antes.avisos_ts > antes.avisos_vistos_ts));
  if (cambioRef || pendiente) avisos.add("cambio");
  const lista2 = [...avisos].sort();
  const igual = JSON.stringify(lista2) === JSON.stringify([...(antes?.avisos ?? [])].sort());
  const anotar = async (t: string) => {
    await consulta(`update seguimiento_regla set revisada_ts = now(), resultado = $3, referencia_id = $4, avisos = $5,
                           avisos_ts = case when $6 then avisos_ts else now() end
                     where organizacion_id = $1 and producto_id = $2`, [org, productoId, t, ref?.id ?? null, lista2, igual && !cambioRef]);
    return t;
  };
  // Lo que esperaba el clic y ya no vale, se reemplaza por lo de hoy.
  await reemplazarPropuestas(org, productoId);
  if (!cambios.length) return anotar(`${base} No hace falta cambiar${notas.length ? ` (${notas.join("; ")})` : ""}.`);
  const solo = (x: { porPiso: boolean }) => r.modo === "automatico" || x.porPiso;
  await enTransaccion(async (c) => {
    for (const x of cambios) {
      if (solo(x)) {
        // Lo cambió la regla sola: sin usuario (el historial dice «Regla de seguimiento, automática»).
        await guardarPrecio(org, { listaId: lista, variacionId: x.variacion, importe: x.usd ?? x.nuevo, moneda: x.usd != null ? "USD" : "ARS", usuarioId: null,
          origen: "seguimiento", motivo: `${x.porPiso ? "Estaba debajo del piso, sube solo" : "Automático"}: ${ref ? `referencia ${textoRef}` : "sin competencia activa"}` }, c);
      }
      await c.query(`insert into seguimiento_ajuste (organizacion_id, producto_id, variacion_id, lista_id, antes_ars, nuevo_ars, referencia, modo, estado, resuelto_ts, usuario_id)
                     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [org, productoId, x.variacion, lista, x.antes, x.nuevo, `${ref ? textoRef : "Sin competencia activa"}${x.porPiso ? " · estaba debajo del piso" : ""}`,
         solo(x) ? "automatico" : r.modo, solo(x) ? "aplicado" : "propuesto", solo(x) ? new Date() : null, usuario]);
    }
  });
  const hechos = cambios.filter(solo), propuestos = cambios.filter((x) => !solo(x));
  const det = (xs: typeof cambios) => xs.map((x) => `${x.sku} de ${fmt(x.antes)} a ${fmt(x.nuevo)}${x.porPiso && r.modo !== "automatico" ? " (estaba debajo del piso: sube solo)" : ""}`).join("; ");
  return anotar([base, hechos.length ? `Se cambió la Clásica: ${det(hechos)}.` : "", propuestos.length ? `Propuesto cambiar la Clásica: ${det(propuestos)}. Espera «Aplicar».` : ""].filter(Boolean).join(" "));
}

/** El piso de hoy de cada variación de un producto con regla prendida (null si no se puede calcular). */
export async function pisosDe(org: string, productoId: number): Promise<{ regla: Regla; pisos: Map<number, { piso: number | null; base: BasePiso | null }> }> {
  const regla = await reglaDe(org, productoId);
  const vars = await consulta<{ id: number }>("select id::int from variacion where organizacion_id = $1 and producto_id = $2 and estado <> 'archivada'", [org, productoId]);
  const bases = regla.pisoMargen != null ? await basesPiso(org, vars.map((v) => v.id)) : new Map<number, BasePiso | null>();
  const pisos = new Map<number, { piso: number | null; base: BasePiso | null }>();
  for (const v of vars) { const b = bases.get(v.id) ?? null; pisos.set(v.id, { piso: pisoDe(regla, b), base: b }); }
  return { regla, pisos };
}

/** «Vender debajo del piso» (Fer, 10/12): una persona pone la Clásica de todas las variaciones del producto en este precio,
 *  aunque quede debajo del piso. Doble confirmación: hay que escribir el precio dos veces. Desde ese momento la regla no lo
 *  toca y el producto figura en Para revisar › Debajo del piso hasta «Volver a la regla». */
export async function venderDebajoDelPiso(org: string, productoId: number, precio: number, repetido: number, usuario: string | null): Promise<string> {
  if (!(precio > 0)) throw new ErrorErp("Escribí el precio al que querés venderlo.");
  if (Math.round(precio) !== Math.round(repetido)) throw new ErrorErp("Los dos precios no coinciden: escribí el mismo precio en los dos campos para confirmar.");
  const { regla, pisos } = await pisosDe(org, productoId);
  if (regla.modo === "apagada") throw new ErrorErp("La regla de este producto está apagada: el piso no se controla y el precio se cambia como siempre.");
  const lista = await listaClasica(org);
  const p = Math.round(precio);
  const hechos: string[] = [];
  await enTransaccion(async (c) => {
    for (const [vid, x] of pisos) {
      const actual = await precioDe(org, vid, lista, undefined, c);
      const sku = (await c.query<{ sku: string }>("select sku from variacion where id = $1", [vid])).rows[0]?.sku ?? String(vid);
      const usd = actual && actual.monedaOrigen === "USD" && actual.lista.ars > 0 ? actual.lista.usd * p / actual.lista.ars : null;
      await guardarPrecio(org, { listaId: lista, variacionId: vid, importe: usd ?? p, moneda: usd != null ? "USD" : "ARS", usuarioId: usuario,
        origen: "seguimiento", motivo: `Vendido debajo del piso a mano${x.piso != null ? ` (piso ${fmt(x.piso)})` : ""}` }, c);
      await c.query(`insert into seguimiento_ajuste (organizacion_id, producto_id, variacion_id, lista_id, antes_ars, nuevo_ars, referencia, modo, estado, resuelto_ts, usuario_id)
                     values ($1, $2, $3, $4, $5, $6, 'Vendido debajo del piso a mano', 'propuesta', 'aplicado', now(), $7)`,
        [org, productoId, vid, lista, actual?.lista.ars ?? 0, p, usuario]);
      hechos.push(`${sku} a ${fmt(p)}${textoMargen(x.base, p)}${x.piso != null ? `, piso ${fmt(x.piso)}` : ""}`);
    }
    await c.query(`update seguimiento_regla set bajo_piso_ts = now(), bajo_piso_por = $3, bajo_piso_precio = $4,
                          resultado = 'Vendido debajo del piso a mano: la regla no lo toca hasta «Volver a la regla».', revisada_ts = now()
                    where organizacion_id = $1 and producto_id = $2`, [org, productoId, usuario, p]);
    await c.query("update seguimiento_ajuste set estado = 'reemplazado', resuelto_ts = now() where organizacion_id = $1 and producto_id = $2 and estado = 'propuesto'", [org, productoId]);
  });
  return `Clásica debajo del piso: ${hechos.join("; ")}. La regla no lo toca y queda en Para revisar › Debajo del piso. Desde la lista, el esquema de precios lo lleva a Mercado Libre.`;
}

/** «Volver a la regla»: saca la marca de «debajo del piso» y la regla vuelve a mandar (si está debajo del piso, sube al piso). */
export async function volverALaRegla(org: string, productoId: number, usuario: string | null): Promise<string> {
  await consulta("update seguimiento_regla set bajo_piso_ts = null, bajo_piso_por = null, bajo_piso_precio = null where organizacion_id = $1 and producto_id = $2",
    [org, productoId]);
  return revisarRegla(org, productoId, usuario);
}

/** ¿Este precio de la Clásica queda debajo del piso de un producto con la regla prendida? Devuelve el motivo para no grabarlo
 *  (Fer, 10/12: nunca debajo del piso salvo «Vender debajo del piso»), o null si se puede. */
export async function controlPiso(org: string, listaId: number, variacionId: number, importeArs: number): Promise<string | null> {
  const lista = await listaClasica(org).catch(() => null);
  if (lista !== listaId) return null;
  const r = await una<{ producto_id: number }>(`
    select r.producto_id::int from variacion v join seguimiento_regla r on r.organizacion_id = v.organizacion_id and r.producto_id = v.producto_id
     where v.id = $2 and v.organizacion_id = $1 and r.modo <> 'apagada' and r.bajo_piso_ts is null`, [org, variacionId]);
  if (!r) return null;
  const { pisos } = await pisosDe(org, r.producto_id);
  const x = pisos.get(variacionId);
  if (x?.piso == null || importeArs >= x.piso) return null;
  return `${fmt(importeArs)} queda debajo del piso de la regla de precio (${fmt(x.piso)}${textoMargen(x.base, x.piso)}). Para venderlo igual, usá «Vender debajo del piso» en la pestaña Seguimiento del producto.`;
}

/** Los productos con la regla prendida cuya Clásica cambió en los últimos minutos (una planilla, una importación, un
 *  cambio masivo): se revisan enseguida, así nada queda debajo del piso (Fer, 10/12). La llama la tanda de cada 5 minutos. */
export async function guardiaPiso(org: string, minutos = 15): Promise<number> {
  const lista = await listaClasica(org).catch(() => null);
  if (!lista) return 0;
  const filas = await consulta<{ producto_id: number }>(`
    select distinct r.producto_id::int from seguimiento_regla r join variacion v on v.producto_id = r.producto_id
      join precio pr on pr.variacion_id = v.id and pr.lista_id = $2
     where r.organizacion_id = $1 and r.modo <> 'apagada' and r.bajo_piso_ts is null
       and pr.creado_ts > now() - make_interval(mins => $3) and coalesce(pr.origen, '') <> 'seguimiento'`, [org, lista, minutos]);
  for (const x of filas) await revisarRegla(org, x.producto_id).catch((e) => console.error("[guardia piso]", x.producto_id, e));
  return filas.length;
}

/** Los productos con la regla prendida que hoy tienen la Clásica debajo del piso (sin contar los que una persona mandó
 *  debajo del piso a propósito): lo que la regla va a subir. */
export async function debajoDelPiso(org: string): Promise<{ productoId: number; sku: string; actual: number; piso: number; texto: string }[]> {
  const lista = await listaClasica(org);
  const filas = await consulta<{ producto_id: number; id: number; sku: string }>(`
    select r.producto_id::int, v.id::int, v.sku from seguimiento_regla r join variacion v on v.producto_id = r.producto_id and v.estado <> 'archivada'
     where r.organizacion_id = $1 and r.modo <> 'apagada' and r.bajo_piso_ts is null order by v.sku`, [org]);
  const salida: { productoId: number; sku: string; actual: number; piso: number; texto: string }[] = [];
  const porProducto = new Map<number, typeof filas>();
  for (const f of filas) porProducto.set(f.producto_id, [...(porProducto.get(f.producto_id) ?? []), f]);
  for (const [pid, vs] of porProducto) {
    const { pisos } = await pisosDe(org, pid);
    for (const v of vs) {
      const x = pisos.get(v.id);
      const p = await precioDe(org, v.id, lista);
      if (!p || x?.piso == null || p.lista.ars >= x.piso) continue;
      salida.push({ productoId: pid, sku: v.sku, actual: p.lista.ars, piso: x.piso, texto: `${fmt(p.lista.ars)}${textoMargen(x.base, p.lista.ars)} → ${fmt(x.piso)}${textoMargen(x.base, x.piso)}` });
    }
  }
  return salida;
}

/** «Revisado» de la pantalla «Para revisar»: una persona miró los avisos de la regla de este producto. */
export async function marcarAvisosVistos(org: string, productoIds: number[], usuario: string | null): Promise<number> {
  const r = await consulta("update seguimiento_regla set avisos_vistos_ts = now(), avisos_visto_por = $3 where organizacion_id = $1 and producto_id = any($2::bigint[]) returning producto_id",
    [org, productoIds, usuario]);
  return r.length;
}

/** «Aplicar»: lo propuesto pasa a la lista de precios (desde ahí, el esquema lo lleva a Mercado Libre). */
export async function aplicarPropuesta(org: string, productoId: number, usuario: string | null): Promise<number> {
  const props = await consulta<{ id: number; variacion_id: number; lista_id: number; nuevo_ars: number; referencia: string | null }>(`
    select id::int, variacion_id::int, lista_id::int, nuevo_ars::float8, referencia from seguimiento_ajuste
     where organizacion_id = $1 and producto_id = $2 and estado = 'propuesto'`, [org, productoId]);
  if (!props.length) throw new ErrorErp("No hay nada propuesto para aplicar.");
  await enTransaccion(async (c) => {
    for (const x of props) {
      const p = await precioDe(org, x.variacion_id, x.lista_id, undefined, c);
      const usd = p && p.monedaOrigen === "USD" && p.lista.ars > 0 ? p.lista.usd * x.nuevo_ars / p.lista.ars : null;
      await guardarPrecio(org, { listaId: x.lista_id, variacionId: x.variacion_id, importe: usd ?? x.nuevo_ars, moneda: usd != null ? "USD" : "ARS", usuarioId: usuario,
        origen: "seguimiento", motivo: `Propuesta aplicada: referencia ${x.referencia ?? "—"}` }, c);
      await c.query("update seguimiento_ajuste set estado = 'aplicado', resuelto_ts = now(), usuario_id = $2 where id = $1", [x.id, usuario]);
    }
  });
  return props.length;
}

export async function descartarPropuesta(org: string, productoId: number, usuario: string | null): Promise<void> {
  await consulta("update seguimiento_ajuste set estado = 'descartado', resuelto_ts = now(), usuario_id = $3 where organizacion_id = $1 and producto_id = $2 and estado = 'propuesto'",
    [org, productoId, usuario]);
}

export type Ajuste = { id: number; ts: Date; sku: string; antes: number; nuevo: number; referencia: string | null; modo: string; estado: string };

/** Lo que hizo o propuso la regla, lo último primero. */
export function ajustesDe(org: string, productoId: number, limite = 50): Promise<Ajuste[]> {
  return consulta<Ajuste>(`
    select a.id::int, a.ts, v.sku, a.antes_ars::float8 antes, a.nuevo_ars::float8 nuevo, a.referencia, a.modo, a.estado
      from seguimiento_ajuste a join variacion v on v.id = a.variacion_id
     where a.organizacion_id = $1 and a.producto_id = $2 order by a.ts desc, a.id desc limit $3`, [org, productoId, limite]);
}

/** Después de leer las seguidas: revisa la regla de cada producto que se leyó y tiene la regla prendida. */
export async function revisarReglasDe(org: string, productos: number[]): Promise<void> {
  if (!productos.length) return;
  const conRegla = await consulta<{ producto_id: number }>(
    "select producto_id::int from seguimiento_regla where organizacion_id = $1 and modo <> 'apagada' and producto_id = any($2::bigint[])", [org, productos]);
  for (const x of conRegla) await revisarRegla(org, x.producto_id).catch((e) => console.error("[seguimiento regla]", x.producto_id, e));
}

/** La vuelta diaria (Fer, 1/12): revisa todas las reglas prendidas, así el piso sigue al dólar del día aunque ese día no
 *  se lea ninguna de sus seguidas, y nada queda debajo del piso (Fer, 10/12). Corta a la hora `hastaMs` (lo que falte, mañana). */
export async function revisarReglasPorMargen(org: string, hastaMs: number): Promise<{ revisadas: number; pendientes: number }> {
  const filas = await consulta<{ producto_id: number }>(`
    select producto_id::int from seguimiento_regla where organizacion_id = $1 and modo <> 'apagada'
     order by revisada_ts nulls first`, [org]);
  let n = 0;
  for (const x of filas) {
    if (Date.now() > hastaMs) break;
    await revisarRegla(org, x.producto_id).catch((e) => console.error("[seguimiento regla diaria]", x.producto_id, e));
    n++;
  }
  return { revisadas: n, pendientes: filas.length - n };
}

/** Todo lo que muestra la caja «Regla de precio»: la regla, la Clásica de hoy, la referencia y qué haría. */
export async function vistaRegla(org: string, productoId: number) {
  const regla = await reglaDe(org, productoId);
  const lista = await listaClasica(org).catch(() => null);
  const variaciones = await consulta<{ id: number; sku: string }>(
    "select id::int, sku from variacion where organizacion_id = $1 and producto_id = $2 and estado <> 'archivada' order by id", [org, productoId]);
  // Los datos del piso por margen de cada variación: van también a la vista previa (calcula el piso con el margen que se escribe).
  const bases = await basesPiso(org, variaciones.map((v) => v.id)).catch(() => new Map<number, BasePiso | null>());
  const clasicas = lista ? await Promise.all(variaciones.map(async (v) => ({ sku: v.sku, ars: (await precioDe(org, v.id, lista))?.lista.ars ?? null, base: bases.get(v.id) ?? null }))) : [];
  const ref = await referenciaDe(org, productoId, regla.modo === "apagada" && regla.contra === "una" && !regla.seguimientoId ? REGLA_VACIA : regla);
  const objetivo = ref ? objetivoDe(ref.precio, regla.como, regla.diferencia) : null;
  const [ajustes, propuestas] = await Promise.all([
    ajustesDe(org, productoId, 30),
    consulta<{ n: number }>("select count(*)::int n from seguimiento_ajuste where organizacion_id = $1 and producto_id = $2 and estado = 'propuesto'", [org, productoId]),
  ]);
  return { regla, lista, clasicas, referencia: ref, objetivo, ajustes, propuestas: propuestas[0]?.n ?? 0 };
}

export type TechoPorDefecto = { productoId: number; sku: string; techo: number; antes: number | null; vendedor: string | null; precio: number | null; leidoTs: Date | null };

/** Reglas por defecto para todos los productos (Fer, 4/12): «X % abajo», 1 %, y el techo (sin competencia, % sobre el costo)
 *  subido al margen que hoy deja la publicación seguida más cara que está activa (nunca lo baja: queda el mayor entre el que
 *  tenía —o el general— y ése). Las seguidas que pasan el doble de la del medio del producto no cuentan (packs). Los productos sin regla la reciben apagada, con piso del 15 % sobre el costo; las que
 *  existen conservan su modo, contra quién y su piso. Los archivados sin regla no se tocan. Con aplicar = false sólo cuenta. */
export async function reglasPorDefecto(org: string, aplicar: boolean) {
  const prods = await consulta<{ id: number; sku: string; variacion_id: number | null; techo: number | null; existe: boolean }>(`
    select p.id::int, coalesce(p.sku_base, '') sku, r.techo_margen_pct::float8 techo, r.producto_id is not null existe,
           (select va.id::int from variacion va where va.producto_id = p.id order by va.es_default desc, va.id limit 1) variacion_id
      from producto p left join seguimiento_regla r on r.organizacion_id = p.organizacion_id and r.producto_id = p.id
     where p.organizacion_id = $1 and (p.estado <> 'archivado' or r.producto_id is not null)`, [org]);
  const bases = await basesPiso(org, prods.map((p) => p.variacion_id).filter((v): v is number => v != null));
  // Las seguidas activas, en pesos, sin excluir ni internacionales y revisadas (con su último precio leído). La más cara
  // sin contar las que pasan el doble de la del medio del producto (Fer, 4/12: suelen ser packs o productos distintos).
  const activas = await consulta<{ producto_id: number; precio: number; vendedor: string | null; leido_ts: Date | null }>(`
    select sp.producto_id::int, sp.precio::float8, sp.vendedor, sp.leido_ts
      from seguimiento_pub sp
     where sp.organizacion_id = $1 and sp.estado = 'activa' and sp.precio > 0 and coalesce(sp.moneda, 'ARS') = 'ARS'
       and not sp.excluido and not coalesce(sp.internacional, false) and sp.confirmada`, [org]);
  const porProducto = new Map<number, typeof activas>();
  for (const x of activas) porProducto.set(x.producto_id, [...(porProducto.get(x.producto_id) ?? []), x]);
  const caras = new Map<number, (typeof activas)[number]>();
  for (const [pid, xs] of porProducto) {
    const orden = [...xs].sort((a, b) => a.precio - b.precio);
    const medio = orden.length % 2 ? orden[(orden.length - 1) / 2].precio : (orden[orden.length / 2 - 1].precio + orden[orden.length / 2].precio) / 2;
    const validas = orden.filter((x) => x.precio <= medio * 2);
    if (validas.length) caras.set(pid, validas[validas.length - 1]);
  }
  const salida: TechoPorDefecto[] = [];
  for (const p of prods) {
    const b = p.variacion_id != null ? bases.get(p.variacion_id) : null;
    const c = caras.get(p.id);
    const margen = b && c ? Math.floor(margenSobreCosto(b, c.precio) * 10) / 10 : null;
    const techo = Math.min(99999.99, Math.max(p.techo ?? TECHO_MARGEN_GENERAL, margen ?? 0));
    salida.push({ productoId: p.id, sku: p.sku, techo, antes: p.techo, vendedor: c?.vendedor ?? null, precio: c?.precio ?? null, leidoTs: c?.leido_ts ?? null });
  }
  if (aplicar) {
    for (let i = 0; i < salida.length; i += 500) {
      const lote = salida.slice(i, i + 500);
      await consulta(`
        insert into seguimiento_regla (organizacion_id, producto_id, modo, contra, como, diferencia, piso_margen_pct, techo_margen_pct)
        select $1, x.p, 'apagada', 'mas_barato', 'pct', 1, 15, x.t from unnest($2::bigint[], $3::numeric[]) x(p, t)
        on conflict (organizacion_id, producto_id) do update set como = 'pct', diferencia = 1, techo_margen_pct = excluded.techo_margen_pct, actualizado_ts = now()`,
        [org, lote.map((x) => x.productoId), lote.map((x) => x.techo)]);
    }
  }
  const subidos = salida.filter((x) => x.techo > (x.antes ?? TECHO_MARGEN_GENERAL));
  return {
    productos: salida.length, nuevas: prods.filter((p) => !p.existe).length, existentes: prods.filter((p) => p.existe).length,
    techoSubido: subidos.length, techoSubidoConLecturaVieja: subidos.filter((x) => !x.leidoTs || Date.now() - new Date(x.leidoTs).getTime() > DIAS_VIGENCIA * 86_400_000).length,
    techosMasAltos: [...subidos].sort((a, b) => b.techo - a.techo).slice(0, 25),
    distribucion: [100, 150, 200, 300, 500, 1000].map((t) => ({ hasta: t, productos: salida.filter((x) => x.techo <= t).length })),
    aplicado: aplicar,
  };
}
