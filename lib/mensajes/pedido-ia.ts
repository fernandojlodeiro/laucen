// El pedido que carga la IA de los mensajes (Fer, 22/12): cuando un cliente quiere comprar por WhatsApp, la IA le
// ofrece cargarle el pedido sin que tenga que pasar por la web. Se arma con la MISMA cuenta y el MISMO cierre que la
// tienda web (cotizar/resumir y comprar, lib/tienda/): precios, reglas comerciales, descuento del medio de pago,
// envío (Andreani, envío gratis desde…), reserva del stock, avisos y página del pedido.
// Sólo dos formas de pago (Fer, 22/12):
//   · transferencia: con retiro en el local o con envío;
//   · efectivo: sólo retirando en el local.
// Tarjeta de débito o crédito, Mercado Pago o cuenta corriente: no; al cliente se le manda la web.

import { consulta, una, motivoErp } from "@/lib/erp/base";
import { formatear } from "@/lib/moneda";
import type { Tienda } from "@/lib/tienda/tienda";
import type { Chat } from "@/lib/mensajes/chats";
import type { LineaCarrito } from "@/lib/tienda/cotizar";
import { comprar, type DatosCompra } from "@/lib/tienda/checkout";
import { mediosActivos } from "@/lib/tienda/medios";
import { metodosEnvio, resumir, type MetodoEnvio } from "@/app/tienda/[slug]/resumen";
import { urlTienda } from "@/lib/tienda/dominios-tienda";
import { sucursalesAndreani } from "@/lib/andreani/envios";
import { sucursalesOca } from "@/lib/oca/envios";

const MAX_ITEMS = 30;
export type FormaPagoIa = "transferencia" | "efectivo";
const AVISO_WEB = "Con tarjeta de débito o crédito o con Mercado Pago no se carga por acá: mandale el link del producto en la tienda para que compre ahí.";

/** ¿Se puede con esta forma de pago y esta entrega? (Fer, 22/12: efectivo sólo retirando; con envío, sólo transferencia.) Pura. */
export function formaPermitida(forma: string, tipoEnvio: string): string | null {
  if (forma !== "transferencia" && forma !== "efectivo") return AVISO_WEB;
  if (forma === "efectivo" && tipoEnvio !== "retiro") return "En efectivo es sólo retirando en el local. Con envío, el pago es por transferencia.";
  return null;
}

/** El medio de la tienda que corresponde: transferencia, o efectivo si la tienda lo tiene aparte (si no, el de
 *  transferencia, que es el que dice «Transferencia o efectivo»). */
async function medioDe(t: Tienda, forma: FormaPagoIa): Promise<"transferencia" | "efectivo" | null> {
  const tipos = new Set((await mediosActivos(t)).map((m) => m.tipo));
  if (forma === "efectivo" && tipos.has("efectivo")) return "efectivo";
  return tipos.has("transferencia") ? "transferencia" : null;
}

/** Los productos del pedido (número de producto y, si tiene varias, el SKU de la variante) → variaciones de la tienda. */
async function carritoDe(org: string, t: Tienda, e: Record<string, unknown>): Promise<LineaCarrito[] | string> {
  const items = (Array.isArray(e.items) ? e.items : []) as { producto?: unknown; sku?: unknown; cantidad?: unknown }[];
  if (!items.length) return "Faltan los productos del pedido.";
  if (items.length > MAX_ITEMS) return `Son demasiados productos: hasta ${MAX_ITEMS} por pedido.`;
  const carrito: LineaCarrito[] = [];
  for (const it of items) {
    const producto = Number(it.producto);
    const cantidad = Math.trunc(Number(it.cantidad));
    if (!Number.isInteger(producto) || cantidad < 1 || cantidad > 10000) return "Algún producto no tiene número o cantidad válidos.";
    const vars = await consulta<{ id: number; sku: string }>(`
      select v.id::int, v.sku from variacion v join producto p on p.id = v.producto_id
       where p.organizacion_id = $1 and p.id = $2 and p.estado = 'activo' and v.estado = 'activa' order by v.orden, v.id`, [org, producto]);
    if (!vars.length) return `El producto ${producto} no está a la venta en la tienda.`;
    const sku = String(it.sku ?? "").trim();
    const v = sku ? vars.find((x) => x.sku.toLowerCase() === sku.toLowerCase()) : vars.length === 1 ? vars[0] : null;
    if (!v) return sku ? `El producto ${producto} no tiene la variante ${sku}: mirala con ver_producto.`
      : `El producto ${producto} tiene varias variantes (${vars.map((x) => x.sku).join(", ")}): preguntale cuál quiere y pasá el SKU.`;
    carrito.push({ variacionId: v.id, cantidad });
  }
  return carrito;
}

