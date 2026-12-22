// Pedidos como lista configurable (lib/listas/tipos.ts): catálogo de campos y
// la consulta con los filtros de la pantalla (la comparten la pantalla y su Excel).

import { verTodo, sqlComprobanteVisible, sqlFrenoCc } from "@/lib/ver-todo";
import { nombreInterno } from "@/lib/arca/nombre";
import { sqlReservaSinPagar } from "@/lib/pedidos/reserva";
import Link from "next/link";
import { Estado, url } from "@/app/componentes/erp";
import { enMoneda, enVista, formatear } from "@/lib/moneda";
import { ESTADOS_PEDIDO, ESTADOS_PAGO, esEstadoPedido, esEstadoPago, sqlPedidoPendiente, sqlEstadoPago } from "@/lib/pedidos";
import { parametroBusqueda, sqlBusqueda, type CampoBusqueda } from "@/lib/busqueda";
import { camposCliente } from "@/app/ventas/clientes/lista";
import { telefonoConAclaracion } from "@/lib/telefono";
import { campoFecha, traducido, type Campo, type Lista, type SP } from "@/lib/listas/tipos";
import { TONO_ESTADO, TONO_PAGO, etiqueta } from "@/app/ventas/formato";
import type { EstadoPedido, EstadoPago } from "@/lib/pedidos";
import { MarcaCarritoEspera } from "@/app/componentes/CarritoEspera";
import { sqlFacturaMlDelPedido, ESTADO_FACTURA_ML } from "@/lib/mercadolibre/facturas";
import { sqlCargosMl, sqlCargosMlUsd } from "@/lib/mercadolibre/facturacion";
import { numeroCbte, nombreTipo } from "@/app/administracion/facturacion/comun";
import { hoyArgentina, rangoDeAtajo } from "@/lib/rango-fechas";
import FotosProducto from "@/app/componentes/FotosProducto";

/** ✓ subida · ⏳ pendiente o preparada · ⚠ con error · ○ falta subirla. */
const ICONO_FACTURA_ML: Record<string, string> = { subida: "✓", ok: "✓", pendiente: "⏳", enviando: "⏳", preparado: "⏳", error: "⚠", descartado: "○", falta: "○" };

const esFecha = (x?: string) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : "");

/** Sin fechas en la dirección: la última semana (Fer, 6/10). "Todas las fechas" viaja como desde=todas. */
export const TODAS_LAS_FECHAS = "todas";

/** Los filtros de la pantalla, leídos de la dirección. */
export function filtrosPedidos(sp: SP) {
  // La última semana sólo de entrada: con un estado elegido (ej. los pendientes de la barra) o un
  // cliente (desde su ficha), sin fechas = todas.
  const sinFechas = sp.desde === undefined && sp.hasta === undefined && !sp.estado && !sp.cliente && sp.reserva !== "1" && sp.seg !== "1" && sp.full !== "1";
  const semana = rangoDeAtajo("7dias", hoyArgentina());
  return {
    // Sin elegir, todos (Fer, 6/10); "pendientes" sigue andando (lo usa el contador de la barra).
    estado: sp.estado === "pendientes" || sp.estado === "retenidas" || esEstadoPedido(sp.estado) ? sp.estado! : "",
    pago: esEstadoPago(sp.pago) ? sp.pago! : "",
    canal: Number(sp.canal) || 0,
    desde: sinFechas ? semana.desde : esFecha(sp.desde),
    hasta: sinFechas ? semana.hasta : esFecha(sp.hasta),
    q: sp.q?.trim() ?? "",
    cliente: Number(sp.cliente) || 0,
    // «Con algo pendiente» y «Incluye canceladas» (Fer, 6/10): de entrada, sin las canceladas.
    conPendiente: sp.pend === "1",
    canceladas: sp.canc === "1",
    // «Reservados sin pagar» (Fer, 7/10; lo usa la fila del tablero): guardan stock y vencen solos.
    reserva: sp.reserva === "1",
    // «Sin pagar, en seguimiento» (Fer, 25/10): los que reciben los avisos automáticos (lib/pedidos/seguimiento.ts).
    seguimiento: sp.seg === "1",
    // «Full» (Fer, 1/11): las ventas que despacha Mercado Libre desde su depósito.
    full: sp.full === "1",
  };
}

