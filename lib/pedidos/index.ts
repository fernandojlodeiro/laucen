// Pedidos (orden 136, §8). Dos funciones únicas:
// - `crearPedido`: la usa POST /api/pedidos (carrito, planilla mayorista,
//   WhatsApp, sincronización de Mercado Libre) y la importación de ventas
//   históricas. Crea o enlaza el cliente, el pedido y sus líneas, con los
//   precios de `precioDe` según la lista del canal (o la del cliente).
// - `cambiarEstado`: envuelve cambiar_estado() de la base (db/ventas.sql):
//   valida la transición, escribe el historial, emite el evento y reserva /
//   vende / libera stock. Mercado Libre la llama sola; la tienda, el operador.

import { fijarVencimiento } from "@/lib/pedidos/reserva";
import type { PoolClient } from "pg";
import { consulta, una, enTransaccion, ErrorErp, type Consultor } from "@/lib/erp/base";
import { precioDe } from "@/lib/precios";
import { garantiaDeLinea } from "@/lib/pedidos/garantia";
import { convertir, esMoneda, type Moneda } from "@/lib/moneda";
import { condicionIva, documentoValido, normalizarCuit } from "@/lib/clientes";

export const ESTADOS_PEDIDO = {
  // Presupuesto (Fer, 7/10): no reserva stock; pasa a pedido con su botón (lib/pedidos/presupuestos.ts).
  presupuesto: "Presupuesto",
  nuevo: "Nuevo",
  // Pagado y esperando que lo preparen: se muestra «A preparar» (Fer, 6/10); el pago se ve aparte.
  pagado: "A preparar",
  en_preparacion: "En preparación",
  preparado: "Preparado",
  despachado: "Despachado",
  entregado: "Entregado",
  cancelado: "Cancelado",
  devuelto: "Devuelto",
} as const;
export type EstadoPedido = keyof typeof ESTADOS_PEDIDO;
export const esEstadoPedido = (x: unknown): x is EstadoPedido => typeof x === "string" && Object.hasOwn(ESTADOS_PEDIDO, x);

export const ESTADOS_PAGO = { pendiente: "Pendiente", pagado: "Pagado", a_cobrar: "A cobrar", a_convenir: "A convenir", reembolsado: "Reembolsado" } as const;
export type EstadoPago = keyof typeof ESTADOS_PAGO;
export const esEstadoPago = (x: unknown): x is EstadoPago => typeof x === "string" && Object.hasOwn(ESTADOS_PAGO, x);

// ── «A cobrar» (Fer, 3/10) ───────────────────────────────
// Un pedido que se paga en efectivo al retirar (o «a convenir», cargado a
// mano) no espera el pago: reserva el stock al crearse (reservar_pedido, en
// db/ventas.sql) y entra en picking estando 'nuevo'. Su pago queda
// 'a_cobrar' hasta que se confirma el cobro, y recién ahí se factura. Los
// pedidos de la tienda con «Cuenta corriente / a convenir» (estado_pago
// 'a_convenir') también reservan y entran en picking, pero se facturan como
// siempre: la cuenta corriente se arma con la factura.
// Los pedidos viejos (de antes de 'a_cobrar') con pago pendiente en
// efectivo se leen como «A cobrar» (sqlACobrar); el picking les reserva el
// stock al armar el lote si no lo tenían.

/** true si el medio de pago es efectivo (el nombre lo dice). */
export const esMedioEfectivo = (medio: string | null | undefined) =>
  !!medio && /efectivo/i.test(medio.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));

/** SQL: true si el pedido (alias `a`) está «A cobrar»: 'a_cobrar', o uno
 *  viejo con el pago pendiente en efectivo (de la tienda, por su medio; de
 *  otro canal que no sea ML, por el nombre del medio). */
export const sqlACobrar = (a = "p") =>
  `(${a}.estado_pago = 'a_cobrar' or (${a}.estado_pago = 'pendiente' and not (${a}.datos_externos ? 'ml')
     and coalesce(${a}.datos_externos #>> '{tienda,medio}' = 'efectivo', ${a}.medio_pago ilike '%efectivo%', false)))`;

/** SQL: true si el pedido entra en picking (y reserva) sin esperar el pago: «A cobrar» o a convenir. */
export const sqlSinEsperarPago = (a = "p") => `(${sqlACobrar(a)} or ${a}.estado_pago = 'a_convenir')`;

/** SQL: el pedido no está frenado por la cuenta corriente (Fer, 7/10): uno a cuenta
 *  (a convenir) se prepara sólo si el cliente tiene la cuenta habilitada y su
 *  límite cubre el saldo más los pedidos a cuenta (cc_motivo_freno, db/administracion.sql). */
export const sqlCcLibre = (a = "p") => `(${a}.estado_pago <> 'a_convenir' or cc_motivo_freno(${a}.id) is null)`;

/** SQL: el estado del pago como se muestra (los viejos en efectivo, «a_cobrar»). */
export const sqlEstadoPago = (a = "p") => `(case when ${sqlACobrar(a)} then 'a_cobrar' else ${a}.estado_pago end)`;

/** SQL: el pedido está pendiente (filtro «Pendientes»): nuevo o pagado, o
 *  «A cobrar» todavía sin entregar. */
export const sqlPedidoPendiente = (a = "p") =>
  `((${a}.estado in ('nuevo', 'pagado') or (${sqlACobrar(a)} and ${a}.estado in ('en_preparacion', 'preparado', 'despachado')))
    -- Una venta de Full no queda pendiente: la prepara y despacha Mercado Libre desde su depósito (Fer, 1/11).
    and not exists (select 1 from envio en_full where en_full.pedido_id = ${a}.id and en_full.logistica = 'fulfillment')
    -- Una preventa que todavía no llegó tampoco: se prepara cuando llega su orden de compra (lib/preventa).
    and (${a}.preventa_orden_id is null or ${a}.preventa_cubierto_ts is not null))`;

/** El mensaje cuando se quiere facturar un pedido «A cobrar». */
export const MENSAJE_A_COBRAR_FACTURA = "Primero confirmá el cobro: el pedido está «A cobrar» y se factura cuando se cobra.";

