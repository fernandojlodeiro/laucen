// Facturar un pedido (sesión 4): arma el comprobante desde el pedido (tipo
// A/B/C según emisor y receptor, IVA discriminado desde precios con IVA),
// pide el CAE a ARCA y lo guarda. También notas de crédito y la facturación
// automática (al llegar el pedido al estado elegido en Configuración).
//
// Números: el próximo es "último autorizado en ARCA + 1", pedido con un
// candado por punto de venta y tipo (dos facturas a la vez no chocan). Si una
// respuesta se pierde, el reintento consulta ARCA antes de pedir otro número
// (no se duplica la factura).

import { envioPagadoPorElComprador } from "@/lib/mercadolibre/envio-comprador";
import type { PoolClient } from "pg";
import { consulta, una, enTransaccion, ErrorErp } from "@/lib/erp/base";
import { pool } from "@/db";
import type { Ambiente } from "@/lib/arca/credenciales";
import { ultimoAutorizado, solicitarCae, consultarComprobante } from "@/lib/arca/wsfe";
import { nombreInterno } from "@/lib/arca/nombre";
import { exigirCarritoLibre, sqlCarritoEnEspera, sqlACobrar, MENSAJE_A_COBRAR_FACTURA } from "@/lib/pedidos";

export type Emisor = {
  id: number; nombre: string | null; es_principal: boolean;
  cuit: string; razon_social: string; condicion_iva: "responsable_inscripto" | "monotributo" | "exento"; domicilio: string | null;
  iibb: string | null; inicio_actividades: string | null; punto_venta: number; ambiente: Ambiente;
  facturar_automatico: boolean; facturar_al: string;
  /** El logo de esta razón social para los PDF (null = el de la empresa). */
  logo: string | null;
};

export const TIPOS_CBTE: Record<number, { nombre: string; letra: string; nc: boolean }> = {
  1: { nombre: "Factura A", letra: "A", nc: false }, 6: { nombre: "Factura B", letra: "B", nc: false }, 11: { nombre: "Factura C", letra: "C", nc: false },
  3: { nombre: "Nota de crédito A", letra: "A", nc: true }, 8: { nombre: "Nota de crédito B", letra: "B", nc: true }, 13: { nombre: "Nota de crédito C", letra: "C", nc: true },
};
export const DOC_TIPOS: Record<number, string> = { 80: "CUIT", 86: "CUIL", 96: "DNI", 99: "Consumidor final" };
// Condición frente al IVA del receptor (RG 5616).
export const CONDICION_RECEPTOR: Record<string, number> = { responsable_inscripto: 1, exento: 4, consumidor_final: 5, monotributo: 6, no_responsable: 15 };
export const CONDICION_RECEPTOR_TEXTO: Record<number, string> = { 1: "IVA Responsable Inscripto", 4: "IVA Sujeto Exento", 5: "Consumidor Final", 6: "Responsable Monotributo", 15: "IVA No Alcanzado" };
const ALICUOTA_ID: Record<string, number> = { "0": 3, "2.5": 9, "5": 8, "10.5": 4, "21": 5, "27": 6 };

const COLUMNAS_EMISOR = `id::int, nombre, es_principal, cuit, razon_social, condicion_iva, domicilio, iibb, to_char(inicio_actividades, 'YYYY-MM-DD') inicio_actividades,
                             punto_venta, ambiente, facturar_automatico, facturar_al, logo`;

/** Una razón social de la organización: la que se pide por id o, sin id, la principal. */
export async function emisorDe(org: string, id?: number | null): Promise<Emisor | null> {
  if (id) return una<Emisor>(`select ${COLUMNAS_EMISOR} from emisor where organizacion_id = $1 and id = $2`, [org, id]);
  return una<Emisor>(`select ${COLUMNAS_EMISOR} from emisor where organizacion_id = $1 and es_principal`, [org]);
}

/** La razón social que puede consultar el padrón de ARCA (cualquiera que esté
 *  conectada; la principal primero). */
export async function emisorConPadron(org: string): Promise<Emisor | null> {
  return una<Emisor>(`select ${COLUMNAS_EMISOR} from emisor
                       where organizacion_id = $1 and exists (select 1 from arca_credencial a where a.emisor_id = emisor.id and a.ambiente = emisor.ambiente and a.certificado is not null)
                       order by es_principal desc, id limit 1`, [org]);
}

