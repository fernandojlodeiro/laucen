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
export type Candidata = { id: number; nombre: string; precio: number | null; estado: string | null; moneda: string | null; excluido: boolean; internacional: boolean | null; confirmada?: boolean };
export type Parametros = { contra: "mas_barato" | "una"; seguimientoId: number | null; como: ComoRegla; diferencia: number; piso: number | null; subir: boolean; techo: number | null;
  /** Piso por margen (Fer, 1/12): el % mínimo de ganancia sobre el costo. Con esto, el piso de cada variación se calcula con su costo
   *  en dólares al dólar del día (y lo que cobra Mercado Libre) y `piso` no se usa. */
  pisoMargen?: number | null };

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
  const validas = c.filter((x) => x.estado === "activa" && x.precio != null && (x.moneda ?? "ARS") === "ARS" && !x.excluido && !x.internacional && x.confirmada !== false)
    .sort((a, b) => a.precio! - b.precio!);
  return (p.contra === "una" ? validas.find((x) => x.id === p.seguimientoId) : undefined) ?? validas[0] ?? null;
}

export type Simulacion = {
  referencia: Candidata | null; objetivo: number | null;
  filas: { sku: string; actual: number | null; nuevo: number | null; motivo: string }[];
};

/** Qué haría la regla con cada Clásica, con estos parámetros (sin el piso, no cambia nada). Pura. */
export function simular(clasicas: { sku: string; ars: number | null; base?: BasePiso | null }[], candidatas: Candidata[], p: Parametros): Simulacion {
  const ref = referenciaEntre(candidatas, p);
  if (!ref) return { referencia: null, objetivo: null, filas: clasicas.map((c) => ({ sku: c.sku, actual: c.ars, nuevo: null, motivo: "sin referencia" })) };
  const objetivo = objetivoDe(ref.precio!, p.como, p.como === "igual" ? 0 : p.diferencia);
  return {
    referencia: ref, objetivo,
    filas: clasicas.map((c) => {
      if (c.ars == null) return { sku: c.sku, actual: null, nuevo: null, motivo: "sin precio en la lista" };
      const piso = pisoDe(p, c.base);
      if (!piso) return { sku: c.sku, actual: c.ars, nuevo: null, motivo: p.pisoMargen ? "sin costo en dólares: no se puede calcular el piso" : "falta el piso" };
      const d = decidir(c.ars, objetivo, piso, p.subir ? techoDe(p.techo, piso) : null);
      return { sku: c.sku, actual: c.ars, nuevo: d.nuevo, motivo: d.motivo };
    }),
  };
}

/** El piso de una variación: por margen (con su costo al dólar del día) o el fijo en pesos. null si no se puede. Pura. */
export function pisoDe(p: Pick<Parametros, "piso" | "pisoMargen">, base: BasePiso | null | undefined): number | null {
  if (p.pisoMargen != null) return base ? pisoPorMargen(base, p.pisoMargen) : null;
  return p.piso && p.piso > 0 ? p.piso : null;
}

/** El techo nunca queda por debajo del piso (con el piso que sigue al dólar, podría pasarlo). Pura. */
export const techoDe = (techo: number | null, piso: number) => (techo == null ? null : Math.max(techo, piso));