// ── Espera del carrito de Mercado Libre (Fer, 3/10) ──────
// Un carrito de ML (varias órdenes con el mismo pack_id) es UN pedido, y sus
// órdenes pueden llegar con minutos de diferencia. Para que nadie prepare ni
// facture un carrito al que todavía le falta un ítem: mientras el pedido es
// carrito, NADIE (operador ni proceso automático) lo modifica hasta que pasen
// 10 minutos desde su ÚLTIMO evento — llegó una orden del pack, una cambió de
// estado o se canceló, se sumaron o sacaron líneas. El momento del último
// evento está en pedido.carrito_ultimo_evento_ts (lo llenan cargarOrdenes,
// agregarLineas y quitarLineas; sólo en los carritos). Lo que llega de ML
// (cargarOrdenes y su cambio de estado) es el evento mismo: eso sí entra.
// Todo lo demás pasa por exigirCarritoLibre (o filtra con SQL_CARRITO_EN_ESPERA):
// cambiarEstado (salvo el de ML), picking, facturación manual y automática,
// etiquetas de envío, unir carritos, operar el pedido desde su ficha.

export const ESPERA_CARRITO_MIN = 10;

/** SQL: true si el pedido (alias `a`) es un carrito de ML en espera. */
export const sqlCarritoEnEspera = (a = "p") =>
  `(${a}.carrito_ultimo_evento_ts is not null and ${a}.carrito_ultimo_evento_ts > now() - interval '${ESPERA_CARRITO_MIN} minutes')`;

export type EsperaCarrito = { haceMin: number; faltanMin: number; desde: Date };

/** Si el carrito está en espera: hace cuánto fue el último evento, cuántos
 *  minutos faltan (redondeado para arriba) y desde cuándo se puede tocar. */
export function carritoEnEspera(p: { carrito_ultimo_evento_ts?: Date | string | null }, ahora = Date.now()): EsperaCarrito | null {
  if (!p.carrito_ultimo_evento_ts) return null;
  const ts = new Date(p.carrito_ultimo_evento_ts).getTime();
  const desde = ts + ESPERA_CARRITO_MIN * 60_000;
  if (!(ahora < desde)) return null;
  return { haceMin: Math.max(0, Math.floor((ahora - ts) / 60_000)), faltanMin: Math.max(1, Math.ceil((desde - ahora) / 60_000)), desde: new Date(desde) };
}

const horaAr = (d: Date) => d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });

/** El mensaje del carrito en espera (para el error y para la pantalla). */
export function mensajeEsperaCarrito(e: EsperaCarrito): string {
  return `Este carrito de Mercado Libre recibió un cambio hace ${e.haceMin} min: se puede tocar desde las ${horaAr(e.desde)} (${ESPERA_CARRITO_MIN} min después del último ítem), por si todavía falta llegar alguno.`;
}

/** Tira ErrorErp si alguno de esos pedidos es un carrito de ML en espera. */
export async function exigirCarritoLibre(org: string, pedidoIds: number | number[], c?: Consultor): Promise<void> {
  const ids = Array.isArray(pedidoIds) ? pedidoIds : [pedidoIds];
  if (!ids.length) return;
  const sql = `select id::int, carrito_ultimo_evento_ts, now() ahora from pedido
                where organizacion_id = $1 and id = any($2::bigint[]) and ${sqlCarritoEnEspera("pedido")} order by id`;
  const filas = c ? (await c.query<{ id: number; carrito_ultimo_evento_ts: Date; ahora: Date }>(sql, [org, ids])).rows
    : await consulta<{ id: number; carrito_ultimo_evento_ts: Date; ahora: Date }>(sql, [org, ids]);
  for (const f of filas) {
    const e = carritoEnEspera(f, new Date(f.ahora).getTime());
    if (e) throw new ErrorErp(`${ids.length > 1 ? `Pedido ${f.id}: ` : ""}${mensajeEsperaCarrito(e)}`);
  }
}

/** Marca un evento del carrito (si el pedido es carrito): arranca otra vez la espera. */
export async function marcarEventoCarrito(pedidoId: number, c: Consultor, cuando?: string | Date | null): Promise<void> {
  await c.query(`update pedido set carrito_ultimo_evento_ts = greatest(coalesce(carrito_ultimo_evento_ts, '-infinity'), least(now(), coalesce($2::timestamptz, now())))
                  where id = $1 and coalesce(envio ->> 'pack_id', '') not in ('', 'null')`, [pedidoId, cuando ?? null]);
}

/** Cambia el estado de un pedido. `quien`: id del usuario o 'sistema'.
 *  Devuelve el estado anterior. Tira un error en criollo si la transición no
 *  vale (p. ej. de despachado a pagado, o un pedido cancelado), o si es un
 *  carrito de ML en espera (salvo `desdeMl`: el cambio que manda el mismo ML). */
export async function cambiarEstado(org: string, pedidoId: number, nuevo: EstadoPedido, quien: string, nota?: string | null, c?: Consultor,
  o: { desdeMl?: boolean } = {}): Promise<EstadoPedido> {
  if (!esEstadoPedido(nuevo)) throw new ErrorErp(`Estado desconocido: ${nuevo}.`);
  if (!o.desdeMl) await exigirCarritoLibre(org, pedidoId, c);
  const sql = "select cambiar_estado($1, $2, $3, $4, $5) anterior";
  const valores = [org, pedidoId, nuevo, quien, nota ?? null];
  const r = c ? (await c.query<{ anterior: EstadoPedido }>(sql, valores)).rows[0] : await una<{ anterior: EstadoPedido }>(sql, valores);
  return r!.anterior;
}

// ── Crear un pedido ──────────────────────────────────────

export type ClienteEntrada = {
  /** Id del cliente en el canal (ej. el comprador de ML): enlaza por cliente_identidad. */
  id_externo?: string | null;
  nombre?: string | null;
  tipo?: "consumidor_final" | "mayorista";
  email?: string | null;
  telefono?: string | null;
  documento_tipo?: string | null;
  documento_numero?: string | null;
  condicion_iva?: string | null;
  razon_social?: string | null;
  cuit?: string | null;
  /** Apodo del comprador en Mercado Libre (buyer.nickname). */
  apodo_ml?: string | null;
  nombre_pila?: string | null;
  apellido?: string | null;
  /** El celular: se guarda como el WhatsApp del cliente (whatsapp_normal); si no parece un celular, como teléfono. */
  telefono_movil?: string | null;
  /** El dato crudo tal como vino, por origen (ej. {"ml": {billing_info…}}): se guarda entero. */
  datos_externos?: Record<string, unknown> | null;
  direccion?: DireccionEntrada | null;
  /** Otra dirección (ej. la de envío, si la fiscal es otra). */
  direccion_envio?: DireccionEntrada | null;
};

export type DireccionEntrada = {
  calle?: string; numero?: string; piso_depto?: string; localidad?: string;
  provincia?: string; provincia_codigo?: string; codigo_postal?: string; pais?: string;
  /** Quién recibe y su teléfono, referencias para llegar, coordenadas, id de la dirección en el canal. */
  receptor?: string; receptor_telefono?: string; referencia?: string; latitud?: number; longitud?: number; id_externo?: string;
};

