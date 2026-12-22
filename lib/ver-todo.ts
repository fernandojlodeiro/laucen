// «Ver todo» (orden #1235): quién ve las ventas sin factura. Es un permiso de la
// PERSONA (no del rol); el superadministrador lo tiene siempre.
//
// Sin él, las marcas «Sin factura» / «No facturarle», los comprobantes internos
// («Pedido FC / NC»), sus renglones de cuenta corriente y sus ventas no existen
// en ninguna pantalla. El pedido en sí se sigue viendo (hay que prepararlo).
//
// Todo filtro sale de acá: ninguna pantalla escribe la condición a mano.
// Fuera de un pedido de una persona (tareas periódicas, llamadas por API,
// pruebas) no hay a quién esconderle nada: se ve todo.

import { AsyncLocalStorage } from "node:async_hooks";
import { unstable_rethrow } from "next/navigation";
import { sesionActual, type Sesion } from "@/lib/tenancy";

export const puedeVerTodo = (s: Pick<Sesion, "superadmin" | "membresia">): boolean => s.superadmin || !!s.membresia.verTodo;

// Lo que corre mientras se va mandando una respuesta (el asistente) lleva la respuesta ya averiguada.
const dicho = new AsyncLocalStorage<boolean>();
export const conVerTodo = <T>(ve: boolean, fn: () => Promise<T>): Promise<T> => dicho.run(ve, fn);

/** ¿Quien está mirando tiene «Ver todo»? */
export async function verTodo(): Promise<boolean> {
  const ya = dicho.getStore();
  if (ya !== undefined) return ya;
  try {
    const s = await sesionActual();
    return !s || puedeVerTodo(s);
  } catch (e) {
    unstable_rethrow(e);
    return true; // sin un pedido web no hay sesión que leer
  }
}

/** SQL: el pedido de `id` no es una venta sin factura (`id` puede ser null). */
export const sqlSinFactura = (id: string) => `not exists (select 1 from pedido sf where sf.id = ${id} and sf.sin_factura)`;

/** Para ventas y estadísticas: la condición a sumar al `where` según quién mira. */
export const sqlVentaVisible = (ve: boolean, idPedido: string) => (ve ? "true" : sqlSinFactura(idPedido));

/** Lo mismo para una tabla con comprobantes (alias `cb`). */
export const sqlComprobanteVisible = (ve: boolean, cb = "cb") => (ve ? "true" : `not ${cb}.interno`);

/** La cuenta corriente como la ve quien mira (para usar como tabla: `from ${sqlCcVisible(ve)} m`). Sin «Ver todo»
 *  no están los renglones de comprobantes internos, y de cada cobro o crédito se descuenta lo que canceló de
 *  ellos (si se fue entero, tampoco está): así el saldo es el de las facturas y nada más. */
export function sqlCcVisible(ve: boolean): string {
  if (ve) return "cc_movimiento";
  const parte = (col: string) => `round(cm.${col} * v.f, 2) ${col}`;
  return `(select cm.id, cm.organizacion_id, cm.tercero_tipo, cm.tercero_id, cm.fecha, cm.vencimiento, cm.tipo, cm.moneda,
                  ${parte("importe")}, ${parte("importe_ars")}, ${parte("importe_usd")}, cm.pendiente, cm.descripcion, cm.referencia_tipo,
                  cm.referencia_id, cm.creado_ts, cm.emisor_id, cm.interno
             from cc_movimiento cm cross join lateral (
               select case when cm.importe < 0 then 1 - coalesce((select sum(coalesce(i.importe_credito, i.importe))
                        from cc_imputacion i join cc_movimiento d on d.id = i.debito_id where i.credito_id = cm.id and d.interno), 0) / abs(cm.importe)
                      else 1 end f) v
            where not cm.interno and v.f > 0.00001)`;
}

/** El freno de la cuenta corriente de un pedido. La regla cuenta todo; sin «Ver todo» se dice sin montos. */
export const sqlFrenoCc = (ve: boolean, idPedido: string) =>
  ve ? `cc_motivo_freno(${idPedido})`
    : `(select case when f.m like 'el saldo%' then 'la cuenta pasa el límite de crédito' else f.m end from (select cc_motivo_freno(${idPedido}) m) f)`;
