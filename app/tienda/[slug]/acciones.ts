"use server";

// Acciones de la tienda pública: carrito, checkout, pagos y cuenta del
// comprador. Toda la lógica de negocio está en lib/tienda/*; acá se lee el
// formulario, se verifica contra la tienda (organización y canal) y se vuelve.

import { controlarBot } from "@/lib/tienda/antibot";
import { sucursalesOca } from "@/lib/oca/envios";
import { sucursalesAndreani } from "@/lib/andreani/envios";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { COOKIE_EVENTOS, etiquetasDelHost, idCatalogo, type Evento } from "@/lib/tienda/publicidad";
import { redirect } from "next/navigation";
import { una, consulta, ErrorErp, motivoErp } from "@/lib/erp/base";
import { atribucionDe } from "@/lib/publicidad/atribucion";
import { registrarEvento, unirVisitante, visitaActual } from "@/lib/tienda/visitantes";
import { intentar, texto, id } from "@/lib/erp/acciones";
import { leerCarrito, sumarAlCarrito, fijarCantidad, vaciarCarrito } from "@/lib/tienda/carrito";
import { comprar, cobrarConPayway, mediosActivos, type DatosCompra } from "@/lib/tienda/checkout";
import { cuentaActual, crearCuentaDesdePedido, ingresar, cerrarSesion, pedirRegistro, pedirRecuperacion, cambiarClave } from "@/lib/tienda/cuentas";
import { MARCAS_PAYWAY } from "@/lib/tienda/pagos/payway";
import { rutaTienda, type Tienda } from "@/lib/tienda/tienda";
import { abierta, cargarTienda } from "./catalogo";
import { preferenciaNueva } from "./pagos";
import { cambiarFormaDePago } from "@/lib/tienda/cambiar-medio";
import { metodosEnvio, resumir, type Eleccion, type Resumen } from "./resumen";
import { sinDireccion, CONDICIONES_IVA } from "./comun";
import { esASucursal } from "@/app/config/envios/comun";

async function tiendaDe(fd: FormData | string): Promise<Tienda> {
  return cargarTienda(typeof fd === "string" ? fd : String(fd.get("slug") ?? ""));
}

const refrescar = (t: Tienda) => revalidatePath(rutaTienda(t), "layout");

/** Variación vendible en esta tienda: de la organización, activa, con producto activo y precio en la lista. */
async function vendible(t: Tienda, variacionId: number) {
  if (!t.listaId || !variacionId) return null;
  return una<{ disponible: number; sku: string | null; titulo: string; venta: string }>(`
    select greatest(stock_disponible_canal($1, v.id, $3), 0)::int disponible, v.sku, titulo_variacion(v.id) titulo,
           case when $5 = 'USD' then pr.venta_usd else pr.venta_ars end venta
      from variacion v join producto p on p.id = v.producto_id
      cross join lateral (select * from precio_de($1, v.id, $4)) pr
     where v.id = $2 and v.organizacion_id = $1 and v.estado = 'activa' and p.estado = 'activo'
       and coalesce(case when $5 = 'USD' then pr.venta_usd else pr.venta_ars end, 0) > 0`,
    [t.organizacionId, variacionId, t.canalId, t.listaId, t.moneda]);
}

/** Deja un evento de publicidad para la página siguiente (cookie que lee EventosDeNavegacion), si el
 *  dominio mide alguna plataforma. */
async function anotarEvento(e: Evento) {
  if (!(await etiquetasDelHost((await headers()).get("host")))) return;
  (await cookies()).set(COOKIE_EVENTOS, JSON.stringify([e]), { path: "/", maxAge: 300, sameSite: "lax", secure: true, httpOnly: false });
}

