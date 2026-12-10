// La API de Andreani para cuentas PyME (orden #1200): el mismo servicio que usa
// el plugin oficial de Andreani para WooCommerce (woocommerce-api-acom.andreani.com),
// con la «Credencial ID» que se genera en andreani.com › Integraciones. No es la
// API corporativa (apis.andreani.com), que pide usuario, contraseña y contratos
// que da un ejecutivo de cuenta.
// Acá sólo las llamadas y la lectura de lo que contesta; qué se hace con eso está
// en lib/andreani/envios.ts.
//   · POST /api/v1/Login: con la credencial en Authorization; devuelve la llave de
//     sesión (accessToken) y los contratos de la cuenta (uno por modo de entrega).
//   · GET  /api/v1/Branch?postalCode=: las sucursales de un código postal.
//   · POST /api/v1/Pyme/rates: cuánto sale, por modo de entrega.
//   · POST /api/v1/Pyme/ShippingRegistration: da de alta el envío (devuelve pedidoId).
//     En una cuenta PyME el envío se paga en el portal de Andreani; recién pagado
//     tiene número de seguimiento.
//   · POST /api/v1/Pyme/ticket: la etiqueta en PDF (por número de seguimiento).
//   · POST /api/v1/Shipments/ByOrderNumbers: el estado de los envíos por número de
//     pedido (el «remito» con que se dio de alta), hasta 100 por vez.
//   · PATCH /api/v1/Settings/origin: de dónde despacha la cuenta.
// Todo JSON con la llave en X-Auth-Token; ninguna función tira: devuelven { ok: false, motivo }.

export const BASE = "https://woocommerce-api-acom.andreani.com";
/** El portal donde se pagan y se ven los envíos de una cuenta PyME. */
export const PORTAL_ENVIOS = "https://pymes.andreani.com/ver-envios?tab=integraciones";

export type Resultado<T> = { ok: true; datos: T } | { ok: false; motivo: string; status?: number; crudo?: string };

export type Contrato = { id: string; numero: string; modo: string; tipo: string };
export type Cuenta = { token: string; contratos: Contrato[]; resto: Record<string, unknown> };
export type Tarifa = { codigo: string; nombre: string; total: number };
export type Sucursal = { id: string; nombre: string; direccion: string; localidad: string; provincia: string; cp: string; horario: string };
export type EnvioAndreani = {
  remito: string; pedidoId: string | null; tracking: string | null; estadoTracking: string | null; estado: string | null;
  error: string | null; precio: number | null; modo: string | null; actualizado: string | null; trackingActualizado: string | null;
};

type Llamada = { metodo?: "GET" | "POST" | "PATCH"; token?: string; autorizacion?: string; cuerpo?: unknown; binario?: boolean; espera?: number };

async function llamar(ruta: string, o: Llamada): Promise<Resultado<{ texto: string; bytes?: Uint8Array }>> {
  const headers: Record<string, string> = { "content-type": "application/json", accept: o.binario ? "application/pdf, application/json" : "application/json" };
  if (o.token) headers["x-auth-token"] = o.token;
  if (o.autorizacion) headers.authorization = o.autorizacion;
  let r: Response;
  try {
    r = await fetch(`${BASE}${ruta}`, {
      method: o.metodo ?? "GET", cache: "no-store", signal: AbortSignal.timeout(o.espera ?? 25_000), headers,
      body: o.cuerpo === undefined ? undefined : JSON.stringify(o.cuerpo),
    });
  } catch (e) {
    return { ok: false, motivo: `No se pudo hablar con Andreani (${e instanceof Error ? e.message : String(e)}).` };
  }
  if (o.binario && r.ok) {
    const bytes = new Uint8Array(await r.arrayBuffer());
    return { ok: true, datos: { texto: "", bytes } };
  }
  const texto = await r.text();
  if (!r.ok) return { ok: false, status: r.status, motivo: motivoHttp(r.status, texto), crudo: texto.slice(0, 2000) };
  return { ok: true, datos: { texto } };
}

/** El motivo de un error de Andreani, en criollo. */
export function motivoHttp(status: number, texto: string): string {
  if (status === 401 || status === 403) return "Andreani no acepta la credencial (puede estar vencida o haberse regenerado en el portal).";
  const msj = mensajeDe(texto);
  if (status >= 500) return `Andreani no está respondiendo bien (${status})${msj ? `: ${msj}` : ""}. Probá en un rato.`;
  return msj ? `Andreani contestó: ${msj}` : `Andreani contestó ${status}.`;
}