const texto = (e: Record<string, unknown>, k: string, max = 150) => String(e[k] ?? "").trim().slice(0, max) || null;
const tipoDe = (m: MetodoEnvio) => (m.tipo === "retiro" ? "retiro en el local" : m.tipo.endsWith("_sucursal") ? "a sucursal (lo retira en la sucursal)" : m.tipo === "a_convenir" ? "a convenir" : "a domicilio");

/** Cotiza como el checkout de la web: el total con el descuento de la forma de pago y el costo de cada forma de entrega
 *  (con el código postal, para Andreani u OCA). Con una entrega a sucursal y el código postal, las sucursales. */
export async function cotizarPedidoIa(org: string, t: Tienda, e: Record<string, unknown>): Promise<string> {
  const carrito = await carritoDe(org, t, e);
  if (typeof carrito === "string") return carrito;
  const forma = String(e.forma_de_pago ?? "transferencia");
  const aviso = formaPermitida(forma, "retiro");
  if (aviso) return aviso;
  const medio = await medioDe(t, forma as FormaPagoIa);
  if (!medio) return "La tienda no tiene transferencia como forma de pago: no se puede cargar el pedido por acá. Mandale el link del producto.";
  const metodos = (await metodosEnvio(t)).filter((m) => m.disponible);
  const cp = texto(e, "codigo_postal", 10);
  const elegido = metodos.find((m) => m.id === Number(e.entrega));
  let r;
  try {
    r = await resumir(t, carrito, { metodoEnvioId: elegido?.id ?? null, medio, provincia: texto(e, "provincia", 60), codigoPostal: cp }, metodos);
  } catch (err) {
    return `No se pudo cotizar: ${motivoErp(err)}`;
  }
  const f = (x: number) => formatear(x, t.moneda);
  const productos = r.total - (elegido && r.envio ? r.envio.costo : 0);
  const salida = [
    `Pagando con ${forma}:`,
    ...r.lineas.map((l) => `- ${l.cantidad} × ${l.titulo}: ${f(l.subtotal)}`),
    ...r.descuentos.filter((d) => d.importe).map((d) => `- ${d.nombre}: −${f(d.importe)}`),
    `Productos: ${f(productos)}`,
    r.sinStock.length ? `NO ALCANZA EL STOCK: ${r.sinStock.join("; ")}. Ofrecé lo que hay.` : "",
    "Formas de entrega (el número va en «entrega»):",
    ...metodos.map((m) => {
      const c = r.costos[m.id];
      const costo = !c ? "no se pudo calcular" : c.sinCp ? "falta el código postal para calcularlo" : c.aConvenir ? "a convenir" : c.costo === 0 ? (m.tipo === "retiro" ? "sin cargo" : "GRATIS") : f(c.costo);
      const efectivo = m.tipo === "retiro" ? " (se puede pagar en efectivo o por transferencia)" : " (sólo con transferencia)";
      return `- #${m.id} ${m.nombre} — ${tipoDe(m)}: ${costo}${c?.plazoDias ? `, llega en unos ${c.plazoDias} días hábiles` : ""}${efectivo}`;
    }),
  ];
  if (elegido && r.envio && !r.envio.sinCp) salida.push(`Total con «${elegido.nombre}»: ${f(r.total)}`);
  if (elegido?.tipo.endsWith("_sucursal") && cp) {
    const lista = elegido.tipo === "oca_sucursal" ? await sucursalesOca(cp) : await sucursalesAndreani(cp, org);
    salida.push(lista.length ? `Sucursales para el ${cp} (el código va en «sucursal»): ${lista.slice(0, 8).map((s) => `${s.id} = ${s.nombre}, ${s.direccion}${s.localidad ? `, ${s.localidad}` : ""}`).join("; ")}`
      : `No hay sucursales para el código postal ${cp}: ofrecé el envío a domicilio.`);
  }
  return salida.filter(Boolean).join("\n");
}