// ── Carrito ──────────────────────────────────────────────
export async function agregarAlCarrito(fd: FormData) {
  const t = await tiendaDe(fd);
  const variacionId = id(fd, "variacion");
  const volver = `${rutaTienda(t, `/producto/${id(fd, "producto")}`)}?v=${variacionId}`;
  await intentar(volver, async () => {
    if (!abierta(t)) throw new ErrorErp("La tienda no está tomando pedidos en este momento.");
    const cantidad = Math.min(999, Math.max(1, Math.trunc(Number(fd.get("cantidad"))) || 1));
    const v = await vendible(t, variacionId);
    if (!v) throw new ErrorErp("Ese producto no está disponible.");
    const ya = (await leerCarrito(t.slug)).find((l) => l.variacionId === variacionId)?.cantidad ?? 0;
    if (v.disponible <= 0) throw new ErrorErp("Ese producto está sin stock.");
    if (ya + cantidad > v.disponible) {
      throw new ErrorErp(v.disponible === 1 ? "Queda 1 sola unidad." : `Quedan ${v.disponible} unidades${ya ? ` y ya tenés ${ya} en el carrito` : ""}.`);
    }
    await sumarAlCarrito(t.slug, variacionId, cantidad);
    await registrarEvento(t.organizacionId, "carrito", { productoId: id(fd, "producto") });
    await anotarEvento({ tipo: "carrito", moneda: t.moneda, valor: Math.round(Number(v.venta) * cantidad * 100) / 100,
      items: [{ id: idCatalogo(v.sku, variacionId), nombre: v.titulo, precio: Number(v.venta), cantidad }] });
    refrescar(t);
    // "Comprar ahora" va directo a finalizar la compra; "Agregar al carrito", al carrito.
    return { ir: rutaTienda(t, fd.get("ir") === "checkout" ? "/checkout" : "/carrito") };
  });
}

/** «Agregar al carrito» desde un listado (búsqueda, categoría; Fer, 14/12): suma sin salir de la pantalla y devuelve
 *  cuántas unidades quedan en el carrito (el encabezado se vuelve a dibujar solo). Las mismas reglas que en la ficha. */
export async function agregarDesdeListado(slug: string, productoId: number, variacionId: number, cantidadPedida: number):
  Promise<{ ok: true; unidades: number; cantidad: number } | { error: string }> {
  try {
    const t = await tiendaDe(slug);
    if (!abierta(t)) throw new ErrorErp("La tienda no está tomando pedidos en este momento.");
    const cantidad = Math.min(999, Math.max(1, Math.trunc(Number(cantidadPedida)) || 1));
    const v = await vendible(t, variacionId);
    const delProducto = v && await una("select 1 from variacion where id = $1 and producto_id = $2", [variacionId, productoId]);
    if (!v || !delProducto) throw new ErrorErp("Ese producto no está disponible.");
    const carrito = await leerCarrito(t.slug);
    const ya = carrito.find((l) => l.variacionId === variacionId)?.cantidad ?? 0;
    if (v.disponible <= 0) throw new ErrorErp("Ese producto está sin stock.");
    if (ya + cantidad > v.disponible) {
      throw new ErrorErp(v.disponible === 1 ? "Queda 1 sola unidad." : `Quedan ${v.disponible} unidades${ya ? ` y ya tenés ${ya} en el carrito` : ""}.`);
    }
    await sumarAlCarrito(t.slug, variacionId, cantidad);
    await registrarEvento(t.organizacionId, "carrito", { productoId });
    await anotarEvento({ tipo: "carrito", moneda: t.moneda, valor: Math.round(Number(v.venta) * cantidad * 100) / 100,
      items: [{ id: idCatalogo(v.sku, variacionId), nombre: v.titulo, precio: Number(v.venta), cantidad }] });
    refrescar(t);
    return { ok: true, unidades: carrito.reduce((n, l) => n + l.cantidad, 0) + cantidad, cantidad };
  } catch (e) {
    return { error: motivoErp(e) };
  }
}

/** "Comprar ahora": lo mismo que agregar al carrito, pero sigue al checkout. */
export async function comprarAhora(fd: FormData) {
  fd.set("ir", "checkout");
  await agregarAlCarrito(fd);
}

