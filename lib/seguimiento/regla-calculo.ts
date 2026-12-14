// Las cuentas de la regla de precio del seguimiento, sin base (las usan el
// servidor y la vista previa del navegador mientras se edita la regla).

export type ModoRegla = "apagada" | "propuesta" | "automatico";
export type ComoRegla = "igual" | "pesos" | "pct";

export const MODOS_REGLA: Record<ModoRegla, string> = {
  apagada: "Apagada",
  propuesta: "Proponer el cambio y esperar mi clic",
  automatico: "Automático: cambiar la lista sola",
};
export const COMO_REGLA: Record<ComoRegla, string> = { igual: "Igualar su precio", pesos: "Quedar X pesos abajo", pct: "Quedar X % abajo" };

/** El precio al que hay que quedar, según el de la referencia. En pesos enteros, hacia abajo. Pura. */
export function objetivoDe(referencia: number, como: ComoRegla, diferencia: number): number {
  const v = como === "igual" ? referencia : como === "pesos" ? referencia - diferencia : referencia * (1 - diferencia / 100);
  return Math.floor(v);
}

/** Qué hacer con una Clásica: bajar hasta el objetivo, nunca por debajo del piso; con techo (también subir),
 *  subir hasta el objetivo, nunca por encima del techo. Pura. */
export function decidir(actual: number, objetivo: number, piso: number, techo: number | null = null): { nuevo: number | null; motivo: string } {
  if (actual > objetivo) {
    if (actual <= piso) return { nuevo: null, motivo: "ya está en el piso" };
    if (objetivo < piso) return { nuevo: piso, motivo: "queda en el piso" };
    return { nuevo: objetivo, motivo: "" };
  }
  if (actual === objetivo) return { nuevo: null, motivo: "ya está en el objetivo" };
  if (techo == null) return { nuevo: null, motivo: "ya está más barato (no sube)" };
  if (actual >= techo) return { nuevo: null, motivo: "ya está en el techo" };
  if (objetivo > techo) return { nuevo: techo, motivo: "queda en el techo" };
  return { nuevo: objetivo, motivo: "" };
}

/** Una publicación seguida, para elegir la referencia. */
export type Candidata = { id: number; nombre: string; precio: number | null; estado: string | null; moneda: string | null; excluido: boolean; internacional: boolean | null; confirmada?: boolean;
  /** La última lectura buena: sólo cuenta si es de los últimos DIAS_VIGENCIA días (sin el dato, no se mira). */
  leidoTs?: Date | string | null };

/** Una seguida cuenta para la regla sólo si se leyó bien en los últimos 8 días (Fer, 2/12: un precio viejo o que ML no
 *  devolvió no puede mover el precio). Las que usa la regla se leen cada 3 días (productos con mucho stock) o cada 7 (los
 *  demás; Fer, 14/12: leer todo todos los días pasaba los US$ 100 por mes): 8 = la lectura más espaciada y un día de margen. */
export const DIAS_VIGENCIA = 8;
export const vigente = (leidoTs: Date | string | null | undefined, ahora = Date.now()) =>
  leidoTs != null && ahora - new Date(leidoTs).getTime() < DIAS_VIGENCIA * 86_400_000;
/** La misma condición en SQL (alias de seguimiento_pub). */
export const sqlVigente = (a: string) => `${a}.leido_ts > now() - interval '${DIAS_VIGENCIA} days'`;

/** ¿Cuenta para la regla? Activa, con precio en pesos, revisada, sin excluir ni internacional y leída hace poco. Pura. */
export const cuentaParaRegla = (x: Candidata) => x.estado === "activa" && x.precio != null && (x.moneda ?? "ARS") === "ARS" && !x.excluido && !x.internacional
  && x.confirmada !== false && (x.leidoTs === undefined || vigente(x.leidoTs));
/** Activa y revisada pero sin lectura reciente: no cuenta, y mientras sea así la regla no toca el precio. Pura. */
export const sinLecturaReciente = (x: Candidata) => x.estado === "activa" && !x.excluido && !x.internacional && x.confirmada !== false
  && x.leidoTs !== undefined && !vigente(x.leidoTs);