/** Carga el pedido con el mismo cierre que la web (comprar) y devuelve el número y el link para que pague. */
export async function crearPedidoIa(org: string, chat: Chat, t: Tienda, e: Record<string, unknown>, o: { soloProponer: boolean }): Promise<string> {
  if (o.soloProponer) return "En una sugerencia no se carga el pedido: escribí el resumen y la persona del equipo lo carga si el cliente confirma.";
  if (e.cliente_confirmo !== true) return "Antes de cargarlo, mostrale el resumen (productos, entrega, forma de pago y total) y esperá que diga que sí.";
  const carrito = await carritoDe(org, t, e);
  if (typeof carrito === "string") return carrito;
  const metodo = (await metodosEnvio(t)).find((m) => m.id === Number(e.entrega) && m.disponible);
  if (!metodo) return "Falta la forma de entrega (el número de cotizar_pedido).";
  const forma = String(e.forma_de_pago ?? "");
  const aviso = formaPermitida(forma, metodo.tipo);
  if (aviso) return aviso;
  const medio = await medioDe(t, forma as FormaPagoIa);
  if (!medio) return "La tienda no tiene transferencia como forma de pago: no se puede cargar por acá. Mandale el link del producto.";

  // Los datos del comprador, como los pide la web: nombre y mail siempre (si es un cliente cargado, el de su ficha).
  const ficha = chat.clienteId ? await una<{ nombre: string; email: string | null }>("select nombre, email from cliente where id = $1 and organizacion_id = $2", [chat.clienteId, org]) : null;
  const nombre = texto(e, "nombre") ?? ficha?.nombre ?? null;
  const email = (texto(e, "email") ?? ficha?.email ?? "").toLowerCase();
  if (!nombre) return "Falta el nombre y apellido de quien compra.";
  if (!/^\S+@\S+\.\S+$/.test(email)) return "Falta un mail válido (ahí le llega el aviso del pedido y la factura).";
  const doc = (texto(e, "dni_o_cuit", 20) ?? "").replace(/\D/g, "");
  const conDireccion = metodo.tipo !== "retiro" && metodo.tipo !== "a_convenir";
  const aSucursal = metodo.tipo.endsWith("_sucursal");
  if (conDireccion) {
    if (!texto(e, "codigo_postal", 10)) return "Falta el código postal.";
    if (!aSucursal && (!texto(e, "calle") || !texto(e, "numero", 20) || !texto(e, "localidad") || !texto(e, "provincia", 60))) return "Para el envío a domicilio faltan datos: calle, número, localidad y provincia.";
    if (aSucursal && !texto(e, "sucursal", 40)) return "Falta la sucursal donde lo retira (las da cotizar_pedido con el código postal).";
  }
  const datos: DatosCompra = {
    carrito,
    cliente: {
      nombre, email, telefono: chat.canal === "whatsapp" ? chat.externo : texto(e, "telefono", 30),
      documento: doc || null, cuit: doc.length === 11 ? doc : null, razon_social: null, condicion_iva: null, fiscal: null,
      facturaPorMail: true, facturaPorWhatsapp: chat.canal === "whatsapp",
    },
    entrega: {
      metodoEnvioId: metodo.id,
      calle: conDireccion ? texto(e, "calle") : null, numero: conDireccion ? texto(e, "numero", 20) : null,
      piso_depto: conDireccion ? texto(e, "piso_depto", 40) : null, localidad: conDireccion ? texto(e, "localidad") : null,
      provincia: conDireccion ? texto(e, "provincia", 60) : null, codigo_postal: conDireccion ? texto(e, "codigo_postal", 10) : null,
      referencia: conDireccion ? texto(e, "referencia", 200) : null, sucursal: aSucursal ? texto(e, "sucursal", 40) : null,
    },
    medio,
    cuotas: 1,
    notas: [`Lo cargó la IA por ${chat.canal === "whatsapp" ? `WhatsApp (${chat.externo})` : chat.canal}; paga con ${forma}.`, texto(e, "notas", 300)].filter(Boolean).join(" "),
  };
  let r;
  try {
    r = await comprar(t, datos, { clienteId: chat.clienteId ?? null });
  } catch (err) {
    return `No se cargó: ${motivoErp(err)}`;
  }
  await consulta("update pedido set datos_externos = jsonb_set(datos_externos, '{tienda,ia}', $2::jsonb) where id = $1",
    [r.pedidoId, JSON.stringify({ chat: chat.id, forma })]).catch(() => null);
  const link = await urlTienda(t, `/pedido/${r.codigo}`);
  return `Listo: pedido #${r.pedidoId} cargado por ${formatear(r.total, t.moneda)} (${forma}, ${metodo.nombre}). Su página, con el detalle y ${forma === "transferencia" ? "los datos para transferir" : "lo que tiene que saber para retirarlo"}: ${link} — pasásela en tu mensaje. Le guardamos los productos por un tiempo: si paga por transferencia, que mande el comprobante por acá.`;
}