function mensajeDe(texto: string): string {
  try {
    const j = JSON.parse(texto) as Record<string, unknown>;
    const errores = j.errors && typeof j.errors === "object" ? Object.values(j.errors as Record<string, unknown>).flat().filter((x) => typeof x === "string") : [];
    const partes = [j.message, j.detail, j.title, j.error, ...errores].filter((x): x is string => typeof x === "string" && !!x.trim());
    return [...new Set(partes)].join(" · ").slice(0, 300);
  } catch {
    return texto.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  }
}

function json(texto: string): Record<string, unknown> | null {
  try { const j = JSON.parse(texto); return j && typeof j === "object" ? (j as Record<string, unknown>) : null; } catch { return null; }
}
/** El sobre { message, response } que devuelve el servicio. */
const respuesta = (j: Record<string, unknown> | null) => (j && "response" in j ? j.response : j) as unknown;
const txt = (x: unknown) => (x == null ? "" : typeof x === "string" || typeof x === "number" ? String(x).trim() : "");
const campo = (o: unknown, ...claves: string[]) => {
  if (!o || typeof o !== "object") return "";
  for (const k of claves) { const v = txt((o as Record<string, unknown>)[k]); if (v) return v; }
  return "";
};

/** El código postal en cuatro números (B1646ABC → 1646). */
export function soloCp(cp: string | null | undefined): string {
  const t = String(cp ?? "").trim();
  const m = t.match(/^[A-Za-z]?(\d{4})[A-Za-z]{0,3}$/);
  return m ? m[1] : t.replace(/\D/g, "").slice(0, 4);
}

/** El modo de entrega sin acentos ni mayúsculas ("Estándar" → "estandar"). */
export const claveModo = (m: string) => m.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// ── Entrar ───────────────────────────────────────────────

export function leerCuenta(j: Record<string, unknown> | null): Resultado<Cuenta> {
  const r = respuesta(j) as Record<string, unknown> | null;
  const token = campo(r, "accessToken", "AccessToken", "token");
  if (!r || !token) return { ok: false, motivo: "Andreani no devolvió la sesión.", crudo: JSON.stringify(j ?? {}).slice(0, 2000) };
  const lista = Array.isArray(r.contratos) ? r.contratos : Array.isArray(r.Contratos) ? r.Contratos : [];
  const contratos = (lista as Record<string, unknown>[]).map((c) => ({
    id: campo(c, "id", "Id"), numero: campo(c, "numeroDeContrato", "NumeroDeContrato", "numero"),
    modo: campo(c, "modoDeEntregaNombre", "ModoDeEntregaNombre"), tipo: campo(c, "tipoDeEnvioNombre", "TipoDeEnvioNombre"),
  })).filter((c) => c.id || c.numero);
  const { accessToken: _a, AccessToken: _b, token: _c, ...resto } = r;
  return { ok: true, datos: { token, contratos, resto } };
}

/** Entra con la credencial: la llave de sesión y los contratos. */
export async function entrar(credencial: string): Promise<Resultado<Cuenta>> {
  const r = await llamar("/api/v1/Login", { metodo: "POST", autorizacion: credencial.trim(), espera: 15_000 });
  if (!r.ok) return r;
  return leerCuenta(json(r.datos.texto));
}

// ── Sucursales ───────────────────────────────────────────

export function leerSucursales(j: Record<string, unknown> | null): Sucursal[] {
  const r = respuesta(j) as Record<string, unknown> | null;
  const lista = r && Array.isArray(r.data) ? r.data : Array.isArray(r) ? r : [];
  return (lista as Record<string, unknown>[]).map((s) => {
    const d = (s.Direccion ?? s.direccion ?? {}) as Record<string, unknown>;
    const calle = campo(d, "Calle", "calle"), numero = campo(d, "Numero", "numero");
    return {
      id: campo(s, "Codigo", "codigo", "code"), nombre: campo(s, "Descripcion", "descripcion", "description"),
      direccion: [calle, numero].filter(Boolean).join(" "), localidad: campo(d, "Localidad", "localidad"),
      provincia: campo(d, "Provincia", "provincia"), cp: campo(d, "CodigoPostal", "codigoPostal"),
      horario: campo(s, "horarioDeAtencion", "HorarioDeAtencion"),
    };
  }).filter((s) => s.id);
}