/** Los filtros para armar un enlace (los vacíos no van). */
export function filtrosEnlace(sp: SP) {
  const f = filtrosPedidos(sp);
  return {
    ...f, estado: f.estado || null, canal: f.canal || null, cliente: f.cliente || null,
    desde: sp.desde === undefined && sp.hasta === undefined ? null : sp.desde === TODAS_LAS_FECHAS ? TODAS_LAS_FECHAS : f.desde || null,
    hasta: sp.desde === undefined && sp.hasta === undefined ? null : f.hasta || null,
    conPendiente: null, canceladas: null, pend: f.conPendiente ? "1" : null, canc: f.canceladas ? "1" : null,
    reserva: f.reserva ? "1" : null,
    seguimiento: null, seg: f.seguimiento ? "1" : null, full: f.full ? "1" : null,
  };
}

/** «Con algo pendiente»: no llegó al final (entregado, cancelado o devuelto), o le falta cobrarse o facturarse. */
const SQL_ALGO_PENDIENTE = `(p.estado not in ('presupuesto', 'cancelado', 'devuelto') and (p.estado <> 'entregado' or ${sqlEstadoPago("p")} <> 'pagado'
  or not exists (select 1 from comprobante cb where cb.pedido_id = p.id and cb.estado = 'autorizado' and cb.tipo_cbte in (1, 6, 11))))`;

// Los productos del pedido, uno por renglón (Fer, 6/10): cantidad, producto (con su foto) y precio, en
// tres columnas cuyos renglones quedan a la misma altura.
const LINEAS = `(select json_agg(json_build_object('c', l.cantidad, 't', coalesce(titulo_variacion(v.id), l.titulo), 'sku', coalesce(v.sku, l.sku),
    'pid', v.producto_id, 'ars', l.precio_unit_ars, 'usd', l.precio_unit_usd,
    'f', (select array_agg(x.url) from (select pf.url from producto_foto pf where pf.producto_id = v.producto_id order by pf.orden, pf.id limit 6) x))
    order by l.orden, l.id) from pedido_linea l left join variacion v on v.id = l.variacion_id where l.pedido_id = p.id)`;
type LineaLista = { c: number; t: string; sku: string | null; pid: number | null; ars: number; usd: number; f: string[] | null };
// Los datos de los renglones viajan en la columna «cantidades» (las otras dos la usan).
const lineasDe = (f: Record<string, unknown>) => (f.cantidades as LineaLista[] | null) ?? [];
const RENGLON = "h-5 flex items-center whitespace-nowrap";

// La factura del pedido (la última autorizada): su número y el enlace a verla.
const sqlFactura = (ve: boolean) => `(select json_build_object('id', cb.id, 'tipo', cb.tipo_cbte, 'pv', cb.punto_venta, 'n', cb.numero, 'interno', cb.interno, 'pedido', cb.pedido_id) from comprobante cb
    where cb.pedido_id = p.id and cb.estado = 'autorizado' and cb.tipo_cbte in (1, 6, 11) and ${sqlComprobanteVisible(ve)} order by cb.id desc limit 1)`;
type FacturaLista = { id: number; tipo: number; pv: number; n: number | null; interno?: boolean; pedido?: number };
const interna = (x: FacturaLista) => nombreInterno({ tipo_cbte: x.tipo, numero: x.n, pedido_id: x.pedido });
const textoFactura = (x: FacturaLista) => (x.interno ? interna(x) : `${nombreTipo(x.tipo)} ${numeroCbte(x.pv, x.n)}`);
/** En pantalla, corto (Fer, 7/10): la letra y el número, sin "Factura" ni el punto de venta ("B 1234"). */
const facturaCorta = (x: FacturaLista) => (x.interno ? interna(x) : `${nombreTipo(x.tipo).slice(-1)} ${x.n ?? "…"}`);