export type Parametros = { contra: "mas_barato" | "una"; seguimientoId: number | null; como: ComoRegla; diferencia: number; piso: number | null; subir: boolean; techo: number | null;
  /** Piso por margen (Fer, 1/12): el % mínimo de ganancia sobre el costo. Con esto, el piso de cada variación se calcula con su costo
   *  en dólares al dólar del día (y lo que cobra Mercado Libre) y `piso` no se usa. */
  pisoMargen?: number | null;
  /** Techo por margen (Fer, 1/12): sin ninguna competencia activa, la Clásica va al precio que deja este % sobre el costo
   *  (100 = el doble del costo). Con competencia no hay techo: lo pone el competidor que sigue. */
  techoMargen?: number | null };

// ── Piso por margen sobre el costo (Fer, 1/12) ─────────────────────────────
// El piso es el precio de la Clásica más bajo que, después de lo que cobra Mercado Libre (comisión de la Clásica, cargo
// fijo y, desde el precio en que el envío es gratis, el envío), deja el costo en pesos al dólar del día más el margen.

/** Lo que hace falta para calcular el piso de una variación: el costo en pesos de hoy y lo que cobra Mercado Libre. */
export type BasePiso = {
  costoUsd: number; tc: number; comisionPct: number;
  /** Tramos [desde precio, monto]: cargo fijo y envío gratis (el que rige es el último cuyo «desde» no pasa el precio). */
  cargoFijo: [number, number][]; envio: [number, number][];
};

const tramo = (xs: [number, number][], precio: number) => xs.reduce((v, [desde, monto]) => (precio >= desde ? monto : v), 0);

/** Lo que cobra Mercado Libre por una venta en la Clásica a este precio. Pura. */
export function costosMlPiso(b: BasePiso, precio: number): number {
  return precio * (b.comisionPct / 100) + tramo(b.cargoFijo, precio) + tramo(b.envio, precio);
}

/** Lo que queda de una venta a este precio después de Mercado Libre. Pura. */
export const netoDe = (b: BasePiso, precio: number) => precio - costosMlPiso(b, precio);

/** La ganancia sobre el costo de vender la Clásica a este precio (Fer, 2/12), en %: lo que queda después de Mercado
 *  Libre, contra el costo en dólares al dólar del día. La misma cuenta que el piso y el techo. Pura. */
export const margenSobreCosto = (b: BasePiso, precio: number) => (netoDe(b, precio) / (b.costoUsd * b.tc) - 1) * 100;

/** La ganancia sobre la venta de vender la Clásica a este precio, en %: lo que queda después de Mercado Libre menos el
 *  costo, sobre el precio. Pura. */
export const margenSobreVenta = (b: BasePiso, precio: number) => (precio > 0 ? ((netoDe(b, precio) - b.costoUsd * b.tc) / precio) * 100 : 0);

const pct1 = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** « (23,4 % s/costo · 14,1 % s/venta)» para poner al lado de un precio; vacío si no hay costo. Un % siempre dice sobre
 *  qué es, y van los dos (Fer, 2/11). Pura. */
export function textoMargen(b: BasePiso | null | undefined, precio: number | null | undefined): string {
  if (!b || precio == null || !(b.costoUsd > 0)) return "";
  return ` (${pct1(margenSobreCosto(b, precio))} % s/costo · ${pct1(margenSobreVenta(b, precio))} % s/venta)`;
}

/** El piso: el precio entero más bajo que deja el costo de hoy × (1 + margen). Como el cargo fijo y el envío van por
 *  tramos, lo neto no siempre sube con el precio: se busca el más bajo desde el que, de ahí para arriba, siempre alcanza. Pura. */