/** El código postal del "Enviar a …" del encabezado (cookie de la tienda, un año). */
export async function guardarCodigoPostal(fd: FormData) {
  const t = await tiendaDe(fd);
  const cp = String(fd.get("cp") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  const c = await cookies();
  if (cp.length >= 4) c.set(`cp_${t.slug}`, cp, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365, secure: true });
  else c.delete(`cp_${t.slug}`);
  refrescar(t);
}

/** + / − / Eliminar del carrito: sin navegar (sólo se vuelve a dibujar el carrito), así la pantalla no
 *  salta (Fer, 25/10: con cada + se iba al pie y volvía). Si falla, vuelve con el error. */
export async function cambiarCantidad(fd: FormData) {
  const t = await tiendaDe(fd);
  try {
    const cantidad = Math.min(999, Math.max(0, Math.trunc(Number(fd.get("cantidad"))) || 0));
    await fijarCantidad(t.slug, id(fd, "variacion"), cantidad);
    refrescar(t);
  } catch (e) {
    redirect(`${rutaTienda(t, "/carrito")}?error=${encodeURIComponent(motivoErp(e))}`);
  }
}

// ── Checkout ─────────────────────────────────────────────
/** Recotiza el resumen del checkout al cambiar envío, medio o provincia. */
export async function cotizarAccion(slug: string, e: Eleccion): Promise<{ resumen: Resumen } | { error: string }> {
  try {
    const t = await tiendaDe(slug);
    const carrito = await leerCarrito(t.slug);
    const medio = typeof e.medio === "string" ? e.medio.slice(0, 30) : null;
    const provincia = typeof e.provincia === "string" ? e.provincia.slice(0, 60) : null;
    const metodoEnvioId = Number.isInteger(e.metodoEnvioId) ? e.metodoEnvioId : null;
    const codigoPostal = typeof e.codigoPostal === "string" ? e.codigoPostal.slice(0, 10) : null;
    const cuotas = Math.min(24, Math.max(1, Math.trunc(Number(e.cuotas)) || 1));
    return { resumen: await resumir(t, carrito, { medio, provincia, metodoEnvioId, codigoPostal, cuotas }) };
  } catch (err) {
    return { error: motivoErp(err) };
  }
}

/** Las sucursales de ese código postal donde se retira (para "OCA a sucursal" y "Andreani a sucursal"). */
export async function sucursalesAccion(slug: string, cp: string, tipo: string): Promise<{ id: string; texto: string }[]> {
  try {
    const t = await tiendaDe(slug);
    const c = String(cp ?? "").slice(0, 10);
    const lista = tipo === "andreani_sucursal" ? await sucursalesAndreani(c, t.organizacionId) : await sucursalesOca(c, t.organizacionId);
    return lista.map((x) => ({ id: x.id, texto: [x.nombre, [x.direccion, x.localidad].filter(Boolean).join(", ")].filter(Boolean).join(" — ") }));
  } catch {
    return [];
  }
}

const MEDIOS = ["mercadopago", "payway", "payway_debito", "transferencia", "efectivo", "cuenta_corriente"] as const;