// Los avisos del seguimiento de un pedido sin pagar (lib/pedidos/seguimiento.ts), en orden, y si el cliente escribió después.
const TIPOS_AVISO = "('recibido', 'pago_incompleto', 'recordatorio', 'ultimo_dia', 'reserva_anulada')";
const SQL_AVISOS = `(select string_agg(case q.tipo when 'recibido' then 'recibido' when 'pago_incompleto' then 'pago sin completar' when 'recordatorio' then 'recordatorio'
    when 'ultimo_dia' then 'último día' else 'reserva anulada' end || ' ' || to_char(q.creado_ts at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI'), ', ' order by q.creado_ts)
  from correo_cola q where q.pedido_id = p.id and q.tipo in ${TIPOS_AVISO}
    and (q.wa_estado = 'enviado' or exists (select 1 from correo_enviado e where e.organizacion_id = q.organizacion_id and e.clave = 'pedido:' || q.pedido_id || ':' || q.tipo and e.salio)))`;
const SQL_CONTESTO = `exists (select 1 from chat ch where ch.organizacion_id = p.organizacion_id and ch.canal = 'whatsapp'
  and (ch.cliente_id = p.cliente_id or ch.externo = cl.whatsapp)
  and ch.ultimo_entrante_ts > (select min(q.creado_ts) from correo_cola q where q.pedido_id = p.id and q.tipo in ${TIPOS_AVISO}))`;
const CARGOS_ML = sqlCargosMl("p");
const CARGOS_ML_USD = sqlCargosMlUsd("p");
const UNIDADES = "coalesce((select sum(l.cantidad) from pedido_linea l where l.pedido_id = p.id), 0)";
const AL_PEDIDO = "hover:underline";