export function pisoPorMargen(b: BasePiso, margenPct: number): number {
  const meta = b.costoUsd * b.tc * (1 + margenPct / 100);
  const alcanza = (p: number) => netoDe(b, p) >= meta;
  // Tramos de precio donde lo neto sólo sube con el precio; los saltos (para abajo o para arriba) están en sus bordes.
  const bordes = [...new Set([1, ...[...b.cargoFijo, ...b.envio].map(([d]) => Math.ceil(d)).filter((d) => d > 1)])].sort((x, y) => x - y);
  // El último tramo no tiene fin: se busca un precio que alcance.
  let fin = Math.max(bordes[bordes.length - 1] * 2, 2);
  while (!alcanza(fin)) fin *= 2;
  let piso = fin;
  // De arriba para abajo: mientras el tramo entero alcance, el piso baja a su comienzo; en el primero que no, se busca adentro.
  for (let i = bordes.length - 1; i >= 0; i--) {
    const desde = bordes[i], hasta = i === bordes.length - 1 ? fin : bordes[i + 1] - 1;
    if (!alcanza(hasta)) break;
    if (alcanza(desde)) { piso = desde; continue; }
    let lo = desde, hi = hasta;
    while (hi - lo > 1) { const m = Math.floor((lo + hi) / 2); if (alcanza(m)) hi = m; else lo = m; }
    piso = hi;
    break;
  }
  return piso;
}

/** La referencia: la elegida o la más barata de las activas con precio en pesos, revisadas, sin excluidas ni
 *  internacionales; si la elegida no sirve, la más barata (igual que lib/seguimiento/regla.ts). Pura. */
export function referenciaEntre(c: Candidata[], p: Pick<Parametros, "contra" | "seguimientoId">): Candidata | null {
  const validas = c.filter(cuentaParaRegla).sort((a, b) => a.precio! - b.precio!);
  return (p.contra === "una" ? validas.find((x) => x.id === p.seguimientoId) : undefined) ?? validas[0] ?? null;
}

export type Simulacion = {
  referencia: Candidata | null; objetivo: number | null;
  filas: { sku: string; actual: number | null; nuevo: number | null; motivo: string; base?: BasePiso | null }[];
};

/** Lo que pide mirar una persona (pantalla «Para revisar»): la competencia está más barata que el piso, no queda
 *  competencia activa (la Clásica va al techo) o la referencia tiene un precio raro. */
export type Aviso = "piso" | "sin_competencia" | "rara";
export const AVISOS: Record<Aviso | "cambio" | "sin_lectura", string> = {
  piso: "En el piso", sin_competencia: "Sin competencia (al techo)", rara: "Referencia rara", cambio: "Cambió quién manda", sin_lectura: "Sin lecturas recientes",
};

export type Decision = { nuevo: number | null; motivo: string; piso: number | null; techo: number | null; objetivo: number | null; avisos: Aviso[] };

/** Qué hace la regla con la Clásica de una variación (la usan la regla, la vista previa y los informes). Pura.
 *  El piso manda siempre (Fer, 10/12): la Clásica nunca queda debajo del piso. Si está debajo (por una planilla, un cambio
 *  a mano o porque el costo subió), sube al piso (o al objetivo, si es más alto y la regla también sube). Venderlo debajo
 *  del piso es sólo con el botón «Vender debajo del piso» (y ahí la regla no lo toca).
 *  · Con referencia: baja o sube hacia el objetivo, nunca debajo del piso. Con techo por margen no hay tope para subir
 *    (lo pone la competencia); con el techo viejo en pesos, ése.
 *  · Sin competencia activa y con techo por margen: va al techo. */