/** Confirma la compra: crea el pedido (comprar), vacía el carrito y dice a dónde seguir. */
export async function confirmarCompra(fd: FormData): Promise<{ ir: string } | { error: string }> {
  try {
    const t = await tiendaDe(fd);
    await controlarBot(t, "checkout", fd);
    const carrito = await leerCarrito(t.slug);
    const cuenta = await cuentaActual(t);
    const medio = MEDIOS.find((m) => m === fd.get("medio"));
    if (!medio) throw new ErrorErp("Elegí un medio de pago.");
    if (medio === "cuenta_corriente" && !cuenta?.cuentaCorriente) throw new ErrorErp("La cuenta corriente es sólo para clientes habilitados.");
    if (!(await mediosActivos(t)).some((m) => m.tipo === medio)) throw new ErrorErp("Ese medio de pago no está disponible. Elegí otro.");
    const metodoId = id(fd, "metodo_envio");
    const metodo = (await metodosEnvio(t)).find((m) => m.id === metodoId && m.disponible);
    if (!metodo) throw new ErrorErp("Elegí cómo lo recibís.");
    const doc = (texto(fd, "documento") ?? "").replace(/\D/g, "");
    const esCuit = doc.length === 11;
    // «Necesito factura A»: razón social, CUIT, condición frente al IVA y la provincia del domicilio fiscal
    // (convenio multilateral); calle, localidad y código postal, opcionales.
    const facturaA = fd.get("factura_a") === "1";
    const fiscal = facturaA ? { calle: texto(fd, "fiscal_calle") ?? "", localidad: texto(fd, "fiscal_localidad") ?? "", provincia: texto(fd, "fiscal_provincia") ?? "", codigo_postal: texto(fd, "fiscal_cp") ?? "" } : null;
    if (facturaA) {
      if (!esCuit) throw new ErrorErp("Para la factura A poné el CUIT: 11 números, sin guiones.");
      if (!texto(fd, "razon_social")) throw new ErrorErp("Para la factura A poné la razón social.");
      if (!["responsable_inscripto", "monotributo", "exento"].includes(texto(fd, "condicion_iva") ?? "")) throw new ErrorErp("Para la factura A elegí la condición frente al IVA.");
      if (!fiscal?.provincia) throw new ErrorErp("Para la factura A elegí la provincia del domicilio fiscal.");
    }
    const conDireccion = !sinDireccion(metodo.tipo);
    const condicion = texto(fd, "condicion_iva");
    const datos: DatosCompra = {
      carrito,
      cliente: {
        nombre: texto(fd, "nombre") ?? "", email: (texto(fd, "email") ?? "").toLowerCase(), telefono: texto(fd, "telefono"),
        documento: doc || null, cuit: esCuit ? doc : null,
        razon_social: esCuit ? texto(fd, "razon_social") : null,
        condicion_iva: esCuit && condicion && CONDICIONES_IVA.some(([k]) => k === condicion) ? condicion : null,
        fiscal, facturaPorMail: fd.get("factura_mail") === "1", facturaPorWhatsapp: fd.get("factura_whatsapp") === "1",
      },
      entrega: {
        metodoEnvioId: metodo.id,
        calle: conDireccion ? texto(fd, "calle") : null, numero: conDireccion ? texto(fd, "numero") : null,
        piso_depto: conDireccion ? texto(fd, "piso_depto") : null, localidad: conDireccion ? texto(fd, "localidad") : null,
        provincia: conDireccion ? texto(fd, "provincia") : null, codigo_postal: conDireccion ? texto(fd, "codigo_postal") : null,
        referencia: conDireccion ? texto(fd, "referencia") : null,
        sucursal: esASucursal(metodo.tipo) ? texto(fd, "sucursal") : null,
      },
      medio,
      cuotas: Math.min(24, Math.max(1, Math.trunc(Number(fd.get("cuotas"))) || 1)),
      notas: texto(fd, "notas"),
      sena: fd.get("sena") === "1",
    };
    const r = await comprar(t, datos, { clienteId: cuenta?.clienteId ?? null });
    await vaciarCarrito(t.slug);
    // De dónde vino (el sello de entradas del visitante y la regla de los 30 días, lib/publicidad/atribucion.ts):
    // embudo de publicidad. Y el visitante queda unido al cliente.
    const { visitante, entradas } = await visitaActual();
    await consulta("update pedido set atribucion = $2::jsonb where id = $1 and atribucion is null",
      [r.pedidoId, JSON.stringify(atribucionDe(entradas, visitante, "web"))]).catch(() => {});
    await registrarEvento(t.organizacionId, "compra", { pedidoId: r.pedidoId });
    const cli = await una<{ cliente_id: number | null }>("select cliente_id::int from pedido where id = $1", [r.pedidoId]).catch(() => null);
    await unirVisitante(t.organizacionId, visitante, { clienteId: cli?.cliente_id ?? null });
    // Sin refrescar la página: el navegador ya se va al pedido (o a pagar), y volver a dibujar el
    // checkout con el carrito vacío mostraba «el carrito está vacío» mientras tanto (Fer, 24/10).
    return { ir: r.ir };
  } catch (err) {
    return { error: motivoErp(err) };
  }
}