const CAMPOS: Campo[] = [
  { clave: "id", titulo: "Nº", sql: "p.id::int", formato: "entero", celda: (f) => <Link href={`/ventas/pedidos/${f.id}`} className="font-semibold text-[#16577F] hover:underline">{f.id}</Link> },
  // Fecha y hora en que entró (Fer, 3/10).
  { ...campoFecha("fecha", "Fecha", "p.fecha", { hora: true }), celda: (f) => {
    const [d, h] = String(f.fecha ?? "").split(" ");
    return <Link href={`/ventas/pedidos/${f.id}`} className={`${AL_PEDIDO} whitespace-nowrap`}>{d?.split("-").reverse().join("/")} {h}</Link>;
  } },
  campoFecha("fecha_hora", "Fecha y hora", "p.fecha", { hora: true }),
  {
    clave: "canal", titulo: "Canal", sql: "ca.nombre",
    celda: (f, c) => <Link href={url("/ventas/pedidos", { ...filtrosEnlace(c.sp), canal: f.canal_id })} className="hover:text-[#16577F] hover:underline">{f.canal}</Link>,
  },
  {
    clave: "cantidades", titulo: "Cant.", sql: LINEAS, orden: false,
    valor: (f) => lineasDe(f).map((l) => l.c).join(" | ") || null,
    celda: (f) => <div className="text-right tabular-nums">{lineasDe(f).map((l, i) => <div key={i} className={`${RENGLON} justify-end`}>{l.c}</div>)}</div>,
  },
  {
    clave: "productos", titulo: "Producto", sql: "null", orden: false, usa: ["cantidades"], ancho: 50,
    valor: (f) => lineasDe(f).map((l) => `${l.c} × ${l.t}`).join(" | ") || null,
    celda: (f) => <div>{lineasDe(f).map((l, i) => (
      <div key={i} className={`${RENGLON} gap-1.5 max-w-[26rem]`} title={[l.sku, l.t].filter(Boolean).join(" · ")}>
        {l.f?.length ? <FotosProducto fotos={l.f} titulo={l.t} tamano={20} /> : <span className="w-5 shrink-0" />}
        {l.pid ? <Link href={`/catalogo/productos/${l.pid}`} className="truncate hover:text-[#16577F] hover:underline">{l.t}</Link> : <span className="truncate">{l.t}</span>}
      </div>))}</div>,
  },
  {
    clave: "precios", titulo: "Precio", sql: "null", orden: false, usa: ["cantidades"],
    valor: (f) => lineasDe(f).map((l) => formatear(Number(l.ars), "ARS")).join(" | ") || null,
    celda: (f, c) => <div className="text-right tabular-nums">{lineasDe(f).map((l, i) => <div key={i} className={`${RENGLON} justify-end`}>{enVista({ ars: Number(l.ars), usd: Number(l.usd) }, c.moneda)}</div>)}</div>,
  },
  {
    clave: "factura", titulo: "Factura", sql: sqlFactura(true), orden: false,
    valor: (f) => f.factura ? textoFactura(f.factura as FacturaLista) : null,
    celda: (f) => {
      const x = f.factura as FacturaLista | null;
      return x ? <Link href={`/administracion/facturacion/${x.id}`} className="whitespace-nowrap text-[#16577F] hover:underline" title={textoFactura(x)}>{facturaCorta(x)}</Link> : <span className="text-[#5C6B76]">—</span>;
    },
  },
  { clave: "externo", titulo: "Id externo", sql: "p.id_externo", ancho: 18, celda: (f) => f.externo ? <Link href={`/ventas/pedidos/${f.id}`} className={`${AL_PEDIDO} font-mono`}>{f.externo}</Link> : "—" },
  { clave: "cliente", titulo: "Cliente", sql: "cl.nombre", ancho: 28, celda: (f) => f.cliente_id ? <Link href={`/ventas/clientes/${f.cliente_id}`} className="text-[#16577F] hover:underline">{f.cliente}</Link> : "—" },
  { clave: "cliente_doc", titulo: "Documento del cliente", sql: "nullif(concat_ws(' ', cl.documento_tipo, cl.documento_numero), '')", orden: "cl.documento_numero" },
  { clave: "cliente_email", titulo: "Mail del cliente", sql: "cl.email" },
  { clave: "cliente_tel", titulo: "Teléfono del cliente", sql: "cl.telefono", usa: ["cliente_tel_aclaracion"], valor: (f) => telefonoConAclaracion(f.cliente_tel, f.cliente_tel_aclaracion) || null },
  { clave: "cliente_tel_aclaracion", titulo: "Interno / aclaración del teléfono del cliente", sql: "cl.telefono_aclaracion" },
  {
    clave: "estado", titulo: "Estado", sql: "p.estado", valor: traducido("estado", ESTADOS_PEDIDO),
    // Un carrito de ML en espera (10 min desde su último evento) lo dice al lado.
    celda: (f) => <span className="inline-flex flex-wrap gap-1"><Estado texto={etiqueta(ESTADOS_PEDIDO, f.estado)} tono={TONO_ESTADO[f.estado as EstadoPedido] ?? "gris"} /><MarcaCarritoEspera ts={f.espera_ts} />
      {f.freno_cc ? <span className="text-[11px] text-[#C03420] font-semibold" title={`Frenado por la cuenta corriente: ${String(f.freno_cc)}`}>frenado por cuenta corriente</span> : null}
      {/* Sin pagar con stock guardado: hasta cuándo (en rojo si vence hoy o mañana). */}
      {f.reserva_hasta ? <span className={`text-[11px] ${Number(f.reserva_faltan) <= 1 ? "text-[#C03420] font-semibold" : "text-[#5C6B76]"}`} title="Stock reservado sin pagar: al terminar ese día se cancela solo">reserva hasta {String(f.reserva_hasta)}</span> : null}
      {/* Los avisos automáticos que se le mandaron al cliente y si contestó por WhatsApp después. */}
      {f.avisos ? <span className="text-[11px] text-[#5C6B76]">avisos: {String(f.avisos)}{f.contesto ? <b className="text-[#1F6E4A]"> · contestó</b> : null}</span> : null}</span>,
  },
  {
    // «A cobrar» (efectivo al retirar): los viejos con pago pendiente en efectivo también.
    clave: "pago", titulo: "Pago", sql: sqlEstadoPago("p"), valor: traducido("pago", ESTADOS_PAGO),
    // Un tilde verde si está pago; si no, una X roja (Fer, 6/10). El estado, al pasar el mouse.
    celda: (f) => f.pago === "pagado"
      ? <span className="font-bold text-[#167655]" title="Pagado" aria-label="Pagado">✓</span>
      : <span className="font-bold text-[#C03420]" title={etiqueta(ESTADOS_PAGO, f.pago)} aria-label={etiqueta(ESTADOS_PAGO, f.pago)}>✗</span>,
  },
  { clave: "pago_texto", titulo: "Estado del pago", sql: sqlEstadoPago("p"), valor: traducido("pago_texto", ESTADOS_PAGO),
    celda: (f) => <Estado texto={etiqueta(ESTADOS_PAGO, f.pago_texto)} tono={TONO_PAGO[f.pago_texto as EstadoPago] ?? "gris"} /> },
  { clave: "medio_pago", titulo: "Medio de pago", sql: "p.medio_pago" },
  {
    clave: "total", titulo: "Total", sql: "p.total_ars::float", orden: "p.total_ars", formato: "pesos", usa: ["total_usd"],
    // Hecho en dólares (Fer, 7/10): se ve en la moneda que se mira, con la marca de en qué moneda se armó.
    celda: (f, c) => <span className="whitespace-nowrap">{enVista({ ars: f.total, usd: f.total_usd }, c.moneda)}{f.moneda_pedido === "USD" && <span className="ml-1 text-[10px] font-semibold text-[#167655]" title="Hecho en dólares">US$</span>}</span>,
  },
  { clave: "moneda", titulo: "Moneda en que se hizo", sql: "case p.moneda when 'USD' then 'Dólares' else 'Pesos' end", orden: "p.moneda" },
  { clave: "total_usd", titulo: "Total US$", sql: "p.total_usd::float", orden: "p.total_usd", formato: "usd" },
  { clave: "envio_ars", titulo: "Costo de envío", sql: "p.costo_envio_ars::float", sqlUsd: "(p.costo_envio_ars / nullif(p.tc_dia, 0))::float", orden: "p.costo_envio_ars", formato: "pesos" },
  { clave: "comision", titulo: "Comisión del canal", sql: "p.comision_ars::float", sqlUsd: "(p.comision_ars / nullif(p.tc_dia, 0))::float", orden: "p.comision_ars", formato: "pesos" },
  // De la facturación de ML (lib/mercadolibre/facturacion.ts): comisión, envío, cargo fijo… sin los impuestos.
  { clave: "cargos_ml", titulo: "Cargos ML", sql: `${CARGOS_ML}::float`, sqlUsd: `${CARGOS_ML_USD}::float`, orden: CARGOS_ML, formato: "pesos" },
  {
    clave: "neto_ml", titulo: "Neto ML", sql: `(p.total_ars - ${CARGOS_ML})::float`, sqlUsd: `(p.total_usd - ${CARGOS_ML_USD})::float`, orden: `(p.total_ars - ${CARGOS_ML})`, formato: "pesos",
    celda: (f, c) => f.neto_ml == null ? <span className="text-[#5C6B76]" title="Todavía no hay cargos de la facturación de ML para esta venta">—</span>
      : <Link href={`/ventas/pedidos/${f.id}`} className={AL_PEDIDO}>{c.moneda === "USD" && f.neto_ml__usd != null ? formatear(Number(f.neto_ml__usd), "USD") : enMoneda(Number(f.neto_ml), c.moneda, c.tc ?? null)}</Link>,
  },
  {
    clave: "unidades", titulo: "Unidades", sql: `${UNIDADES}::int`, orden: UNIDADES, formato: "entero",
    celda: (f) => <Link href={`/ventas/pedidos/${f.id}`} className={AL_PEDIDO}>{f.unidades}</Link>,
  },
  { clave: "lineas", titulo: "Líneas", sql: "(select count(*) from pedido_linea l where l.pedido_id = p.id)::int", formato: "entero" },
  { clave: "seguimiento", titulo: "Código de seguimiento", sql: "p.codigo_seguimiento" },
  { clave: "notas", titulo: "Notas", sql: "p.notas", orden: false, ancho: 40 },
  {
    clave: "factura_ml", titulo: "Factura en ML", sql: sqlFacturaMlDelPedido("p"), ancho: 18,
    valor: (f) => f.factura_ml ? ESTADO_FACTURA_ML[f.factura_ml]?.texto ?? f.factura_ml : null,
    celda: (f) => {
      if (!f.factura_ml) return <span className="text-[#5C6B76]">—</span>;
      const e = ESTADO_FACTURA_ML[f.factura_ml] ?? ESTADO_FACTURA_ML.falta;
      return <Link href={`/ventas/pedidos/${f.id}`} title={e.texto} aria-label={e.texto}><Estado texto={`${ICONO_FACTURA_ML[f.factura_ml] ?? "○"} ${f.factura_ml === "subida" || f.factura_ml === "ok" ? "Subida" : f.factura_ml === "error" ? "Error" : f.factura_ml === "falta" || f.factura_ml === "descartado" ? "Falta" : "Pendiente"}`} tono={e.tono} /></Link>;
    },
  },
];

