// Cómo se llama un comprobante. Los fiscales: «Factura B 00003-00000042». Los
// internos (sin factura, orden #1235): «Pedido FC 151184» / «Pedido NC 151184»,
// y si hay más de uno para el mismo pedido, «-2», «-3»…

const LETRA: Record<number, string> = { 1: "A", 6: "B", 11: "C", 3: "A", 8: "B", 13: "C" };
export const esNotaCredito = (tipo: number) => [3, 8, 13].includes(Number(tipo));

export type ComprobanteNombrado = { tipo_cbte: number; punto_venta: number; numero: number | string | null; interno?: boolean | null; pedido_id?: number | string | null };

export function nombreInterno(c: Pick<ComprobanteNombrado, "tipo_cbte" | "numero" | "pedido_id">): string {
  const n = Number(c.numero ?? 1);
  return `Pedido ${esNotaCredito(c.tipo_cbte) ? "NC" : "FC"} ${c.pedido_id ?? ""}${n > 1 ? `-${n}` : ""}`.trim();
}

export function nombreComprobante(c: ComprobanteNombrado): string {
  if (c.interno) return nombreInterno(c);
  return `${esNotaCredito(c.tipo_cbte) ? "Nota de crédito" : "Factura"} ${LETRA[Number(c.tipo_cbte)] ?? ""} ${String(c.punto_venta).padStart(5, "0")}-${String(c.numero ?? "").padStart(8, "0")}`;
}

/** SQL (alias `cb`): el nombre corto de un interno, con la misma regla. */
export const sqlNombreInterno = (cb = "cb") =>
  `('Pedido ' || (case when ${cb}.tipo_cbte in (3, 8, 13) then 'NC ' else 'FC ' end) || coalesce(${cb}.pedido_id::text, '') || (case when ${cb}.numero > 1 then '-' || ${cb}.numero else '' end))`;