// ── Pagos desde la página del pedido ────────────────────
export async function reintentarMercadoPago(fd: FormData) {
  const t = await tiendaDe(fd);
  const codigo = String(fd.get("codigo") ?? "");
  let ir: string;
  try {
    ir = await preferenciaNueva(t, codigo);
  } catch (err) {
    redirect(`${rutaTienda(t, `/pedido/${encodeURIComponent(codigo)}`)}?pago=fallo&error=${encodeURIComponent(motivoErp(err))}`);
  }
  redirect(ir);
}

/** Cambiar la forma de pago desde la página del pedido (Fer, 25/10): vuelve a cotizar con la nueva. Con
 *  Mercado Pago va directo a pagar; con las demás, vuelve a la página, que muestra cómo pagar. */
export async function cambiarPago(fd: FormData) {
  const t = await tiendaDe(fd);
  const codigo = String(fd.get("codigo") ?? "");
  const volver = rutaTienda(t, `/pedido/${encodeURIComponent(codigo)}`);
  let ir: string;
  try {
    const base = await cambiarFormaDePago(t, codigo, String(fd.get("medio") ?? ""), Number(fd.get("cuotas")) || null);
    revalidatePath(volver);
    ir = base === "mercadopago" ? await preferenciaNueva(t, codigo)
      : `${volver}?ok=${encodeURIComponent(base === "payway" ? "Listo: ahora podés pagar con tu tarjeta acá abajo." : "Listo: abajo tenés cómo pagar.")}`;
  } catch (err) {
    ir = `${volver}?error=${encodeURIComponent(motivoErp(err))}`;
  }
  redirect(ir);
}

export async function pagarConTarjeta(slug: string, codigo: string, tarjeta: { token: string; bin: string; marca: number; cuotas: number }):
  Promise<{ aprobado: boolean; detalle: string } | { error: string }> {
  try {
    const t = await tiendaDe(slug);
    const token = String(tarjeta?.token ?? "");
    const bin = String(tarjeta?.bin ?? "").replace(/\D/g, "").slice(0, 8);
    const marca = Number(tarjeta?.marca);
    const cuotas = Math.trunc(Number(tarjeta?.cuotas)) || 1;
    if (!token || token.length > 200) throw new ErrorErp("No se pudo leer la tarjeta. Revisá los datos.");
    if (!MARCAS_PAYWAY.some((m) => m.id === marca)) throw new ErrorErp("Elegí la tarjeta.");
    if (cuotas < 1 || cuotas > 24) throw new ErrorErp("Elegí las cuotas.");
    const r = await cobrarConPayway(t, String(codigo), { token, bin, marca, cuotas });
    revalidatePath(rutaTienda(t, `/pedido/${codigo}`));
    return r;
  } catch (err) {
    return { error: motivoErp(err) };
  }
}

/** Red y tipo de la tarjeta (lib/tienda/tarjetas.ts): sólo con los primeros 6 números y para un pedido de la tienda que espera
 *  el pago con tarjeta, así no sirve para consultar tarjetas sueltas. null si no se sabe. */