export type LineaEntrada = {
  variacion_id?: number | null;
  sku?: string | null;
  cantidad: number;
  /** Precio unitario de venta ya pactado (ej. el de ML), en la moneda del
   *  pedido. Si falta, sale de precioDe con la lista que corresponda. */
  precio_unitario?: number | null;
  /** Título tal como se vendió. Si falta, el de la variación. */
  titulo?: string | null;
  /** Descuento extra en % (0 a 100) sobre el precio de la línea (el dado o
   *  el de la lista). Lo usa el pedido cargado a mano. */
  descuento_pct?: number | null;
  /** Lo del canal para esta línea (ej. {"ml": {order_id, item_id…}}: de qué
   *  orden de Mercado Libre vino, en un carrito de varias órdenes). */
  datos_externos?: Record<string, unknown> | null;
  /** «Otro concepto» (Fer, 25/10): un renglón sin producto —un servicio, un envío que se cobra—, con su
   *  texto (titulo) y su precio. No toca stock ni va al picking. */
  concepto?: boolean;
};

export type PedidoEntrada = {
  canalId: number;
  /** Un cliente que ya existe (por id), o los datos para encontrarlo o crearlo. */
  clienteId?: number | null;
  cliente?: ClienteEntrada | null;
  id_externo?: string | null;
  fecha?: string | null;
  moneda?: Moneda | null;
  lineas: LineaEntrada[];
  medio_pago?: string | null;
  estado_pago?: EstadoPago | null;
  envio?: Record<string, unknown> | null;
  notas?: string | null;
  deposito_id?: number | null;
  /** false para ventas históricas: no reservan ni descuentan stock. */
  afecta_stock?: boolean;
  /** Estado con el que nace (las históricas nacen 'entregado'). Por defecto 'nuevo'. */
  estado_inicial?: EstadoPedido;
  /** Si una línea no encuentra su variación (un artículo de ML que todavía no
   *  está vinculado a un producto), en vez de rechazar el pedido la guarda
   *  sin variación (con su título, SKU y precio, sin tocar stock) y marca el
   *  pedido `sin_vincular`. Exige precio_unitario en esas líneas. */
  permitir_sin_vincular?: boolean;
  /** El dato crudo del canal ({"ml": {orden, facturación…}}): nada se pierde. */
  datos_externos?: Record<string, unknown> | null;
  /** Lo que cobra el canal por la venta (comisión de ML), en pesos. */
  comision_ars?: number | null;
  /** Costo de envío que paga el comprador, en la moneda del pedido (se suma al total). */
  costo_envio?: number | null;
  metodo_envio_id?: number | null;
  /** La lista de precios elegida a mano (Fer, 7/10); sin esto, la del cliente o la del canal. Queda en el pedido. */
  lista_precios_id?: number | null;
  /** Preventa (lib/preventa): el pedido sale de la mercadería entrante de una orden de compra. Se valida que todo
   *  venga de la misma orden y que haya cupo (si no, falla con el motivo); el precio de cada línea sin precio dado lleva
   *  el descuento de preventa. `ordenId`: la orden que vio el cliente (si ya no es ésa, falla). */
  preventa?: { ordenId?: number | null; senaArs?: number | null;
    /** Una venta que ya se hizo afuera (Mercado Libre): se registra como preventa de esa orden sin validar el cupo. */
    forzar?: boolean } | null;
};

export type PedidoCreado = {
  pedidoId: number; clienteId: number | null; creado: boolean; total: { ars: number; usd: number };
  /** true si reservó el stock al crearse («A cobrar» o a convenir): quien llama avisa a ML del stock nuevo. */
  reservo?: boolean;
};

/** Crea un pedido (o devuelve el que ya existe con el mismo id_externo en ese
 *  canal: llamar dos veces no lo duplica). Todo en una transacción. */