/** Dónde busca el buscador: los campos de texto del pedido y los de su cliente. */
const BUSCA_EN: CampoBusqueda[] = [
  "p.id::text", "p.id_externo", "p.medio_pago", "p.codigo_seguimiento", "p.notas", "ca.nombre", ...camposCliente("cl"),
  // Todo lo que se ve en la pantalla (Fer, 6/10): los productos, el estado y la factura.
  { de: "select 1 from pedido_linea l left join variacion v on v.id = l.variacion_id where l.pedido_id = p.id", campos: ["l.titulo", "l.sku", "v.sku", "titulo_variacion(v.id)"] },
  `(case p.estado ${Object.entries(ESTADOS_PEDIDO).map(([k, v]) => `when '${k}' then '${v}'`).join(" ")} end)`,
  { de: "select 1 from comprobante cb where cb.pedido_id = p.id and cb.estado = 'autorizado' and not cb.interno", campos: ["lpad(cb.punto_venta::text, 5, '0') || '-' || lpad(cb.numero::text, 8, '0')", "cb.numero::text"] },
];

export const LISTA_PEDIDOS: Lista = {
  pantalla: "pedidos",
  titulo: "Pedidos",
  ruta: "/ventas/pedidos",
  permiso: "pedidos_ver",
  vistas: true,
  porDefecto: "fecha",
  // La columna de la factura muestra los «Pedido FC» sólo a quien tiene «Ver todo».
  campos: async () => { const ve = await verTodo(); return CAMPOS.map((c) => (c.clave === "factura" ? { ...c, sql: sqlFactura(ve) } : c)); },
  // Nº, fecha, cliente, lo que compró (cantidad, producto, precio), total, canal, estado, pago y factura (Fer, 6/10).
  enPantalla: ["id", "fecha", "cliente", "cantidades", "productos", "precios", "total", "canal", "estado", "pago", "factura"],
  siempre: `p.id::int id, p.canal_id::int canal_id, p.cliente_id::int cliente_id, p.carrito_ultimo_evento_ts espera_ts, p.moneda moneda_pedido,
    case when ${sqlReservaSinPagar("p")} then to_char(p.reserva_hasta, 'DD/MM') end reserva_hasta,
    case when ${sqlReservaSinPagar("p")} then (p.reserva_hasta - (now() at time zone 'America/Argentina/Buenos_Aires')::date)::int end reserva_faltan,
    case when p.estado_pago = 'a_convenir' then ${sqlFrenoCc(false, "p.id")} end freno_cc,
    ${SQL_AVISOS} avisos, ${SQL_CONTESTO} contesto`,
  consulta: async (ctx, sp) => {
    const f = filtrosPedidos(sp);
    const valores: unknown[] = [ctx.org];
    const donde = ["p.organizacion_id = $1"];
    const agregar = (cond: (p: string) => string, v: unknown) => { valores.push(v); donde.push(cond(`$${valores.length}`)); };
    // Pendientes: nuevos y pagados, y los «A cobrar» que todavía no se entregaron.
    if (f.estado === "pendientes") donde.push(sqlPedidoPendiente("p"));
    // Factura retenida por la revisión antes de facturar (lib/facturacion/revision.ts; contador «Facturas»).
    else if (f.estado === "retenidas") donde.push("p.factura_retenida is not null");
    else if (f.estado) agregar((p) => `p.estado = ${p}`, f.estado);
    if (f.conPendiente) donde.push(SQL_ALGO_PENDIENTE);
    if (f.reserva) donde.push(sqlReservaSinPagar("p"));
    if (f.seguimiento) donde.push("p.estado = 'nuevo' and pedido_en_seguimiento(p.id)");
    if (f.full) donde.push("exists (select 1 from envio en where en.pedido_id = p.id and en.logistica = 'fulfillment')");
    // Sin las canceladas, salvo que se tilde «Incluye canceladas» o se elija ese estado.
    if (!f.canceladas && f.estado !== "cancelado") donde.push("p.estado <> 'cancelado'");
    if (f.pago) agregar((p) => `${sqlEstadoPago("p")} = ${p}`, f.pago);
    if (f.canal) agregar((p) => `p.canal_id = ${p}`, f.canal);
    if (f.cliente) agregar((p) => `p.cliente_id = ${p}`, f.cliente);
    // Las fechas se cortan en el día argentino.
    if (f.desde) agregar((p) => `p.fecha >= (${p}::date)::timestamp at time zone 'America/Argentina/Buenos_Aires'`, f.desde);
    if (f.hasta) agregar((p) => `p.fecha < (${p}::date + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'`, f.hasta);
    if (f.q) agregar((p) => sqlBusqueda(p, BUSCA_EN), parametroBusqueda(f.q));
    // Buscar un pedido por su número (el nuestro, "#42", o el de Mercado Libre) lo trae aunque
    // los filtros (estado, pago, cuenta, fechas) no lo dejarían ver (Fer, 6/10).
    const numero = f.q.replace(/^(#|p|pedido)\s*/i, "").trim();
    let condicion = donde.join(" and ");
    if (/^\d{1,20}$/.test(numero)) {
      valores.push(numero);
      condicion = `p.organizacion_id = $1 and ((${donde.slice(1).join(" and ")}) or p.id::text = $${valores.length} or p.id_externo = $${valores.length})`;
    }
    return {
      desde: "pedido p join canal ca on ca.id = p.canal_id left join cliente cl on cl.id = p.cliente_id",
      donde: condicion,
      valores,
      // Los pendientes, del más viejo al más nuevo (se preparan en orden de llegada).
      // Los reservados, del que vence antes al último.
      orden: f.estado === "pendientes" ? "p.fecha, p.id" : f.reserva || f.seguimiento ? "coalesce(p.reserva_vence_ts::date, p.reserva_hasta), p.id" : "p.fecha desc, p.id desc",
    };
  },
};