/** Las razones sociales con certificado de ARCA cargado, la principal primero (para probar el padrón con cada una). */
export async function emisoresConPadron(org: string): Promise<Emisor[]> {
  return consulta<Emisor>(`select ${COLUMNAS_EMISOR} from emisor
                       where organizacion_id = $1 and exists (select 1 from arca_credencial a where a.emisor_id = emisor.id and a.ambiente = emisor.ambiente and a.certificado is not null)
                       order by es_principal desc, id`, [org]);
}

/** Todas las razones sociales de la organización, la principal primero. */
export async function emisoresDe(org: string): Promise<Emisor[]> {
  return consulta<Emisor>(`select ${COLUMNAS_EMISOR} from emisor where organizacion_id = $1 order by es_principal desc, id`, [org]);
}

/** Con qué razón social se factura lo que vende un canal: la de su cuenta de
 *  Mercado Libre si tiene una asignada y, si no (tienda web, local,
 *  mayorista…), la principal. */
export async function emisorDeCanal(org: string, canalId: number | null, c?: PoolClient): Promise<Emisor | null> {
  const q = c ? <T,>(s: string, v: unknown[]) => c.query(s, v).then((r) => r.rows as T[]) : <T,>(s: string, v: unknown[]) => consulta(s, v) as Promise<T[]>;
  const id = canalId ? (await q<{ emisor_id: string | null }>("select emisor_id from canal where id = $1 and organizacion_id = $2", [canalId, org]))[0]?.emisor_id : null;
  return (await q<Emisor>(`select ${COLUMNAS_EMISOR} from emisor where organizacion_id = $1 and ${id ? "id = $2" : "es_principal"}`, id ? [org, Number(id)] : [org]))[0] ?? null;
}

/** SQL: la razón social con la que se factura un pedido (alias de pedido `p`). */
export const sqlEmisorDePedido = (p: string) =>
  `coalesce((select ca.emisor_id from canal ca where ca.id = ${p}.canal_id), emisor_principal(${p}.organizacion_id))`;

type OrdenMl = Parameters<typeof envioPagadoPorElComprador>[0][number];
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Neto e IVA de cada alícuota a partir de totales con IVA. */
export function discriminar(lineas: { total: number; iva_pct: number }[], conIva: boolean) {
  const porAlicuota = new Map<number, number>();
  for (const l of lineas) porAlicuota.set(l.iva_pct, (porAlicuota.get(l.iva_pct) ?? 0) + l.total);
  const alicuotas = [...porAlicuota.entries()].map(([pct, total]) => {
    const base = conIva ? r2(total / (1 + pct / 100)) : r2(total);
    return { pct, id: ALICUOTA_ID[String(Number(pct))] ?? 5, base, importe: conIva ? r2(total - base) : 0, total: r2(total) };
  });
  const total = r2(alicuotas.reduce((s, a) => s + a.total, 0));
  const neto = r2(alicuotas.reduce((s, a) => s + a.base, 0));
  return { alicuotas, total, neto, iva: r2(total - neto) };
}

/** Lo que pagó el comprador de envío en una venta de Mercado Libre: el costo de envío a su cargo que informa ML
 *  (shipping_option.cost, guardado en `envio`); si falta, lo que traen sus pagos (en los carritos los pagos no lo traen,
 *  el envío sí). 0 si no pagó o si no es de ML. */
export async function envioPagadoPorElCompradorDe(pedidoId: number, q?: <T>(s: string, v: unknown[]) => Promise<T[]>): Promise<number> {
  const run = q ?? (<T,>(s: string, v: unknown[]) => consulta(s, v) as Promise<T[]>);
  const f = (await run<{ ml: Record<string, OrdenMl> | null; orden: OrdenMl | null; es_ml: boolean; del_envio: string | null }>(`
    select p.datos_externos #> '{ml,ordenes}' ml, p.datos_externos #> '{ml,orden}' orden, p.datos_externos ? 'ml' es_ml,
           (select e.costo_ars from envio e where e.pedido_id = p.id and e.costo_ars > 0 order by e.id desc limit 1) del_envio
      from pedido p where p.id = $1`, [pedidoId]))[0];
  if (!f?.es_ml) return 0;
  if (Number(f.del_envio) > 0) return Number(f.del_envio);
  return f.ml || f.orden ? envioPagadoPorElComprador(f.ml ? Object.values(f.ml) : [f.orden!]) : 0;
}