export function decidirVariacion(actual: number, referencia: number | null, p: Parametros, base: BasePiso | null | undefined): Decision {
  const piso = pisoDe(p, base);
  if (!piso) return { nuevo: null, motivo: p.pisoMargen != null ? "sin costo en dólares: no se puede calcular el piso" : "falta el piso", piso: null, techo: null, objetivo: null, avisos: [] };
  const techo = p.techoMargen != null && base ? Math.max(pisoPorMargen(base, p.techoMargen), piso) : null;
  if (referencia == null) {
    if (actual < piso && (techo == null || techo <= piso)) return { nuevo: piso, motivo: "estaba debajo del piso: sube al piso", piso, techo, objetivo: piso, avisos: ["sin_competencia"] };
    if (techo == null) return { nuevo: null, motivo: "sin competencia activa", piso, techo, objetivo: null, avisos: ["sin_competencia"] };
    // El techo sólo sube (Fer, 2/12: SKU03027 bajaba de $ 38.499 a $ 19.288 «al techo»). Si la Clásica ya está en el
    // techo o más arriba, no se toca.
    if (actual >= techo) return { nuevo: null, motivo: actual === techo ? "sin competencia activa: ya está en el techo" : "sin competencia activa: ya está arriba del techo (el techo nunca baja el precio)",
      piso, techo, objetivo: null, avisos: ["sin_competencia"] };
    return { nuevo: techo, motivo: "sin competencia activa: sube al techo", piso, techo, objetivo: techo, avisos: ["sin_competencia"] };
  }
  const objetivo = objetivoDe(referencia, p.como, p.como === "igual" ? 0 : p.diferencia);
  const avisos: Aviso[] = [];
  if (objetivo < piso) avisos.push("piso");
  // Rara: menos del 40 % de la Clásica de hoy (otro producto, un pack, un precio de mentira) o más del triple del techo.
  if (referencia < actual * 0.4 || (techo != null && referencia > techo * 3)) avisos.push("rara");
  const tope = !p.subir ? null : p.techoMargen != null ? Number.POSITIVE_INFINITY : techoDe(p.techo, piso);
  // Debajo del piso: sube al piso; si la regla también sube y el objetivo está más arriba, al objetivo (con su tope).
  if (actual < piso) {
    const destino = tope != null && objetivo > piso ? Math.min(objetivo, tope) : piso;
    return { nuevo: destino, motivo: destino === piso ? "estaba debajo del piso: sube al piso" : "estaba debajo del piso: sube al objetivo", piso, techo, objetivo, avisos };
  }
  const d = decidir(actual, objetivo, piso, tope);
  return { ...d, piso, techo, objetivo, avisos };
}

/** Qué haría la regla con cada Clásica, con estos parámetros. Pura. */
export function simular(clasicas: { sku: string; ars: number | null; base?: BasePiso | null }[], candidatas: Candidata[], p: Parametros): Simulacion {
  const ref = referenciaEntre(candidatas, p);
  // Sin referencia porque las activas no se leyeron hace poco: no se toca (no va al techo con datos viejos).
  const viejas = !ref && candidatas.some(sinLecturaReciente);
  const filas = clasicas.map((c) => {
    if (c.ars == null) return { sku: c.sku, actual: null, nuevo: null, motivo: "sin precio en la lista", base: c.base ?? null };
    if (viejas) return { sku: c.sku, actual: c.ars, nuevo: null, motivo: `las seguidas activas no se leyeron en los últimos ${DIAS_VIGENCIA} días: no se cambia`, base: c.base ?? null };
    const d = decidirVariacion(c.ars, ref?.precio ?? null, p, c.base);
    return { sku: c.sku, actual: c.ars, nuevo: d.nuevo, motivo: d.motivo, base: c.base ?? null };
  });
  return { referencia: ref, objetivo: ref ? objetivoDe(ref.precio!, p.como, p.como === "igual" ? 0 : p.diferencia) : null, filas };
}

/** El piso de una variación: por margen (con su costo al dólar del día) o el fijo en pesos. null si no se puede. Pura. */
export function pisoDe(p: Pick<Parametros, "piso" | "pisoMargen">, base: BasePiso | null | undefined): number | null {
  if (p.pisoMargen != null) return base ? pisoPorMargen(base, p.pisoMargen) : null;
  return p.piso && p.piso > 0 ? p.piso : null;
}

/** El techo nunca queda por debajo del piso (con el piso que sigue al dólar, podría pasarlo). Pura. */
export const techoDe = (techo: number | null, piso: number) => (techo == null ? null : Math.max(techo, piso));