export async function sucursales(token: string, cp: string): Promise<Resultado<Sucursal[]>> {
  const r = await llamar(`/api/v1/Branch?postalCode=${encodeURIComponent(soloCp(cp))}`, { token, espera: 15_000 });
  if (!r.ok) return r;
  return { ok: true, datos: leerSucursales(json(r.datos.texto)) };
}

// ── Cotizar ──────────────────────────────────────────────

/** Un bulto como lo pide Andreani: medidas en cm, peso en gramos, valor declarado en pesos. */
export type BultoAndreani = { cantidad: number; valor: number; anchoCm: number; altoCm: number; largoCm: number; pesoG: number; sku?: string };

export function leerTarifas(j: Record<string, unknown> | null): Tarifa[] {
  const r = respuesta(j) as Record<string, unknown> | null;
  const lista = r && Array.isArray(r.rates) ? r.rates : [];
  return (lista as Record<string, unknown>[]).map((t) => ({ codigo: campo(t, "code"), nombre: campo(t, "name"), total: Number(t.total) }))
    .filter((t) => t.codigo && Number.isFinite(t.total));
}

export async function cotizar(token: string, o: { cpOrigen: string; cpDestino: string; sucursalOrigen?: string | null; bultos: BultoAndreani[]; grande: boolean }): Promise<Resultado<Tarifa[]>> {
  const cuerpo: Record<string, unknown> = {
    postal_code_origin: soloCp(o.cpOrigen), postal_code_destination: soloCp(o.cpDestino), force_bigger: o.grande,
    products: o.bultos.map((b) => ({ quantity: b.cantidad, price: Math.round(b.valor), dimensions: { width: b.anchoCm, height: b.altoCm, depth: b.largoCm, grams: Math.round(b.pesoG) } })),
  };
  if (o.sucursalOrigen) cuerpo.branch_code_origin = o.sucursalOrigen;
  const r = await llamar("/api/v1/Pyme/rates", { metodo: "POST", token, cuerpo, espera: 15_000 });
  if (!r.ok) return r;
  const tarifas = leerTarifas(json(r.datos.texto));
  if (!tarifas.length) return { ok: false, motivo: "Andreani no dio tarifas para ese destino.", crudo: r.datos.texto.slice(0, 2000) };
  return { ok: true, datos: tarifas };
}

// ── Alta ─────────────────────────────────────────────────

export type Alta = {
  contratoId: string; precio: number; cpOrigen: string; sucursalOrigen?: string | null;
  destino: { calle: string; numero: string; piso: string; cp: string; localidad: string; sucursal: string };
  destinatario: { nombre: string; apellido: string; telefono: string; dni: string; email: string };
  bultos: BultoAndreani[]; grande: boolean; emailComercio: string; remito: string;
};

export function cuerpoAlta(a: Alta): Record<string, unknown> {
  const origen: Record<string, unknown> = { postal_code: soloCp(a.cpOrigen) };
  if (a.sucursalOrigen) origen.code_branch = a.sucursalOrigen;
  return {
    contract: { id_contract: a.contratoId },
    price_shipment: a.precio,
    origin: origen,
    destination: { street: a.destino.calle, number: a.destino.numero, floor: a.destino.piso, postal_code: soloCp(a.destino.cp), locality: a.destino.localidad, code_branch: a.destino.sucursal },
    recipient: { name: a.destinatario.nombre, last_name: a.destinatario.apellido, phone_number: a.destinatario.telefono, dni: a.destinatario.dni, email: a.destinatario.email },
    products: a.bultos.map((b) => ({ price: b.valor, quantity: b.cantidad, kgrams: b.pesoG / 1000, width: b.anchoCm, depth: b.largoCm, height: b.altoCm, sku: b.sku ?? "" })),
    force_bigger: a.grande,
    email_merchant: a.emailComercio,
    remito: a.remito,
  };
}