export async function crearPedido(org: string, entrada: PedidoEntrada, quien: string, cx?: PoolClient): Promise<PedidoCreado> {
  const correr = async (c: PoolClient) => {
    const canal = (await c.query<{ id: string; lista_precios_id: string | null; moneda_base: Moneda | null }>(`
      select ca.id, ca.lista_precios_id, l.moneda_base from canal ca left join lista_precios l on l.id = ca.lista_precios_id
       where ca.id = $1 and ca.organizacion_id = $2`, [entrada.canalId, org])).rows[0];
    if (!canal) throw new ErrorErp("El canal no existe.");

    if (entrada.id_externo) {
      const ya = (await c.query<{ id: string; cliente_id: string | null; total_ars: string; total_usd: string }>(
        "select id, cliente_id, total_ars, total_usd from pedido where canal_id = $1 and id_externo = $2", [canal.id, entrada.id_externo])).rows[0];
      if (ya) return { pedidoId: Number(ya.id), clienteId: ya.cliente_id ? Number(ya.cliente_id) : null, creado: false, total: { ars: Number(ya.total_ars), usd: Number(ya.total_usd) } };
    }
    if (!entrada.lineas?.length) throw new ErrorErp("El pedido no tiene líneas.");

    const clienteId = await clienteDelPedido(c, org, Number(canal.id), entrada);
    const listaCliente = clienteId
      ? (await c.query<{ lista_precios_id: string | null }>("select lista_precios_id from cliente where id = $1", [clienteId])).rows[0]?.lista_precios_id
      : null;
    const elegida = entrada.lista_precios_id
      ? (await c.query<{ id: string }>("select id from lista_precios where id = $1 and organizacion_id = $2", [entrada.lista_precios_id, org])).rows[0]
      : null;
    if (entrada.lista_precios_id && !elegida) throw new ErrorErp("Esa lista de precios no existe.");
    // La elegida > la del cliente > la del canal > la lista por defecto de la organización (Fer, 22/10).
    const porDefecto = !elegida && !listaCliente && !canal.lista_precios_id
      ? (await c.query<{ id: string | null }>("select lista_por_defecto($1) id", [org])).rows[0]?.id : null;
    const listaId = elegida ? Number(elegida.id) : listaCliente ? Number(listaCliente) : canal.lista_precios_id ? Number(canal.lista_precios_id) : porDefecto ? Number(porDefecto) : null;
    const moneda: Moneda = esMoneda(entrada.moneda) ? entrada.moneda : (canal.moneda_base ?? "ARS");
    const fecha = entrada.fecha ? entrada.fecha.slice(0, 10) : undefined;

    // Preventa: se decide (y se valida que no mezcle) antes de poner los precios, porque llevan su descuento.
    let preventa: Awaited<ReturnType<typeof import("@/lib/preventa").decidirPreventa>> = null;
    if (entrada.preventa?.forzar && entrada.preventa.ordenId) {
      const o = (await c.query<{ llegada: string | null; llegada_ml: string | null }>("select llegada::text, llegada_ml::text from orden_compra where id = $1 and organizacion_id = $2",
        [entrada.preventa.ordenId, org])).rows[0];
      if (o) preventa = { ordenId: entrada.preventa.ordenId, codigo: "", llegada: o.llegada_ml ?? o.llegada ?? "", descuentos: new Map() };
    } else if (entrada.preventa) {
      const { decidirPreventa } = await import("@/lib/preventa");
      const conVariacion: { variacion_id: number; cantidad: number }[] = [];
      for (const l of entrada.lineas) {
        if (l.concepto) continue;
        const v = l.variacion_id ?? (l.sku ? (await c.query<{ id: number }>("select id::int from variacion where organizacion_id = $1 and sku = $2", [org, l.sku])).rows[0]?.id : null);
        if (v) conVariacion.push({ variacion_id: v, cantidad: l.cantidad });
      }
      preventa = await decidirPreventa(c, org, Number(canal.id), conVariacion, { ordenPedida: entrada.preventa.ordenId ?? null });
      if (!preventa) throw new ErrorErp("Esos productos están en stock: el pedido va como un pedido común, no en preventa.");
    }
    const lineasEntrada = preventa ? entrada.lineas.map((l) => {
      const d = l.variacion_id ? preventa!.descuentos.get(l.variacion_id) : undefined;
      // El descuento de preventa se suma al que ya traiga la línea (sólo si el precio sale de la lista).
      return d && l.precio_unitario == null ? { ...l, descuento_pct: Math.round((1 - (1 - (l.descuento_pct ?? 0) / 100) * (1 - d / 100)) * 10000) / 100 } : l;
    }) : entrada.lineas;
    const lineas = await resolverLineas(c, org, lineasEntrada, { listaId, moneda, fecha, permitirSinVincular: !!entrada.permitir_sin_vincular });
    let envioArs = 0, envioUsd = 0;
    if (entrada.costo_envio) {
      if (!(entrada.costo_envio >= 0)) throw new ErrorErp("El costo de envío no es válido.");
      const otro = await convertir(org, entrada.costo_envio, moneda, moneda === "ARS" ? "USD" : "ARS", fecha, c);
      [envioArs, envioUsd] = moneda === "ARS" ? [entrada.costo_envio, otro] : [otro, entrada.costo_envio];
    }
    const total = {
      ars: Math.round((lineas.reduce((s, l) => s + l.unit_ars * l.cantidad, 0) + envioArs) * 100) / 100,
      usd: Math.round((lineas.reduce((s, l) => s + l.unit_usd * l.cantidad, 0) + envioUsd) * 100) / 100,
    };
    const estado = entrada.estado_inicial ?? "nuevo";
    if (!esEstadoPedido(estado)) throw new ErrorErp("Estado inicial desconocido.");
    if (estado !== "nuevo" && estado !== "presupuesto" && entrada.afecta_stock !== false) {
      throw new ErrorErp("Un pedido que mueve stock nace 'nuevo'; después se cambia con su estado.");
    }
    let estadoPago: EstadoPago = esEstadoPago(entrada.estado_pago) ? entrada.estado_pago : "pendiente";
    // Efectivo al retirar: no espera el pago, queda «A cobrar» (sólo un pedido
    // vivo que mueve stock; no las ventas históricas ni las de ML).
    const vivo = estado === "nuevo" && entrada.afecta_stock !== false && !(entrada.datos_externos && "ml" in entrada.datos_externos);
    // Sólo si lo retira en el local: con envío por transporte no hay quién cobre el efectivo, y un medio como «Transferencia o
    // efectivo» espera la transferencia antes de prepararse (Fer, 10/12: se despachaba sin cobrar).
    if (vivo && estadoPago === "pendiente" && esMedioEfectivo(entrada.medio_pago)) {
      const tipoEnvio = entrada.metodo_envio_id
        ? (await c.query<{ tipo: string }>("select tipo from metodo_envio where id = $1 and organizacion_id = $2", [entrada.metodo_envio_id, org])).rows[0]?.tipo ?? null
        : null;
      if (!tipoEnvio || tipoEnvio === "retiro") estadoPago = "a_cobrar";
    }

    const p = (await c.query<{ id: string }>(`
      insert into pedido (organizacion_id, canal_id, cliente_id, id_externo, fecha, estado, moneda, total_ars, total_usd,
                          medio_pago, estado_pago, deposito_id, envio, notas, afecta_stock, sin_vincular, datos_externos, comision_ars,
                          costo_envio_ars, metodo_envio_id, lista_precios_id)
      values ($1, $2, $3, $4, coalesce($5::timestamptz, now()), $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18, $19, $20, $21)
      returning id`,
      [org, canal.id, clienteId, entrada.id_externo ?? null, entrada.fecha ?? null, estado, moneda, total.ars, total.usd,
        entrada.medio_pago ?? null, estadoPago, entrada.deposito_id ?? null, JSON.stringify(entrada.envio ?? {}),
        entrada.notas ?? null, entrada.afecta_stock !== false, lineas.some((l) => l.variacion_id == null && !l.datos.concepto),
        JSON.stringify(entrada.datos_externos ?? {}), entrada.comision_ars ?? null, envioArs, entrada.metodo_envio_id ?? null, listaId])).rows[0];
    const pedidoId = Number(p.id);
    if (preventa) {
      await c.query("update pedido set preventa_orden_id = $2, preventa_llegada = $3, preventa_sena_ars = $4 where id = $1",
        [pedidoId, preventa.ordenId, preventa.llegada || null, entrada.preventa?.senaArs ?? null]);
    }
    await insertarLineas(c, org, pedidoId, lineas, 0);
    await c.query(`insert into pedido_estado_historial (organizacion_id, pedido_id, estado_anterior, estado_nuevo, quien, nota)
                   values ($1, $2, null, $3, $4, 'pedido creado')`, [org, pedidoId, estado, quien]);
    await c.query("select emitir_evento($1, 'pedido_estado_cambiado', $2::jsonb)",
      [org, JSON.stringify({ pedido_id: pedidoId, canal_id: Number(canal.id), anterior: null, nuevo: estado, quien })]);
    // Todo pedido reserva su stock al nacer, entre por donde entre y esté pago o no (Fer, 7/10: lo
    // único que no reserva es un presupuesto). Que no esté pago no lo manda a picking: eso lo
    // decide el pago («A cobrar» y a convenir entran sin esperarlo; el resto, al confirmarse).
    // Las ventas de Mercado Libre reservan al pasar a pagado (cambiar_estado), como siempre.
    const reservo = vivo
      ? (await c.query<{ r: boolean }>("select reservar_pedido($1, $2, $3) r", [org, pedidoId, quien])).rows[0].r
      : false;
    // Sin pagar, la reserva vence a los N días (lib/pedidos/reserva.ts).
    if (vivo) await fijarVencimiento(org, pedidoId, c);
    return { pedidoId, clienteId, creado: true, total, reservo };
  };
  return cx ? correr(cx) : enTransaccion(correr);
}