export async function tipoDeTarjetaDelPedido(slug: string, codigo: string, bin: string):
  Promise<{ red: "visa" | "master" | "amex" | "cabal" | "naranja" | null; tipo: "credito" | "debito" | null } | null> {
  try {
    const t = await tiendaDe(slug);
    const ok = await una(`select 1 from pedido where organizacion_id = $1 and canal_id = $2 and codigo_seguimiento = $3
                            and estado_pago = 'pendiente' and estado <> 'cancelado' and datos_externos #>> '{tienda,medio}' = 'payway'`,
      [t.organizacionId, t.canalId, String(codigo)]);
    if (!ok) return null;
    const { tipoDeTarjeta } = await import("@/lib/tienda/pagos/mercadopago");
    return await tipoDeTarjeta(t.organizacionId, t.canalId, String(bin ?? ""));
  } catch {
    return null;
  }
}

// ── Cuenta del comprador ────────────────────────────────
export async function crearCuenta(fd: FormData) {
  const t = await tiendaDe(fd);
  const codigo = String(fd.get("codigo") ?? "");
  await intentar(rutaTienda(t, `/pedido/${encodeURIComponent(codigo)}`), async () => {
    await controlarBot(t, "crear_cuenta", fd);
    await crearCuentaDesdePedido(t, codigo, String(fd.get("clave") ?? ""));
    refrescar(t);
    return "¡Listo! Ya tenés tu cuenta: la próxima compra es más rápida.";
  });
}

export async function ingresarAccion(fd: FormData) {
  const t = await tiendaDe(fd);
  const volver = fd.get("volver") === "checkout" ? rutaTienda(t, "/checkout") : null;
  await intentar(rutaTienda(t, `/cuenta${volver ? "?volver=checkout" : ""}`), async () => {
    const email = texto(fd, "email"), clave = String(fd.get("clave") ?? "");
    if (!email || !clave) throw new ErrorErp("Completá tu mail y tu contraseña.");
    await controlarBot(t, "ingresar", fd);
    await ingresar(t, email, clave);
    refrescar(t);
    return volver ? { ir: volver } : undefined;
  });
}

/** «Crear cuenta» sin haber comprado (Fer, 25/10): manda el mail para confirmar. */
export async function registroAccion(fd: FormData) {
  const t = await tiendaDe(fd);
  await intentar(rutaTienda(t, "/cuenta?modo=crear"), async () => {
    await controlarBot(t, "registro", fd);
    const email = texto(fd, "email") ?? "";
    await pedirRegistro(t, texto(fd, "nombre") ?? "", email, String(fd.get("clave") ?? ""));
    return { ir: rutaTienda(t, `/cuenta?modo=revisa&mail=${encodeURIComponent(email.trim().toLowerCase())}`) };
  });
}

/** «Olvidé mi contraseña»: manda el link si el mail tiene cuenta (la pantalla dice lo mismo siempre). */
export async function recuperarAccion(fd: FormData) {
  const t = await tiendaDe(fd);
  await intentar(rutaTienda(t, "/cuenta?modo=olvide"), async () => {
    await controlarBot(t, "recuperar", fd);
    const email = texto(fd, "email") ?? "";
    await pedirRecuperacion(t, email);
    return { ir: rutaTienda(t, `/cuenta?modo=revisa&mail=${encodeURIComponent(email.trim().toLowerCase())}&para=clave`) };
  });
}

/** La contraseña nueva, desde el link del mail. */
export async function cambiarClaveAccion(fd: FormData) {
  const t = await tiendaDe(fd);
  const codigo = String(fd.get("c") ?? "");
  await intentar(rutaTienda(t, `/cuenta/clave?c=${encodeURIComponent(codigo)}`), async () => {
    if (String(fd.get("clave") ?? "") !== String(fd.get("repetir") ?? "")) throw new ErrorErp("Las dos contraseñas no coinciden.");
    await cambiarClave(t, codigo, String(fd.get("clave") ?? ""));
    refrescar(t);
    return { ir: `${rutaTienda(t, "/cuenta")}?ok=${encodeURIComponent("Listo: cambiaste tu contraseña.")}` };
  });
}

export async function salirAccion(fd: FormData) {
  const t = await tiendaDe(fd);
  await cerrarSesion(t);
  refrescar(t);
  redirect(rutaTienda(t, "/cuenta"));
}