/** Da de alta el envío. No se reintenta solo: si la respuesta se pierde, reintentar daría dos envíos. */
export async function alta(token: string, a: Alta): Promise<Resultado<{ pedidoId: string; tracking: string | null; crudo: string }>> {
  const r = await llamar("/api/v1/Pyme/ShippingRegistration", { metodo: "POST", token, cuerpo: cuerpoAlta(a), espera: 30_000 });
  if (!r.ok) return r;
  const res = respuesta(json(r.datos.texto)) as Record<string, unknown> | null;
  const pedidoId = campo(res, "pedidoId", "PedidoId");
  if (!pedidoId) return { ok: false, motivo: `Andreani no devolvió el número del envío${mensajeDe(r.datos.texto) ? `: ${mensajeDe(r.datos.texto)}` : ""}.`, crudo: r.datos.texto.slice(0, 2000) };
  return { ok: true, datos: { pedidoId, tracking: campo(res, "trackingNumber") || null, crudo: r.datos.texto.slice(0, 2000) } };
}

// ── Etiqueta y estado ────────────────────────────────────

export async function etiqueta(token: string, trackings: string[]): Promise<Resultado<Uint8Array>> {
  const r = await llamar("/api/v1/Pyme/ticket", { metodo: "POST", token, cuerpo: { trackingNumbers: trackings }, binario: true, espera: 30_000 });
  if (!r.ok) return r;
  const b = r.datos.bytes!;
  if (b.length < 5 || String.fromCharCode(...b.slice(0, 5)) !== "%PDF-") {
    const t = new TextDecoder().decode(b.slice(0, 2000));
    return { ok: false, motivo: `Andreani no devolvió la etiqueta${mensajeDe(t) ? `: ${mensajeDe(t)}` : ""}.`, crudo: t };
  }
  return { ok: true, datos: b };
}

export function leerEnvios(j: unknown): EnvioAndreani[] {
  const r = j && typeof j === "object" && !Array.isArray(j) ? respuesta(j as Record<string, unknown>) : j;
  const lista = Array.isArray(r) ? r : r && typeof r === "object" && Array.isArray((r as Record<string, unknown>).items) ? (r as Record<string, unknown>).items as unknown[] : [];
  return (lista as Record<string, unknown>[]).map((e) => ({
    remito: campo(e, "salesOrderNumber"), pedidoId: campo(e, "pedidoId") || null, tracking: campo(e, "trackingNumber") || null,
    estadoTracking: campo(e, "trackingStatus") || null, estado: campo(e, "status") || null, error: campo(e, "errorMessage") || null,
    precio: e.priceShipment != null && Number.isFinite(Number(e.priceShipment)) ? Number(e.priceShipment) : null, modo: campo(e, "deliveryMode") || null,
    actualizado: campo(e, "updatedAt") || null, trackingActualizado: campo(e, "trackingUpdatedAt") || null,
  })).filter((e) => e.remito);
}

/** El estado de hasta 100 envíos, por el remito con que se dieron de alta. */
export async function envios(token: string, remitos: string[]): Promise<Resultado<EnvioAndreani[]>> {
  if (!remitos.length) return { ok: true, datos: [] };
  const r = await llamar("/api/v1/Shipments/ByOrderNumbers", { metodo: "POST", token, cuerpo: { salesOrderNumbers: remitos.slice(0, 100) }, espera: 20_000 });
  if (!r.ok) return r;
  return { ok: true, datos: leerEnvios(json(r.datos.texto) ?? (() => { try { return JSON.parse(r.datos.texto); } catch { return null; } })()) };
}

/** Graba en la cuenta de Andreani desde dónde despacha (sale en la etiqueta). */
export async function grabarOrigen(token: string, o: { calle: string; numero: string; piso: string; localidad: string; provincia: string; cp: string; remitente: string; sucursal: string | null }): Promise<Resultado<true>> {
  const r = await llamar("/api/v1/Settings/origin", {
    metodo: "PATCH", token, espera: 15_000,
    cuerpo: { calle: o.calle, numero: o.numero, piso: o.piso, localidad: o.localidad, provincia: o.provincia, codigoPostal: soloCp(o.cp), remitente: o.remitente, sucursalAsignada: o.sucursal ?? "" },
  });
  return r.ok ? { ok: true, datos: true } : r;
}

// ── Estados ──────────────────────────────────────────────

/** El estado de Laucen (los mismos códigos que Mercado Envíos) según lo que informa Andreani. */
export function estadoLaucen(trackingStatus: string | null, tracking: string | null): "ready_to_ship" | "shipped" | "delivered" {
  const t = claveModo(trackingStatus ?? "");
  if (t === "entregado") return "delivered";
  if (t === "en camino" || t === "listo para retirar" || t === "no entregado") return "shipped";
  void tracking;
  return "ready_to_ship";
}