type LineaResuelta = {
  variacion_id: number | null; cantidad: number; lista_ars: number | null; lista_usd: number | null; descuento: number;
  unit_ars: number; unit_usd: number; titulo: string; sku: string; datos: Record<string, unknown>;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Las líneas tal como se graban: variación, título y precios en las dos
 *  monedas (el dado, o el de `precioDe` con la lista que corresponde), con el
 *  descuento extra aplicado. Única para crear un pedido y para sumarle líneas. */
async function resolverLineas(c: PoolClient, org: string, entrada: LineaEntrada[],
  o: { listaId: number | null; moneda: Moneda; fecha?: string; permitirSinVincular: boolean; desde?: number }): Promise<LineaResuelta[]> {
  const { listaId, moneda, fecha } = o;
  const lineas: LineaResuelta[] = [];
  const dosMonedas = async (importe: number) => {
    const otro = await convertir(org, importe, moneda, moneda === "ARS" ? "USD" : "ARS", fecha, c);
    return moneda === "ARS" ? [importe, otro] : [otro, importe];
  };
  for (const [i, l] of entrada.entries()) {
    const n = (o.desde ?? 0) + i + 1;
    if (!Number.isInteger(l.cantidad) || l.cantidad <= 0) throw new ErrorErp(`Línea ${n}: la cantidad tiene que ser un entero mayor que cero.`);
    const extra = l.descuento_pct ?? 0;
    if (!(extra >= 0 && extra < 100)) throw new ErrorErp(`Línea ${n}: el descuento tiene que estar entre 0 y 100 %.`);
    const datos = l.datos_externos ?? {};
    if (l.concepto) {
      const titulo = l.titulo?.trim();
      if (!titulo) throw new ErrorErp(`Línea ${n}: escribí qué es el concepto.`);
      if (l.precio_unitario == null || !(l.precio_unitario >= 0)) throw new ErrorErp(`Línea ${n}: falta el precio del concepto.`);
      const [ars, usd] = await dosMonedas(l.precio_unitario);
      const f = 1 - extra / 100;
      lineas.push({ variacion_id: null, cantidad: l.cantidad, lista_ars: extra ? ars : null, lista_usd: extra ? usd : null, descuento: extra,
        unit_ars: r2(ars * f), unit_usd: r2(usd * f), titulo, sku: "", datos: { ...datos, concepto: true } });
      continue;
    }
    const v = (await c.query<{ id: string; sku: string; titulo: string }>(`
      select v.id, v.sku, titulo_variacion(v.id) titulo from variacion v
       where v.organizacion_id = $1 and ${l.variacion_id ? "v.id = $2" : "v.sku = $2"}`,
      [org, l.variacion_id ?? l.sku ?? ""])).rows[0];
    if (!v) {
      if (!o.permitirSinVincular || l.precio_unitario == null) {
        throw new ErrorErp(`Línea ${n}: no existe la variación ${l.variacion_id ?? l.sku ?? "(sin id ni SKU)"}.`);
      }
      const [ars, usd] = await dosMonedas(l.precio_unitario);
      lineas.push({ variacion_id: null, cantidad: l.cantidad, lista_ars: null, lista_usd: null, descuento: 0, unit_ars: ars, unit_usd: usd, titulo: l.titulo?.trim() || l.sku || "Artículo sin vincular", sku: l.sku ?? "", datos });
      continue;
    }
    const titulo = l.titulo?.trim() || v.titulo;
    if (l.precio_unitario != null) {
      if (!(l.precio_unitario >= 0)) throw new ErrorErp(`Línea ${n}: el precio no es válido.`);
      const [ars, usd] = await dosMonedas(l.precio_unitario);
      const f = 1 - extra / 100;
      lineas.push({ variacion_id: Number(v.id), cantidad: l.cantidad, lista_ars: extra ? ars : null, lista_usd: extra ? usd : null, descuento: extra,
        unit_ars: r2(ars * f), unit_usd: r2(usd * f), titulo, sku: v.sku, datos });
    } else {
      if (!listaId) throw new ErrorErp(`Línea ${n}: el canal no tiene lista de precios y la línea no trae precio.`);
      const p = await precioDe(org, Number(v.id), listaId, fecha, c);
      if (!p) throw new ErrorErp(`Línea ${n}: ${v.sku} no tiene precio en la lista del canal.`);
      const f = 1 - extra / 100;
      // El descuento de la lista y el extra se acumulan: 10 % + 10 % = 19 %.
      const descuento = Math.round((1 - (1 - p.descuentoPct / 100) * f) * 10000) / 100;
      lineas.push({ variacion_id: Number(v.id), cantidad: l.cantidad, lista_ars: p.lista.ars, lista_usd: p.lista.usd, descuento,
        unit_ars: extra ? r2(p.venta.ars * f) : p.venta.ars, unit_usd: extra ? r2(p.venta.usd * f) : p.venta.usd, titulo, sku: v.sku, datos });
    }
  }
  return lineas;
}

async function insertarLineas(c: PoolClient, org: string, pedidoId: number, lineas: LineaResuelta[], desde: number) {
  for (const [i, l] of lineas.entries()) {
    // Lo que decía la garantía en este momento queda grabado en la línea (lib/pedidos/garantia.ts).
    const g = await garantiaDeLinea(c, pedidoId, l.variacion_id, l.datos);
    await c.query(`
      insert into pedido_linea (organizacion_id, pedido_id, variacion_id, cantidad, precio_lista_ars, precio_lista_usd,
                                descuento_pct, precio_unit_ars, precio_unit_usd, titulo, sku, orden, datos_externos, garantia, garantia_origen)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15)`,
      [org, pedidoId, l.variacion_id, l.cantidad, l.lista_ars, l.lista_usd, l.descuento, l.unit_ars, l.unit_usd, l.titulo, l.sku, desde + i, JSON.stringify(l.datos), g.garantia, g.origen]);
  }
}

/** Estados en los que el pedido ya tiene su stock reservado (o vendido). */
const CON_RESERVA = ["pagado", "en_preparacion", "preparado", "despachado", "entregado"];

/** Suma líneas a un pedido que ya existe (ej. la segunda orden de un carrito
 *  de Mercado Libre que llega después). Mismas reglas de precio que
 *  crearPedido; suma al total y, si el pedido ya pasó por pagado, reserva el
 *  stock de las líneas nuevas (y si ya salió, lo da por vendido). Corre en la
 *  transacción `c`. */
export async function agregarLineas(org: string, pedidoId: number, entrada: LineaEntrada[], quien: string, c: PoolClient,
  o: { permitir_sin_vincular?: boolean; nota?: string } = {}): Promise<void> {
  if (!entrada.length) return;
  const p = (await c.query<{ estado: EstadoPedido; moneda: Moneda; afecta_stock: boolean; deposito_id: string | null; canal_id: string; lista: string | null; fecha: string; reservado_ts: Date | null;
    preventa_orden_id: string | null; preventa_cubierto_ts: Date | null }>(`
    select p.estado, p.moneda, p.afecta_stock, p.deposito_id, p.canal_id, coalesce(p.lista_precios_id, cl.lista_precios_id, ca.lista_precios_id, lista_por_defecto(p.organizacion_id)) lista, p.reservado_ts,
           p.preventa_orden_id, p.preventa_cubierto_ts,
           to_char(p.fecha at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') fecha
      from pedido p join canal ca on ca.id = p.canal_id left join cliente cl on cl.id = p.cliente_id
     where p.id = $1 and p.organizacion_id = $2 for update of p`, [pedidoId, org])).rows[0];
  if (!p) throw new ErrorErp("El pedido no existe.");
  if (p.estado === "cancelado" || p.estado === "devuelto") throw new ErrorErp(`El pedido está ${p.estado}: no se le suman líneas.`);
  const orden = Number((await c.query<{ n: string }>("select count(*) n from pedido_linea where pedido_id = $1", [pedidoId])).rows[0].n);
  const lineas = await resolverLineas(c, org, entrada, {
    listaId: p.lista ? Number(p.lista) : null, moneda: p.moneda, fecha: p.fecha, permitirSinVincular: !!o.permitir_sin_vincular, desde: orden,
  });
  await insertarLineas(c, org, pedidoId, lineas, orden);
  await c.query(`update pedido set total_ars = total_ars + $2, total_usd = total_usd + $3,
                        sin_vincular = exists (select 1 from pedido_linea where pedido_id = $1 and variacion_id is null and not datos_externos ? 'concepto') where id = $1`,
    [pedidoId, r2(lineas.reduce((s, l) => s + l.unit_ars * l.cantidad, 0)), r2(lineas.reduce((s, l) => s + l.unit_usd * l.cantidad, 0))]);
  // Preventa sin cubrir: las líneas nuevas reservan la mercadería entrante de su orden, nunca físico (Fer, 5/11).
  const preventaPendiente = !!p.preventa_orden_id && !p.preventa_cubierto_ts;
  if (p.afecta_stock && preventaPendiente && (CON_RESERVA.includes(p.estado) || (p.reservado_ts && p.estado === "nuevo"))) {
    for (const l of lineas) {
      if (!l.variacion_id) continue;
      await c.query(`insert into preventa_reserva (organizacion_id, orden_id, pedido_id, variacion_id, cantidad)
                     select $1, $2, $3, coalesce(k.variacion_componente_id, v.id), $5 * coalesce(k.cantidad, 1)
                       from variacion v left join kit_componente k on k.variacion_kit_id = v.id and not k.sobrante where v.id = $4`,
        [org, p.preventa_orden_id, pedidoId, l.variacion_id, l.cantidad]);
    }
  } else if (p.afecta_stock && (CON_RESERVA.includes(p.estado) || (p.reservado_ts && p.estado === "nuevo"))) {
    const dep = p.deposito_id ?? (await c.query<{ id: string }>(`
      select coalesce(
        (select cd.deposito_id from canal_deposito cd join deposito d on d.id = cd.deposito_id and d.estado = 'activo'
          where cd.canal_id = $2 order by cd.prioridad, cd.deposito_id limit 1),
        (select id from deposito where organizacion_id = $1 and estado = 'activo' order by (tipo = 'propio') desc, id limit 1)) id`,
      [org, p.canal_id])).rows[0]?.id;
    if (!dep) throw new ErrorErp("No hay ningún depósito donde reservar el stock.");
    if (!p.deposito_id) await c.query("update pedido set deposito_id = $2 where id = $1", [pedidoId, dep]);
    for (const l of lineas) {
      if (l.variacion_id) await c.query("select reservar_en_deposito($1, $2, $3, $4, 'pedido', $5, $6)", [org, l.variacion_id, dep, l.cantidad, String(pedidoId), quien]);
    }
    if (p.estado === "despachado" || p.estado === "entregado") {
      await c.query(`select mover_stock($1, r.variacion_id, 'venta', r.cantidad, r.ubicacion_id, null, 'pedido', $2, $3, null, r.kit_variacion_id)
                       from reservado_de($1, 'pedido', $2) r`, [org, String(pedidoId), quien]);
    }
  }
  await c.query(`insert into pedido_estado_historial (organizacion_id, pedido_id, estado_anterior, estado_nuevo, quien, nota)
                 values ($1, $2, $3, $3, $4, $5)`,
    [org, pedidoId, p.estado, quien, o.nota ?? `se sumaron ${lineas.length === 1 ? "1 línea" : `${lineas.length} líneas`}`]);
  // Un carrito que suma líneas vuelve a esperar sus 10 minutos.
  await marcarEventoCarrito(pedidoId, c);
}

/** Saca líneas de un pedido (ej. una orden de un carrito de ML que se canceló
 *  mientras las otras siguen): libera lo que tenían reservado y lo resta del
 *  total. No toca un pedido que ya salió. Corre en la transacción `c`. */
export async function quitarLineas(org: string, pedidoId: number, lineaIds: number[], quien: string, c: PoolClient, nota?: string): Promise<void> {
  if (!lineaIds.length) return;
  const p = (await c.query<{ estado: EstadoPedido; afecta_stock: boolean; reservado_ts: Date | null; preventa_orden_id: string | null; preventa_cubierto_ts: Date | null }>(
    "select estado, afecta_stock, reservado_ts, preventa_orden_id, preventa_cubierto_ts from pedido where id = $1 and organizacion_id = $2 for update", [pedidoId, org])).rows[0];
  if (!p) throw new ErrorErp("El pedido no existe.");
  if (p.estado === "despachado" || p.estado === "entregado") throw new ErrorErp("El pedido ya salió: no se le sacan líneas.");
  const lineas = (await c.query<{ id: string; variacion_id: string | null; cantidad: number; unit_ars: string; unit_usd: string }>(`
    select id, variacion_id, cantidad, precio_unit_ars unit_ars, precio_unit_usd unit_usd from pedido_linea
     where pedido_id = $1 and id = any($2::bigint[])`, [pedidoId, lineaIds])).rows;
  if (!lineas.length) return;
  const ref = String(pedidoId);
  if (p.preventa_orden_id && !p.preventa_cubierto_ts) {
    // Preventa sin cubrir: se libera la reserva de entrante de esas líneas (un kit, por sus componentes).
    for (const l of lineas) {
      if (!l.variacion_id) continue;
      const partes = (await c.query<{ variacion_id: string; cantidad: number }>(`
        select coalesce(k.variacion_componente_id, v.id) variacion_id, $2 * coalesce(k.cantidad, 1) cantidad
          from variacion v left join kit_componente k on k.variacion_kit_id = v.id and not k.sobrante where v.id = $1`, [l.variacion_id, l.cantidad])).rows;
      for (const parte of partes) {
        let resta = Number(parte.cantidad);
        const filas = (await c.query<{ id: string; cantidad: number }>(`select id, cantidad from preventa_reserva
                        where pedido_id = $1 and variacion_id = $2 and estado = 'activa' order by id desc`, [pedidoId, parte.variacion_id])).rows;
        for (const f of filas) {
          if (resta <= 0) break;
          if (f.cantidad <= resta) {
            await c.query("update preventa_reserva set estado = 'liberada', cerrado_ts = now(), nota = 'línea sacada del pedido' where id = $1", [f.id]);
            resta -= f.cantidad;
          } else {
            await c.query("update preventa_reserva set cantidad = cantidad - $2 where id = $1", [f.id, resta]);
            resta = 0;
          }
        }
      }
    }
  } else if (p.afecta_stock && (CON_RESERVA.includes(p.estado) || (p.reservado_ts && p.estado === "nuevo"))) {
    for (const l of lineas) {
      if (!l.variacion_id) continue;
      // Lo que hay que liberar: la variación, o los componentes si es un kit.
      const partes = (await c.query<{ variacion_id: string; cantidad: number; kit: string | null }>(`
        select k.variacion_componente_id variacion_id, k.cantidad * $2 cantidad, $1::bigint kit from kit_componente k where k.variacion_kit_id = $1 and not k.sobrante
        union all
        select $1::bigint, $2, null where not exists (select 1 from kit_componente where variacion_kit_id = $1)`, [l.variacion_id, l.cantidad])).rows;
      for (const parte of partes) {
        let resta = Number(parte.cantidad);
        const reservas = (await c.query<{ variacion_id: string; ubicacion_id: string; kit_variacion_id: string | null; cantidad: number }>(`
          select * from reservado_de($1, 'pedido', $2) where variacion_id = $3 and kit_variacion_id is not distinct from $4::bigint`,
          [org, ref, parte.variacion_id, parte.kit])).rows;
        for (const r of reservas) {
          if (resta <= 0) break;
          const toma = Math.min(resta, r.cantidad);
          await c.query("select mover_stock($1, $2, 'liberacion', $3, $4, null, 'pedido', $5, $6, $7, $8)",
            [org, r.variacion_id, toma, r.ubicacion_id, ref, quien, nota ?? "línea sacada del pedido", r.kit_variacion_id]);
          resta -= toma;
        }
      }
    }
  }
  await c.query("delete from pedido_linea where pedido_id = $1 and id = any($2::bigint[])", [pedidoId, lineas.map((l) => l.id)]);
  await c.query(`update pedido set total_ars = greatest(total_ars - $2, 0), total_usd = greatest(total_usd - $3, 0),
                        sin_vincular = exists (select 1 from pedido_linea where pedido_id = $1 and variacion_id is null and not datos_externos ? 'concepto') where id = $1`,
    [pedidoId, r2(lineas.reduce((s, l) => s + Number(l.unit_ars) * l.cantidad, 0)), r2(lineas.reduce((s, l) => s + Number(l.unit_usd) * l.cantidad, 0))]);
  await c.query(`insert into pedido_estado_historial (organizacion_id, pedido_id, estado_anterior, estado_nuevo, quien, nota)
                 values ($1, $2, $3, $3, $4, $5)`,
    [org, pedidoId, p.estado, quien, nota ?? `se sacaron ${lineas.length === 1 ? "1 línea" : `${lineas.length} líneas`}`]);
  await marcarEventoCarrito(pedidoId, c);
}

/** Encuentra el cliente del pedido o lo crea. Orden: id dado → identidad en
 *  el canal → CUIT → documento → apodo de ML → mail → nuevo. Si ya existía,
 *  completa los datos que le falten (nunca pisa uno cargado) y suma el dato
 *  crudo. Si vino id_externo, deja enlazada la identidad para la próxima. */
async function clienteDelPedido(c: PoolClient, org: string, canalId: number, e: PedidoEntrada): Promise<number | null> {
  if (e.clienteId) {
    const r = await c.query("select id from cliente where id = $1 and organizacion_id = $2", [e.clienteId, org]);
    if (!r.rowCount) throw new ErrorErp("El cliente no existe.");
    return e.clienteId;
  }
  const d = e.cliente;
  if (!d) return null;
  const cuit = normalizarCuit(d.cuit) ?? (documentoValido(d.documento_numero)?.length === 11 ? normalizarCuit(d.documento_numero) : null);
  const doc = documentoValido(d.documento_numero);
  let id: number | null = null;
  const buscar = async (sql: string, v: unknown[]) => {
    if (id) return;
    const r = await c.query<{ id: string }>(sql, v);
    if (r.rows[0]) id = Number(r.rows[0].id);
  };
  if (d.id_externo) await buscar("select cliente_id id from cliente_identidad where canal_id = $1 and id_externo = $2", [canalId, d.id_externo]);
  if (cuit) await buscar("select id from cliente where organizacion_id = $1 and regexp_replace(coalesce(cuit, ''), '\\D', '', 'g') = regexp_replace($2, '\\D', '', 'g') order by id limit 1", [org, cuit]);
  if (doc) await buscar("select id from cliente where organizacion_id = $1 and regexp_replace(documento_numero, '\\D', '', 'g') = $2 order by id limit 1", [org, doc]);
  if (d.apodo_ml) await buscar("select id from cliente where organizacion_id = $1 and lower(apodo_ml) = lower($2) order by id limit 1", [org, d.apodo_ml.trim()]);
  if (d.email) await buscar("select id from cliente where organizacion_id = $1 and lower(email) = lower($2) order by id limit 1", [org, d.email.trim()]);

  const limpio = (x?: string | null) => x?.trim() || null;
  const nombre = limpio(d.nombre) || limpio(d.razon_social)
    || [limpio(d.apellido), limpio(d.nombre_pila)].filter(Boolean).join(", ") || limpio(d.email) || limpio(d.apodo_ml)
    || (d.id_externo ? `Cliente ${d.id_externo}` : "");
  // Un documento de 11 números es el CUIT: queda sólo en el CUIT, no también como documento (Fer, 22/10).
  const dni = doc && doc.length !== 11 ? doc : null;
  const valores = [org, nombre || null, d.tipo === "mayorista" ? "mayorista" : null, limpio(d.email), limpio(d.telefono),
    dni ? normalDoc(d.documento_tipo) ?? "DNI" : null, dni, condicionIva(d.condicion_iva),
    limpio(d.razon_social), cuit, limpio(d.apodo_ml), limpio(d.nombre_pila), limpio(d.apellido), limpio(d.telefono_movil),
    JSON.stringify(d.datos_externos ?? {})];
  if (id) {
    await c.query(`
      update cliente set nombre = coalesce(nombre, $2), tipo = coalesce($3, tipo), email = coalesce(email, $4),
             telefono = coalesce(telefono, $5, case when whatsapp_normal($14) is null then $14 end),
             documento_tipo = coalesce(documento_tipo, $6), documento_numero = coalesce(documento_numero, $7),
             condicion_iva = coalesce(condicion_iva, $8), razon_social = coalesce(razon_social, $9), cuit = coalesce(cuit, $10),
             apodo_ml = coalesce(apodo_ml, $11), nombre_pila = coalesce(nombre_pila, $12), apellido = coalesce(apellido, $13),
             -- El celular es el WhatsApp (Fer, 22/10); si no parece un celular, va al teléfono.
             whatsapp = coalesce(whatsapp, whatsapp_normal($14)), datos_externos = datos_externos || $15::jsonb
       where id = $16 and organizacion_id = $1`, [...valores, id]);
  } else {
    if (!nombre) throw new ErrorErp("El cliente necesita al menos un nombre, un mail o su id en el canal.");
    const r = await c.query<{ id: string }>(`
      insert into cliente (organizacion_id, nombre, tipo, email, telefono, documento_tipo, documento_numero, condicion_iva,
                           razon_social, cuit, apodo_ml, nombre_pila, apellido, whatsapp, datos_externos)
      values ($1, $2, coalesce($3, 'consumidor_final'), $4, coalesce($5, case when whatsapp_normal($14) is null then $14 end), $6, $7, $8, $9, $10, $11, $12, $13,
              whatsapp_normal($14), $15::jsonb) returning id`, valores);
    id = Number(r.rows[0].id);
  }
  for (const [etiqueta, x] of [["Fiscal", d.direccion], ["Envío", d.direccion_envio]] as const) {
    if (!x || !Object.values(x).some((v) => v != null && v !== "")) continue;
    // No repite una dirección que ya tiene (mismo id en el canal, o misma calle, número y localidad).
    await c.query(`
      insert into cliente_direccion (organizacion_id, cliente_id, etiqueta, calle, numero, piso_depto, localidad, provincia, provincia_codigo,
                                     codigo_postal, pais, receptor, receptor_telefono, referencia, latitud, longitud, id_externo, principal)
      select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, coalesce($11, 'AR'), $12, $13, $14, $15, $16, $17,
             not exists (select 1 from cliente_direccion where cliente_id = $2)
       where not exists (select 1 from cliente_direccion where cliente_id = $2
                           and (($17::text is not null and id_externo = $17)
                                or (lower(coalesce(calle, '')) = lower(coalesce($4, '')) and coalesce(numero, '') = coalesce($5, '')
                                    and lower(coalesce(localidad, '')) = lower(coalesce($7, '')))))`,
      [org, id, etiqueta, x.calle ?? null, x.numero ?? null, x.piso_depto ?? null, x.localidad ?? null, x.provincia ?? null,
        x.provincia_codigo ?? null, x.codigo_postal ?? null, x.pais ?? null, x.receptor ?? null, x.receptor_telefono ?? null,
        x.referencia ?? null, x.latitud ?? null, x.longitud ?? null, x.id_externo != null ? String(x.id_externo) : null]);
  }
  if (d.id_externo) {
    await c.query(`insert into cliente_identidad (organizacion_id, cliente_id, canal_id, id_externo) values ($1, $2, $3, $4)
                   on conflict (canal_id, id_externo) do nothing`, [org, id, canalId, d.id_externo]);
  }
  return id;
}

const DOCS = ["DNI", "CUIT", "CUIL", "PASAPORTE", "OTRO"];
const normalDoc = (x?: string | null) => {
  const t = x?.trim().toUpperCase();
  return t ? (DOCS.includes(t) ? t : "OTRO") : null;
};
// ── Leer ─────────────────────────────────────────────────

/** Un pedido completo (para el detalle y para GET /api/pedidos/:id). */
export async function pedidoCompleto(org: string, pedidoId: number) {
  const pedido = await una<Record<string, unknown>>(`
    select p.id::int, p.id_externo, p.fecha, p.estado, p.moneda, p.total_ars::float, p.total_usd::float, p.medio_pago,
           ${sqlEstadoPago("p")} estado_pago, p.envio, p.notas, p.afecta_stock, p.canal_id::int, ca.nombre canal, p.cliente_id::int,
           cl.nombre cliente, cl.email cliente_email, cl.documento_tipo, cl.documento_numero,
           p.deposito_id::int, d.nombre deposito
      from pedido p join canal ca on ca.id = p.canal_id
      left join cliente cl on cl.id = p.cliente_id left join deposito d on d.id = p.deposito_id
     where p.id = $1 and p.organizacion_id = $2`, [pedidoId, org]);
  if (!pedido) return null;
  const lineas = await consulta(`
    select id::int, variacion_id::int, sku, titulo, cantidad, precio_lista_ars::float, precio_lista_usd::float,
           descuento_pct::float, precio_unit_ars::float, precio_unit_usd::float, datos_externos #>> '{ml,order_id}' orden_ml, garantia
      from pedido_linea where pedido_id = $1 order by orden, id`, [pedidoId]);
  const historial = await consulta(`
    select h.estado_anterior, h.estado_nuevo, h.quien, coalesce(u.nombre, h.quien) quien_nombre, h.nota, h.fecha
      from pedido_estado_historial h left join usuarios u on u.id = h.quien
     where h.pedido_id = $1 order by h.fecha, h.id`, [pedidoId]);
  return { ...pedido, lineas, historial };
}
