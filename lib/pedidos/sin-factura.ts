// «Sin factura» en un pedido (orden #1235): con la marca, en vez de la factura de
// ARCA sale el comprobante interno «Pedido FC». No se puede en Mercado Libre
// (exige la factura real), ni cambiar con un comprobante vigente del otro tipo.

import { una, ErrorErp } from "@/lib/erp/base";

export const MOTIVO_ML = "Es una venta de Mercado Libre: lleva siempre factura.";

/** ¿Se puede prender o apagar? null = sí; si no, el motivo. */
export async function motivoNoCambiaSinFactura(org: string, pedidoId: number, poner: boolean): Promise<string | null> {
  const p = await una<{ canal_tipo: string; estado: string; fiscal: boolean; interna: boolean }>(`
    select c.tipo canal_tipo, p.estado,
           exists (select 1 from comprobante cb where cb.pedido_id = p.id and not cb.interno and cb.tipo_cbte in (1, 6, 11) and cb.estado in ('autorizado', 'pendiente', 'error')
                     and not exists (select 1 from comprobante nc where nc.comprobante_asociado_id = cb.id and nc.estado = 'autorizado')) fiscal,
           exists (select 1 from comprobante cb where cb.pedido_id = p.id and cb.interno and cb.tipo_cbte = 11
                     and not exists (select 1 from comprobante nc where nc.comprobante_asociado_id = cb.id and nc.estado = 'autorizado')) interna
      from pedido p join canal c on c.id = p.canal_id where p.id = $1 and p.organizacion_id = $2`, [pedidoId, org]);
  if (!p) return "El pedido no existe.";
  if (p.canal_tipo === "mercadolibre") return MOTIVO_ML;
  if (poner && p.fiscal) return "Ya tiene factura: primero anulala con una nota de crédito.";
  if (!poner && p.interna) return "Ya salió el comprobante sin factura: primero anulalo con su nota de crédito.";
  return null;
}

export async function ponerSinFactura(org: string, pedidoId: number, poner: boolean): Promise<void> {
  const motivo = await motivoNoCambiaSinFactura(org, pedidoId, poner);
  if (motivo) throw new ErrorErp(motivo);
  await una("update pedido set sin_factura = $3, factura_retenida = null, factura_retenida_ts = null where id = $1 and organizacion_id = $2 returning id", [pedidoId, org, poner]);
}