/** Arma (sin mandar) la factura de un pedido. Tira ErrorErp si falta algo. */
export async function prepararFactura(org: string, pedidoId: number, usuarioId: string | null, c?: PoolClient): Promise<number> {
  const q = c ? <T,>(s: string, v: unknown[]) => c.query(s, v).then((r) => r.rows as T[]) : <T,>(s: string, v: unknown[]) => consulta(s, v) as Promise<T[]>;
  const canalDelPedido = (await q<{ canal_id: string }>("select canal_id from pedido where id = $1 and organizacion_id = $2", [pedidoId, org]))[0]?.canal_id;
  const e = await emisorDeCanal(org, canalDelPedido ? Number(canalDelPedido) : null, c);
  if (!e) throw new ErrorErp("Falta cargar los datos de facturación (Configuración → Razones sociales).");
  // Un carrito de ML al que todavía le puede llegar un ítem no se factura.
  await exigirCarritoLibre(org, pedidoId, c);
  // Una factura anulada con nota de crédito ya no cuenta (refacturar, lib/facturacion/revision.ts).
  const ya = await q<{ id: number; estado: string }>(`select id::int, estado from comprobante where organizacion_id = $1 and pedido_id = $2 and tipo_cbte in (1, 6, 11) and estado in ('autorizado', 'pendiente', 'error')
    and not exists (select 1 from comprobante nc where nc.comprobante_asociado_id = comprobante.id and nc.estado = 'autorizado') order by id desc limit 1`, [org, pedidoId]);
  if (ya[0]) {
    if (ya[0].estado === "autorizado") throw new ErrorErp("Ese pedido ya está facturado.");
    return ya[0].id; // pendiente o con error: se reintenta el mismo
  }
  const p = (await q<{ cliente_id: number | null; total_ars: string; estado: string; nombre: string | null; razon_social: string | null; cuit: string | null;
    documento_tipo: string | null; documento_numero: string | null; condicion_iva: string | null; domicilio: string | null; a_cobrar: boolean; leyenda: string | null; sin_factura: boolean }>(`
    select p.sin_factura, p.cliente_id::int, p.total_ars, p.estado, nullif(trim(p.factura_leyenda), '') leyenda, ${sqlACobrar("p")} a_cobrar, cl.nombre, cl.razon_social, cl.cuit, cl.documento_tipo, cl.documento_numero, cl.condicion_iva,
           (select concat_ws(', ', concat_ws(' ', d.calle, d.numero), d.localidad, d.provincia) from cliente_direccion d
             where d.cliente_id = cl.id order by (d.etiqueta = 'Fiscal') desc, d.principal desc, d.id limit 1) domicilio
      from pedido p left join cliente cl on cl.id = p.cliente_id where p.id = $1 and p.organizacion_id = $2`, [pedidoId, org]))[0];
  if (!p) throw new ErrorErp("El pedido no existe.");
  if (p.estado === "cancelado") throw new ErrorErp("Un pedido cancelado no se factura.");
  if (p.estado === "presupuesto") throw new ErrorErp("Un presupuesto no se factura: primero pasalo a pedido.");
  // «A cobrar» (efectivo al retirar): se factura cuando se confirma el cobro.
  if (p.a_cobrar) throw new ErrorErp(MENSAJE_A_COBRAR_FACTURA);
  if (p.estado === "nuevo") throw new ErrorErp("Un pedido nuevo no se factura.");

  // Tipo de comprobante y receptor. «Sin factura»: un comprobante interno («Pedido FC»), igual en todo menos en lo
  // fiscal (sin letra, sin IVA y sin las exigencias de ARCA); numera por pedido y nunca sale a ARCA.
  const interno = p.sin_factura;
  const condRec = p.condicion_iva ?? "consumidor_final";
  const tipo = interno || e.condicion_iva !== "responsable_inscripto" ? 11 : ["responsable_inscripto", "monotributo"].includes(condRec) ? 1 : 6;
  const cuit = p.cuit?.replace(/\D/g, "");
  const dni = p.documento_numero?.replace(/\D/g, "");
  let docTipo = 99, docNro = "0";
  if (cuit?.length === 11) { docTipo = 80; docNro = cuit; }
  else if (dni && dni.length >= 7 && dni.length <= 8) { docTipo = 96; docNro = dni; }
  else if (dni?.length === 11) { docTipo = 80; docNro = dni; }
  if (!interno && tipo === 1 && docTipo !== 80) throw new ErrorErp("Para una factura A el cliente necesita CUIT: corregilo en la ficha del cliente.");

  // bonif: el % de descuento del carrito de la tienda (por la forma de pago, reglas, miércoles y sábados…), sacado del
  // precio antes de los descuentos que guardó el checkout. La factura lo muestra como bonificación, igual que el pedido
  // (Fer, 27/10); el importe de la línea es el mismo de siempre.
  const lineas: { variacion_id: number | null; titulo: string; cantidad: number; unit: string; iva_pct: string | null; bonif?: number }[] = await q<{
    variacion_id: number | null; titulo: string; cantidad: number; unit: string; iva_pct: string | null; bonif: number }>(`
    select l.variacion_id::int, l.titulo, l.cantidad, l.precio_unit_ars unit, pr.iva_pct,
           coalesce(round(100 * (1 - (case when pe.moneda = 'USD' then l.precio_unit_usd else l.precio_unit_ars end)
                                    / nullif((l.datos_externos #>> '{tienda,precio_venta}')::numeric, 0)), 2), 0)::float8 bonif
      from pedido_linea l join pedido pe on pe.id = l.pedido_id left join variacion v on v.id = l.variacion_id left join producto pr on pr.id = v.producto_id
     where l.pedido_id = $1 order by l.orden, l.id`, [pedidoId]);
  if (!lineas.length) throw new ErrorErp("El pedido no tiene líneas.");
  // El envío que pagó el comprador va como una línea más (IVA 21 %).
  const envio = (await q<{ costo: string; con_envio: boolean }>("select costo_envio_ars costo, factura_con_envio con_envio from pedido where id = $1", [pedidoId]))[0];
  // El envío NUNCA va solo en la factura de una venta de Mercado Libre, aunque ML se lo cobre al comprador. Sólo si el
  // comprador lo pidió (la revisión de mensajes marca el pedido, lib/facturacion/revision.ts): entonces va, con lo que pagó.
  const costoEnvio = Number(envio?.costo) > 0 ? Number(envio.costo) : envio?.con_envio ? await envioPagadoPorElCompradorDe(pedidoId, q) : 0;
  if (costoEnvio > 0) lineas.push({ variacion_id: null, titulo: "Envío", cantidad: 1, unit: String(costoEnvio), iva_pct: "21" });
  const conIva = tipo !== 11;
  const items = lineas.map((l) => {
    const total = r2(Number(l.unit) * l.cantidad);
    const pct = conIva ? Number(l.iva_pct ?? 21) : 0;
    const neto = conIva ? r2(total / (1 + pct / 100)) : total;
    // Con bonificación, el precio unitario es el de antes del descuento (el total no cambia).
    const bonif = l.bonif && l.bonif > 0 && l.bonif < 100 ? l.bonif : 0;
    const unit = bonif ? r2(Number(l.unit) / (1 - bonif / 100)) : Number(l.unit);
    return { ...l, unit: String(unit), bonif, total, iva_pct: pct, neto, iva: r2(total - neto) };
  });
  const t = discriminar(items, conIva);

  const correr = async (cx: PoolClient) => {
    const cb = await cx.query<{ id: string }>(`
      insert into comprobante (organizacion_id, pedido_id, cliente_id, ambiente, tipo_cbte, punto_venta, doc_tipo, doc_nro, receptor_nombre,
                               receptor_condicion_iva, receptor_domicilio, importe_total, importe_neto, importe_iva, iva_detalle, usuario_id, fecha, emisor_id, leyenda,
                               interno, numero)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, (now() at time zone 'America/Argentina/Buenos_Aires')::date, $17, $18,
              $19, case when $19 then (select coalesce(max(numero), 0) + 1 from comprobante where pedido_id = $2 and tipo_cbte = $5 and interno) end)
      returning id`,
      [org, pedidoId, p.cliente_id, interno ? "interno" : e.ambiente, tipo, interno ? 0 : e.punto_venta, docTipo, docNro, p.razon_social ?? p.nombre ?? "Consumidor final",
        CONDICION_RECEPTOR[condRec] ?? 5, p.domicilio, t.total, conIva ? t.neto : t.total, conIva ? t.iva : 0,
        JSON.stringify(conIva ? t.alicuotas.map((a) => ({ id: a.id, pct: a.pct, base: a.base, importe: a.importe })) : []), usuarioId, e.id, p.leyenda, interno]);
    const id = Number(cb.rows[0].id);
    for (const [i, l] of items.entries()) {
      await cx.query(`insert into comprobante_linea (organizacion_id, comprobante_id, variacion_id, descripcion, cantidad, precio_unit, iva_pct, neto, iva, total, orden, bonif_pct)
                      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [org, id, l.variacion_id, l.titulo, l.cantidad, Number(l.unit), l.iva_pct, l.neto, l.iva, l.total, i, l.bonif]);
    }
    return id;
  };
  return c ? correr(c) : enTransaccion(correr);
}

/** Arma la nota de crédito total de una factura autorizada. */
export async function prepararNotaCredito(org: string, facturaId: number, usuarioId: string | null): Promise<number> {
  const f = await una<{ tipo_cbte: number; estado: string; interno: boolean; pedido_id: number | null }>("select tipo_cbte, estado, interno, pedido_id::int from comprobante where id = $1 and organizacion_id = $2", [facturaId, org]);
  if (!f) throw new ErrorErp("La factura no existe.");
  if (f.estado !== "autorizado" || ![1, 6, 11].includes(f.tipo_cbte)) throw new ErrorErp("Sólo se anula una factura autorizada.");
  const ya = await una("select 1 from comprobante where comprobante_asociado_id = $1 and estado in ('autorizado', 'pendiente', 'error')", [facturaId]);
  if (ya) throw new ErrorErp("Esa factura ya tiene una nota de crédito.");
  const tipoNc = { 1: 3, 6: 8, 11: 13 }[f.tipo_cbte as 1 | 6 | 11];
  return enTransaccion(async (c) => {
    const r = await c.query<{ id: string }>(`
      insert into comprobante (organizacion_id, pedido_id, cliente_id, ambiente, tipo_cbte, punto_venta, doc_tipo, doc_nro, receptor_nombre,
                               receptor_condicion_iva, receptor_domicilio, importe_total, importe_neto, importe_iva, iva_detalle,
                               comprobante_asociado_id, usuario_id, fecha, emisor_id, leyenda, interno, numero)
      select organizacion_id, pedido_id, cliente_id, ambiente, $3, punto_venta, doc_tipo, doc_nro, receptor_nombre, receptor_condicion_iva,
             receptor_domicilio, importe_total, importe_neto, importe_iva, iva_detalle, id, $4, (now() at time zone 'America/Argentina/Buenos_Aires')::date, emisor_id, leyenda, interno,
             case when interno then (select coalesce(max(n.numero), 0) + 1 from comprobante n where n.pedido_id = comprobante.pedido_id and n.tipo_cbte = $3 and n.interno) end
        from comprobante where id = $1 and organizacion_id = $2 returning id`, [facturaId, org, tipoNc, usuarioId]);
    const id = Number(r.rows[0].id);
    await c.query(`insert into comprobante_linea (organizacion_id, comprobante_id, variacion_id, descripcion, cantidad, precio_unit, iva_pct, neto, iva, total, orden, bonif_pct)
                   select organizacion_id, $2, variacion_id, descripcion, cantidad, precio_unit, iva_pct, neto, iva, total, orden, bonif_pct from comprobante_linea where comprobante_id = $1`, [facturaId, id]);
    return id;
  });
}

/** Recién autorizado: si es de una venta de Mercado Libre y el canal tiene
 *  prendido "Subir facturas a Mercado Libre", entra a la cola para subirse
 *  (lib/mercadolibre/facturas.ts); y si le corresponde, sale por WhatsApp
 *  (lib/facturacion/envio.ts). Una falla acá no deshace la factura. */
async function alAutorizar(org: string, comprobanteId: number) {
  try {
    const { alAutorizarComprobante } = await import("@/lib/mercadolibre/facturas");
    await alAutorizarComprobante(org, comprobanteId);
  } catch (e) {
    console.error("[factura a ML]", e instanceof Error ? e.message : e);
  }
  // Y al cliente por WhatsApp, si le corresponde (lib/facturacion/envio.ts; no tira).
  const { alAutorizarWhatsapp } = await import("@/lib/facturacion/envio");
  await alAutorizarWhatsapp(org, comprobanteId);
  // Y por mail, a los clientes con «Factura por mail» tildado (lib/correo/mails.ts; no tira).
  const { alAutorizarMail } = await import("@/lib/correo/mails");
  await alAutorizarMail(org, comprobanteId);
}

/** Manda el comprobante a ARCA y guarda el resultado. */
export async function emitir(org: string, comprobanteId: number): Promise<{ estado: string; mensaje: string }> {
  const cb = await una<{ emisor_id: string | null; estado: string; ambiente: Ambiente; tipo_cbte: number; punto_venta: number; numero: string | null; fecha: string; concepto: number;
    doc_tipo: number; doc_nro: string; importe_total: string; importe_neto: string; importe_iva: string; iva_detalle: { id: number; base: number; importe: number }[];
    receptor_condicion_iva: number; asociado_id: string | null;
    asociado_externo: { tipo: number; punto_venta: number; numero: number; fecha: string } | null; interno: boolean; pedido_id: number | null }>(`
    select interno, pedido_id::int, emisor_id, estado, ambiente, tipo_cbte, punto_venta, numero, to_char(fecha, 'YYYY-MM-DD') fecha, concepto, doc_tipo, doc_nro, importe_total, importe_neto,
           importe_iva, iva_detalle, receptor_condicion_iva, comprobante_asociado_id asociado_id, asociado_externo
      from comprobante where id = $1 and organizacion_id = $2`, [comprobanteId, org]);
  if (!cb) throw new ErrorErp("El comprobante no existe.");
  // Un comprobante interno («Pedido FC / NC») no va a ARCA: queda hecho acá. ESTO VA ANTES DE CUALQUIER COSA DE ARCA.
  if (cb.interno) {
    const r = await consulta("update comprobante set estado = 'autorizado', autorizado_ts = now(), observaciones = null where id = $1 and organizacion_id = $2 and estado <> 'autorizado' returning id", [comprobanteId, org]);
    if (!r.length) return { estado: "autorizado", mensaje: "Ya estaba emitido." };
    await alAutorizar(org, comprobanteId);
    return { estado: "autorizado", mensaje: `Emitido: ${nombreInterno(cb)}.` };
  }
  // La razón social que lo emite es la del comprobante (la de su canal al armarlo).
  const e = await emisorDe(org, cb.emisor_id ? Number(cb.emisor_id) : null);
  if (!e) throw new ErrorErp("Falta cargar los datos de facturación.");
  if (cb.estado === "autorizado") return { estado: "autorizado", mensaje: "Ya estaba autorizado." };

  // Candado por punto de venta y tipo, en una conexión aparte durante todo el pedido a ARCA.
  const candado = await pool.connect();
  try {
    await candado.query("begin");
    await candado.query("select pg_advisory_xact_lock(hashtext($1))", [`cbte:${e.id}:${cb.ambiente}:${cb.punto_venta}:${cb.tipo_cbte}`]);

    // ¿Un intento anterior llegó a ARCA y se perdió la respuesta?
    if (cb.numero) {
      const previo = await consultarComprobante(e.id, cb.ambiente, e.cuit, cb.punto_venta, cb.tipo_cbte, Number(cb.numero)).catch(() => null);
      if (previo?.cae && Math.abs(previo.total - Number(cb.importe_total)) < 0.01 && previo.docNro.replace(/\D/g, "") === cb.doc_nro.replace(/\D/g, "")) {
        await consulta("update comprobante set estado = 'autorizado', cae = $3, cae_vto = $4, autorizado_ts = now(), observaciones = null where id = $1 and organizacion_id = $2",
          [comprobanteId, org, previo.cae, previo.vto]);
        await candado.query("commit");
        await alAutorizar(org, comprobanteId);
        return { estado: "autorizado", mensaje: `Autorizado (CAE ${previo.cae}).` };
      }
    }
    let numero: number;
    try {
      numero = (await ultimoAutorizado(e.id, cb.ambiente, e.cuit, cb.punto_venta, cb.tipo_cbte)) + 1;
    } catch (err) {
      // Sin llegar a pedir el CAE: queda "con error" (se reintenta solo, hasta 5 veces) y no "pendiente" para siempre.
      await consulta("update comprobante set estado = 'error', intentos = intentos + 1, observaciones = $3 where id = $1 and organizacion_id = $2 and estado <> 'autorizado'",
        [comprobanteId, org, (err as Error).message.slice(0, 500)]);
      await candado.query("commit");
      throw err;
    }
    let asociado = null;
    if (cb.asociado_id) {
      const a = await una<{ tipo_cbte: number; punto_venta: number; numero: string; fecha: string }>(
        "select tipo_cbte, punto_venta, numero, to_char(fecha, 'YYYY-MM-DD') fecha from comprobante where id = $1", [cb.asociado_id]);
      if (a) asociado = { tipo: a.tipo_cbte, puntoVenta: a.punto_venta, numero: Number(a.numero), cuit: e.cuit, fecha: a.fecha };
    } else if (cb.asociado_externo) {
      // Nota de crédito de una factura emitida fuera de Laucen (lib/arca/nota-credito-externa.ts).
      const x = cb.asociado_externo;
      asociado = { tipo: x.tipo, puntoVenta: x.punto_venta, numero: x.numero, cuit: e.cuit, fecha: x.fecha };
    }
    // La fecha del comprobante: hoy (ARCA acepta hasta 5 días para atrás en bienes, pero no hace falta).
    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
    await consulta("update comprobante set numero = $3, fecha = $4, intentos = intentos + 1 where id = $1 and organizacion_id = $2", [comprobanteId, org, numero, hoy]);
    let r;
    try {
      r = await solicitarCae(e.id, cb.ambiente, e.cuit, {
        puntoVenta: cb.punto_venta, tipo: cb.tipo_cbte, numero, fecha: hoy, concepto: cb.concepto, docTipo: cb.doc_tipo, docNro: cb.doc_nro,
        total: Number(cb.importe_total), neto: Number(cb.importe_neto), iva: Number(cb.importe_iva), condicionIvaReceptor: cb.receptor_condicion_iva,
        alicuotas: cb.iva_detalle.map((a) => ({ id: a.id, base: Number(a.base), importe: Number(a.importe) })), asociado,
      });
    } catch (err) {
      await consulta("update comprobante set estado = 'error', observaciones = $3 where id = $1 and organizacion_id = $2", [comprobanteId, org, (err as Error).message.slice(0, 500)]);
      await candado.query("commit");
      throw err;
    }
    const obs = [...r.errores, ...r.observaciones].join(" · ") || null;
    if (r.resultado === "A" && r.cae) {
      await consulta(`update comprobante set estado = 'autorizado', cae = $3, cae_vto = $4, observaciones = $5, autorizado_ts = now(),
                             pedido_a_arca = jsonb_build_object('xml', $6::text), respuesta_arca = jsonb_build_object('xml', $7::text)
                       where id = $1 and organizacion_id = $2`, [comprobanteId, org, r.cae, r.vto, obs, r.pedido, r.respuesta]);
      await candado.query("commit");
      await alAutorizar(org, comprobanteId);
      return { estado: "autorizado", mensaje: `Autorizado: ${TIPOS_CBTE[cb.tipo_cbte].nombre} ${String(cb.punto_venta).padStart(5, "0")}-${String(numero).padStart(8, "0")}, CAE ${r.cae}.` };
    }
    // Rechazado: el número no se usó, se libera.
    await consulta(`update comprobante set estado = 'rechazado', numero = null, observaciones = $3,
                           pedido_a_arca = jsonb_build_object('xml', $4::text), respuesta_arca = jsonb_build_object('xml', $5::text)
                     where id = $1 and organizacion_id = $2`, [comprobanteId, org, obs ?? "Rechazado sin motivo", r.pedido, r.respuesta]);
    await candado.query("commit");
    return { estado: "rechazado", mensaje: `ARCA lo rechazó: ${obs ?? "sin motivo"}` };
  } catch (err) {
    await candado.query("rollback").catch(() => {});
    throw err;
  } finally {
    candado.release();
  }
}

/** Facturación automática: los pedidos que llegaron al estado elegido y no
 *  tienen factura, y los comprobantes con error para reintentar. Un pedido
 *  «A cobrar» que llega al estado elegido se saltea (su evento se consume):
 *  cuando se confirma el cobro, `pedido_pago_confirmado` lo trae de vuelta y
 *  se factura si ya está en el estado elegido o más adelante. Un carrito
 *  de ML en espera (ver carritoEnEspera en lib/pedidos) se saltea SIN marcar
 *  su evento como procesado: el evento sigue pendiente, la condición del job
 *  'erp-tareas' (db/mercadolibre.sql) sigue dando verdadero y la próxima
 *  vuelta, pasada la espera, lo factura. */
export async function facturarPendientes(org: string, hastaMs: number): Promise<{ emitidos: number; errores: string[] }> {
  const res = { emitidos: 0, errores: [] as string[] };
  const emisores = await emisoresDe(org);
  if (!emisores.length) return res;
  // Cada razón social tiene su propio interruptor y su propio estado de facturación;
  // un pedido lo atiende la razón social de su canal (o la principal).
  // Una venta de Full nunca pasa por «preparado» (la prepara ML en su depósito: va de pagado a despachado):
  // para ella, «preparado» es estar pagada (Fer, 1/11: las ventas de Full no se facturaban solas).
  const umbral = (p: string) => `(case when $2 = 'preparado' and exists (select 1 from envio en where en.pedido_id = ${p}.id and en.logistica = 'fulfillment') then 'pagado' else $2 end)`;
  for (const e of emisores.filter((x) => x.facturar_automatico)) {
    const eventos = await consulta<{ pedido_id: number }>(`
      with ev as (
        update evento set procesado_ts = now(), procesado_por = 'facturacion'
         where organizacion_id = $1 and procesado_ts is null
           and ((tipo = 'pedido_estado_cambiado' and (payload ->> 'nuevo' = $2
                 or exists (select 1 from pedido pf where pf.id = (evento.payload ->> 'pedido_id')::bigint
                              and estado_pedido_orden(evento.payload ->> 'nuevo') >= estado_pedido_orden(${umbral("pf")})
                              and ${umbral("pf")} <> $2)))
                or tipo = 'pedido_pago_confirmado')
           and exists (select 1 from pedido pe where pe.id = (evento.payload ->> 'pedido_id')::bigint and ${sqlEmisorDePedido("pe")} = $3)
           and not exists (select 1 from pedido p where p.id = (evento.payload ->> 'pedido_id')::bigint and ${sqlCarritoEnEspera("p")})
        returning (payload ->> 'pedido_id')::bigint pedido_id, tipo)
      select distinct ev.pedido_id::int from ev join pedido p on p.id = ev.pedido_id
       where not ${sqlACobrar("p")}
         and (ev.tipo = 'pedido_estado_cambiado' or estado_pedido_orden(p.estado) >= estado_pedido_orden(${umbral("p")}))
         and not exists (select 1 from comprobante cb where cb.pedido_id = p.id and cb.tipo_cbte in (1, 6, 11) and cb.estado = 'autorizado'
                           and not exists (select 1 from comprobante nc where nc.comprobante_asociado_id = cb.id and nc.estado = 'autorizado'))
       order by 1`, [org, e.facturar_al, e.id]);
    for (const { pedido_id } of eventos) {
      if (Date.now() > hastaMs) break;
      try {
        // Antes, lo que escribió el comprador y las notas (lib/facturacion/revision.ts): con duda, no se factura.
        const { revisarPedido } = await import("@/lib/facturacion/revision");
        // Una venta sin factura no se revisa: no hay factura que corregir.
        const sin = await una<{ s: boolean }>("select sin_factura s from pedido where id = $1", [pedido_id]);
        if (!sin?.s && (await revisarPedido(org, pedido_id)).retenida) continue;
        const id = await prepararFactura(org, pedido_id, "sistema");
        const r = await emitir(org, id);
        if (r.estado === "autorizado") res.emitidos++; else res.errores.push(`pedido ${pedido_id}: ${r.mensaje}`);
      } catch (err) {
        res.errores.push(`pedido ${pedido_id}: ${(err as Error).message}`);
      }
    }
  }
  const conError = await consulta<{ id: number }>(`
    select cb.id::int from comprobante cb left join pedido p on p.id = cb.pedido_id
     where cb.organizacion_id = $1 and cb.estado = 'error' and cb.intentos < 5 and not coalesce(${sqlCarritoEnEspera("p")}, false)
     order by cb.id limit 20`, [org]);
  for (const { id } of conError) {
    if (Date.now() > hastaMs) break;
    try { if ((await emitir(org, id)).estado === "autorizado") res.emitidos++; } catch (err) { res.errores.push(`comprobante ${id}: ${(err as Error).message}`); }
  }
  return res;
}
