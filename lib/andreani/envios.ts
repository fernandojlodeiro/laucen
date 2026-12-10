// Andreani en Laucen (orden #1200): la configuración de la cuenta PyME, la
// cotización del carrito de la tienda, el alta del envío desde el pedido, la
// etiqueta y el seguimiento, que corre solo en el barrido de cada media hora.
//
// El envío de Andreani es una fila de `envio` con logistica = 'andreani' (sin
// id_externo: ése es de Mercado Libre); el número de seguimiento va en tracking
// (llega cuando el envío se paga en el portal de Andreani PyMEs) y lo demás en
// datos_externos.andreani: pedido_id (el de Andreani), remito (el que se le
// mandó: el número de pedido de Laucen), modo, alta, pagado, en_camino,
// entregado, estado_andreani, error, historial. El estado usa los mismos códigos
// que Mercado Envíos (ready_to_ship, shipped, delivered, cancelled).
//
// La credencial se carga en Configuración › Métodos de envío › Andreani; si no
// hay, vale la de la variable ANDREANI_CREDENTIAL_ID del servidor.

import { consulta, una, enTransaccion, ErrorErp, motivoErp } from "@/lib/erp/base";
import { cambiarEstado } from "@/lib/pedidos";
import { bultoDe, type CajaStd } from "@/lib/oca/envios";
import * as api from "@/lib/andreani/api";

export type OrigenAndreani = { calle: string; numero: string; piso: string; cp: string; localidad: string; provincia: string; remitente: string; email: string; telefono: string };
export type ConfigAndreani = {
  tieneCredencial: boolean; credencialDelServidor: boolean; origen: OrigenAndreani; sucursalOrigen: string | null; pesoStdG: number; caja: CajaStd;
  contratos: api.Contrato[]; ultimaPrueba: { ts: string; ok: boolean; texto: string } | null;
};
export type ModalidadAndreani = "domicilio" | "sucursal";

const ORIGEN_VACIO: OrigenAndreani = { calle: "", numero: "", piso: "", cp: "", localidad: "", provincia: "", remitente: "", email: "", telefono: "" };
/** Cuánto dura la llave de sesión antes de pedir otra (Andreani no dice cuánto vale: se renueva también si la rechaza). */
const VIDA_TOKEN_MS = 6 * 3600_000;

type Fila = { credencial: string | null; origen: Partial<OrigenAndreani> | null; sucursal_origen: string | null; peso_std_g: number; caja_std: Partial<CajaStd> | null;
  cuenta: { contratos?: api.Contrato[] } | null; token: string | null; token_ts: Date | null; ultima_prueba: ConfigAndreani["ultimaPrueba"] };

async function fila(org: string): Promise<Fila | null> {
  return una<Fila>("select credencial, origen, sucursal_origen, peso_std_g, caja_std, cuenta, token, token_ts, ultima_prueba from andreani_config where organizacion_id = $1", [org]);
}
const credencialServidor = () => process.env.ANDREANI_CREDENTIAL_ID?.trim() || null;
const credencialDe = (f: Fila | null) => f?.credencial?.trim() || credencialServidor();

/** La configuración para mostrar (la credencial, sólo si hay o no). */
export async function configAndreani(org: string): Promise<ConfigAndreani | null> {
  const f = await fila(org);
  if (!f && !credencialServidor()) return null;
  return {
    tieneCredencial: !!credencialDe(f), credencialDelServidor: !f?.credencial && !!credencialServidor(),
    origen: { ...ORIGEN_VACIO, ...(f?.origen ?? {}) }, sucursalOrigen: f?.sucursal_origen ?? null, pesoStdG: f?.peso_std_g ?? 500,
    caja: { largo: Number(f?.caja_std?.largo ?? 20), ancho: Number(f?.caja_std?.ancho ?? 15), alto: Number(f?.caja_std?.alto ?? 10) },
    contratos: f?.cuenta?.contratos ?? [], ultimaPrueba: f?.ultima_prueba ?? null,
  };
}

export type GuardarAndreani = { credencial: string | null; origen: OrigenAndreani; sucursalOrigen: string | null; pesoStdG: number; caja: CajaStd };

/** Graba la configuración. Una credencial vacía deja la que había; una nueva borra la sesión guardada. */
export async function guardarConfigAndreani(org: string, c: GuardarAndreani): Promise<string | null> {
  await consulta(`
    insert into andreani_config (organizacion_id, credencial, origen, sucursal_origen, peso_std_g, caja_std, actualizado_ts)
    values ($1, $2, $3, $4, $5, $6, now())
    on conflict (organizacion_id) do update set credencial = coalesce(excluded.credencial, andreani_config.credencial),
      token = case when excluded.credencial is not null then null else andreani_config.token end,
      origen = excluded.origen, sucursal_origen = excluded.sucursal_origen, peso_std_g = excluded.peso_std_g, caja_std = excluded.caja_std, actualizado_ts = now()`,
    [org, c.credencial, JSON.stringify(c.origen), c.sucursalOrigen, c.pesoStdG, JSON.stringify(c.caja)]);
  // El origen también va a la cuenta de Andreani (es lo que sale como remitente en la etiqueta).
  const o = c.origen;
  if (!o.cp || !o.calle || !o.localidad) return null;
  try {
    const r = await conToken(org, (t) => api.grabarOrigen(t, { calle: o.calle, numero: o.numero, piso: o.piso, localidad: o.localidad, provincia: o.provincia, cp: o.cp, remitente: o.remitente, sucursal: c.sucursalOrigen }));
    return r.ok ? null : `No se pudo pasar el origen a Andreani: ${r.motivo}`;
  } catch (e) {
    return `No se pudo pasar el origen a Andreani: ${motivoErp(e)}`;
  }
}

// ── La sesión ────────────────────────────────────────────

/** Entra (o usa la sesión guardada) y corre `fn`; si Andreani rechaza la llave, entra de nuevo una vez. */
export async function conToken<T>(org: string, fn: (token: string) => Promise<api.Resultado<T>>): Promise<api.Resultado<T>> {
  const f = await fila(org);
  const cred = credencialDe(f);
  if (!cred) throw new ErrorErp("Falta la credencial de Andreani (Configuración › Métodos de envío › Andreani).");
  const vigente = f?.token && f.token_ts && Date.now() - new Date(f.token_ts).getTime() < VIDA_TOKEN_MS ? f.token : null;
  if (vigente) {
    const r = await fn(vigente);
    if (r.ok || (r.status !== 401 && r.status !== 403)) return r;
  }
  const t = await renovar(org, cred);
  return fn(t);
}

async function renovar(org: string, cred: string): Promise<string> {
  const r = await api.entrar(cred);
  if (!r.ok) throw new ErrorErp(r.motivo);
  await consulta(`
    insert into andreani_config (organizacion_id, cuenta, token, token_ts) values ($1, $2, $3, now())
    on conflict (organizacion_id) do update set cuenta = excluded.cuenta, token = excluded.token, token_ts = now()`,
    [org, JSON.stringify({ ...r.datos.resto, contratos: r.datos.contratos }), r.datos.token]);
  return r.datos.token;
}

/** Los contratos de la cuenta (los trae al entrar). */
async function contratos(org: string): Promise<api.Contrato[]> {
  let c = (await fila(org))?.cuenta?.contratos ?? [];
  if (!c.length) { await conToken(org, async () => ({ ok: true, datos: true })); c = (await fila(org))?.cuenta?.contratos ?? []; }
  return c;
}

/** El contrato de un modo de entrega ("estándar", "sucursal", "bigger", "llega hoy"). */
export function contratoDe(lista: api.Contrato[], modo: string): api.Contrato | null {
  return lista.find((c) => api.claveModo(c.modo) === api.claveModo(modo)) ?? null;
}

// ── Qué falta ────────────────────────────────────────────

export function faltaParaAndreani(c: ConfigAndreani | null, para: "cotizar" | "alta"): string | null {
  if (!c?.tieneCredencial) return "Falta la credencial de Andreani (Configuración › Métodos de envío › Andreani).";
  const faltan: string[] = [];
  if (!c.origen.cp) faltan.push("el código postal de origen");
  if (para === "alta" && (!c.origen.calle || !c.origen.localidad || !c.origen.provincia)) faltan.push("la dirección de origen");
  return faltan.length ? `Falta cargar en la configuración de Andreani: ${faltan.join(", ")}.` : null;
}

export const modalidadDe = (tipo: string | null | undefined): ModalidadAndreani => (tipo === "andreani_sucursal" ? "sucursal" : "domicilio");

// ── Los bultos ───────────────────────────────────────────

// Lo que entra como paquete en Andreani: hasta 50 kg, ningún lado de más de 165 cm y la suma de los tres hasta 300 cm.
// Lo que pasa de eso va como «Bigger» (cada producto en su caja, sólo a domicilio).
const LIMITE = { kg: 50, lado: 165, suma: 300 };

/** Todo el pedido en una caja (como OCA); si no entra como paquete, cada unidad en la suya, como «Bigger». */
export async function bultosDe(org: string, items: { variacionId: number; cantidad: number }[], c: Pick<ConfigAndreani, "pesoStdG" | "caja">, valor: number): Promise<{ bultos: api.BultoAndreani[]; grande: boolean; estandar: number }> {
  const b = await bultoDe(org, items, c);
  const lados = [b.largoCm, b.anchoCm, b.altoCm];
  const grande = b.pesoKg > LIMITE.kg || Math.max(...lados) > LIMITE.lado || lados.reduce((s, x) => s + x, 0) > LIMITE.suma;
  if (!grande) return { bultos: [{ cantidad: 1, valor, anchoCm: b.anchoCm, altoCm: b.altoCm, largoCm: b.largoCm, pesoG: b.pesoKg * 1000 }], grande, estandar: b.estandar };
  const unidades = items.reduce((s, i) => s + i.cantidad, 0) || 1;
  const bultos: api.BultoAndreani[] = [];
  for (const i of items) {
    const u = await bultoDe(org, [{ variacionId: i.variacionId, cantidad: 1 }], c);
    bultos.push({ cantidad: i.cantidad, valor: Math.round(valor / unidades), anchoCm: u.anchoCm, altoCm: u.altoCm, largoCm: u.largoCm, pesoG: u.pesoKg * 1000 });
  }
  return { bultos, grande, estandar: b.estandar };
}

/** De las tarifas que da Andreani, la del modo: a sucursal, «sucursal»; a domicilio, «estándar» (o «Bigger» si no entra como paquete). */
export function tarifaDe(tarifas: api.Tarifa[], modalidad: ModalidadAndreani, grande: boolean): api.Tarifa | null {
  const por = (m: string) => tarifas.find((t) => api.claveModo(t.codigo) === m) ?? null;
  if (modalidad === "sucursal") return grande ? null : por("sucursal");
  return grande ? por("bigger") ?? por("estandar") : por("estandar") ?? por("bigger");
}

// ── Cotizar ──────────────────────────────────────────────

const cache = new Map<string, { ts: number; r: api.Resultado<api.Tarifa[]> }>();

/** Lo que cobra Andreani por llevar esos productos a ese código postal (en pesos). */
export async function cotizarAndreani(org: string, tipo: string, items: { variacionId: number; cantidad: number }[], cpDestino: string, valor: number): Promise<api.Resultado<{ total: number; plazoDias: number | null; nombre: string }>> {
  const c = await configAndreani(org);
  const falta = faltaParaAndreani(c, "cotizar");
  if (falta) return { ok: false, motivo: falta };
  const cp = api.soloCp(cpDestino);
  if (cp.length !== 4) return { ok: false, motivo: "Poné un código postal válido para calcular el envío." };
  const modalidad = modalidadDe(tipo);
  const b = await bultosDe(org, items, c!, valor);
  if (b.grande && modalidad === "sucursal") return { ok: false, motivo: "El paquete es muy grande para retirarlo en una sucursal de Andreani: elegí envío a domicilio." };
  const clave = [org, cp, JSON.stringify(b.bultos.map((x) => [x.cantidad, x.anchoCm, x.altoCm, x.largoCm, Math.round(x.pesoG)])), Math.round(valor / 1000), b.grande].join("|");
  let r = cache.get(clave)?.ts && Date.now() - cache.get(clave)!.ts < 10 * 60_000 ? cache.get(clave)!.r : null;
  if (!r) {
    r = await conToken(org, (t) => api.cotizar(t, { cpOrigen: c!.origen.cp, cpDestino: cp, sucursalOrigen: c!.sucursalOrigen, bultos: b.bultos, grande: b.grande }));
    if (r.ok) { cache.set(clave, { ts: Date.now(), r }); if (cache.size > 500) cache.delete(cache.keys().next().value!); }
    else await diagnostico(org, { que: "cotizar", cp, motivo: r.motivo, crudo: r.crudo });
  }
  if (!r.ok) return r;
  const t = tarifaDe(r.datos, modalidad, b.grande);
  if (!t) return { ok: false, motivo: `Andreani no ofrece ${modalidad === "sucursal" ? "retiro en sucursal" : "envío a domicilio"} a ese código postal.` };
  return { ok: true, datos: { total: t.total, plazoDias: null, nombre: t.nombre || t.codigo } };
}

async function diagnostico(org: string, d: Record<string, unknown>) {
  await consulta("update andreani_config set diagnostico = $2 where organizacion_id = $1",
    [org, JSON.stringify({ ts: new Date().toISOString(), ...d, crudo: typeof d.crudo === "string" ? d.crudo.slice(0, 3000) : undefined })]).catch(() => {});
}

/** "Probar con Andreani": entra, lista los contratos y cotiza una caja estándar a Córdoba capital. */
export async function probarAndreani(org: string, cpDestino = "5000"): Promise<string> {
  const c = await configAndreani(org);
  if (!c?.tieneCredencial) throw new ErrorErp(faltaParaAndreani(c, "cotizar")!);
  let ok = true;
  const partes: string[] = [];
  try {
    const f = await fila(org);
    await renovar(org, credencialDe(f)!);
    const cs = (await fila(org))?.cuenta?.contratos ?? [];
    partes.push(cs.length ? `Entró. Contratos: ${cs.map((x) => `${x.modo || "?"}${x.numero ? ` (${x.numero})` : ""}`).join(", ")}` : "Entró, pero la cuenta no tiene contratos");
    if (!cs.length) ok = false;
  } catch (e) {
    ok = false;
    partes.push(`No entró: ${motivoErp(e)}`);
  }
  if (ok && c.origen.cp) {
    const vol = { cantidad: 1, valor: 10000, anchoCm: c.caja.ancho, altoCm: c.caja.alto, largoCm: c.caja.largo, pesoG: c.pesoStdG };
    const r = await conToken(org, (t) => api.cotizar(t, { cpOrigen: c.origen.cp, cpDestino, sucursalOrigen: c.sucursalOrigen, bultos: [vol], grande: false }));
    if (r.ok) partes.push(`Caja estándar de ${c.origen.cp} a ${cpDestino}: ${[...new Set(r.datos.map((t) => `${t.nombre || t.codigo} $ ${t.total.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`))].join(" · ")}`);
    else { ok = false; partes.push(`No cotizó: ${r.motivo}`); await diagnostico(org, { que: "probar", motivo: r.motivo, crudo: r.crudo }); }
  } else if (ok) partes.push("Falta el código postal de origen para cotizar");
  const texto = partes.join(" — ");
  await consulta(`insert into andreani_config (organizacion_id, ultima_prueba) values ($1, $2)
                  on conflict (organizacion_id) do update set ultima_prueba = excluded.ultima_prueba`, [org, JSON.stringify({ ts: new Date().toISOString(), ok, texto })]);
  if (!ok) throw new ErrorErp(texto);
  return texto;
}

export async function sucursalesAndreani(cp: string, org: string): Promise<api.Sucursal[]> {
  try {
    const r = await conToken(org, (t) => api.sucursales(t, cp));
    if (!r.ok) { await diagnostico(org, { que: "sucursales", cp, motivo: r.motivo, crudo: r.crudo }); return []; }
    return r.datos;
  } catch {
    return [];
  }
}

// ── Alta del envío desde el pedido ───────────────────────

export type EnvioAndreaniLaucen = { id: number; estado: string | null; tracking: string | null; datos: Record<string, unknown> };

/** El envío de Andreani vigente del pedido (no anulado), si hay. */
export async function envioAndreaniDe(org: string, pedidoId: number): Promise<EnvioAndreaniLaucen | null> {
  return una<EnvioAndreaniLaucen>(`
    select id::int, estado, tracking, coalesce(datos_externos -> 'andreani', '{}') datos from envio
     where organizacion_id = $1 and pedido_id = $2 and logistica = 'andreani' and coalesce(estado, '') <> 'cancelled' order by id desc limit 1`, [org, pedidoId]);
}

const partirNombre = (n: string) => {
  const p = n.trim().split(/\s+/);
  return p.length > 1 ? { nombre: p.slice(0, -1).join(" "), apellido: p[p.length - 1] } : { nombre: p[0] ?? "", apellido: p[0] ?? "" };
};
/** El DNI para Andreani: el documento; si sólo hay CUIT de persona (20/23/24/27), los 8 del medio. */
export function dniDe(doc: string | null, cuit: string | null): string {
  const d = (doc ?? "").replace(/\D/g, "");
  if (d.length >= 7 && d.length <= 8) return d;
  const c = (cuit ?? (d.length === 11 ? d : "")).replace(/\D/g, "");
  if (c.length === 11 && /^(20|23|24|27)/.test(c)) return c.slice(2, 10).replace(/^0/, "");
  return d || c;
}

type DatosPedido = {
  id: number; canal_id: number; estado: string; total_ars: number; costo_envio_ars: number; envio: Record<string, unknown> | null; metodo_tipo: string | null;
  cliente: string | null; email: string | null; telefono: string | null; movil: string | null; documento: string | null; cuit: string | null;
};

/** Da de alta el envío en Andreani y lo deja en el pedido. Devuelve el número de envío de Andreani. */
export async function altaAndreani(org: string, pedidoId: number): Promise<string> {
  const ya = await envioAndreaniDe(org, pedidoId);
  if (ya) throw new ErrorErp(`Este pedido ya tiene el envío de Andreani ${ya.tracking ?? String(ya.datos.pedido_id ?? "")}.`);
  const p = await una<DatosPedido>(`
    select p.id::int, p.canal_id::int, p.estado, p.total_ars::float, p.costo_envio_ars::float, p.envio, me.tipo metodo_tipo,
           cl.nombre cliente, cl.email, coalesce(cl.telefono_movil, cl.telefono) telefono, regexp_replace(cl.whatsapp, '^549([0-9]{10})$', '\\1') movil,
           cl.documento_numero documento, cl.cuit
      from pedido p left join metodo_envio me on me.id = p.metodo_envio_id left join cliente cl on cl.id = p.cliente_id
     where p.organizacion_id = $1 and p.id = $2`, [org, pedidoId]);
  if (!p) throw new ErrorErp("El pedido no existe.");
  if (["cancelado", "devuelto"].includes(p.estado)) throw new ErrorErp(`El pedido está ${p.estado}.`);
  const c = await configAndreani(org);
  const falta = faltaParaAndreani(c, "alta");
  if (falta) throw new ErrorErp(falta);
  const modalidad = modalidadDe(p.metodo_tipo);
  const env = (p.envio ?? {}) as { direccion?: Record<string, string | null> | null; sucursal_andreani?: { id?: string; nombre?: string } | null };
  const d = env.direccion ?? {};
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string).trim() : "");
  if (!s("codigo_postal") || (modalidad === "domicilio" && (!s("calle") || !s("localidad")))) {
    throw new ErrorErp("Al pedido le falta la dirección de entrega (calle, localidad y código postal).");
  }
  const sucursal = modalidad === "sucursal" ? env.sucursal_andreani?.id ?? "" : "";
  if (modalidad === "sucursal" && !sucursal) throw new ErrorErp("El pedido es «Andreani a sucursal» pero no tiene la sucursal elegida.");
  const receptor = (typeof d.receptor === "string" && d.receptor) || p.cliente || "";
  const n = partirNombre(receptor);
  const telefono = (typeof d.receptor_telefono === "string" && d.receptor_telefono) || p.movil || p.telefono || "";
  if (!n.nombre || !telefono) throw new ErrorErp("Andreani pide el nombre, el apellido y el teléfono de quien recibe: cargalos en el cliente o en la dirección de entrega.");
  const lineas = await consulta<{ variacionId: number; cantidad: number }>(
    `select variacion_id::int "variacionId", cantidad::int from pedido_linea where organizacion_id = $1 and pedido_id = $2 and variacion_id is not null`, [org, pedidoId]);
  const valor = Math.max(1, Math.round(Number(p.total_ars) - Number(p.costo_envio_ars || 0)));
  const b = await bultosDe(org, lineas, c!, valor);
  if (b.grande && modalidad === "sucursal") throw new ErrorErp("El paquete es muy grande para una sucursal de Andreani: hay que mandarlo a domicilio.");
  const lista = await contratos(org);
  const modo = modalidad === "sucursal" ? "sucursal" : b.grande ? "bigger" : "estandar";
  const contrato = contratoDe(lista, modo) ?? (modo === "estandar" ? contratoDe(lista, "bigger") : null);
  if (!contrato) throw new ErrorErp(`La cuenta de Andreani no tiene contrato para «${modo === "estandar" ? "estándar (a domicilio)" : modo}». Contratos: ${lista.map((x) => x.modo).join(", ") || "ninguno"}.`);
  const remito = String(pedidoId);
  const r = await conToken(org, (t) => api.alta(t, {
    contratoId: contrato.id, precio: Number(p.costo_envio_ars || 0), cpOrigen: c!.origen.cp, sucursalOrigen: c!.sucursalOrigen,
    destino: { calle: s("calle"), numero: s("numero") || "S/N", piso: s("piso_depto"), cp: s("codigo_postal"), localidad: s("localidad"), sucursal },
    destinatario: { nombre: n.nombre, apellido: n.apellido, telefono, dni: dniDe(p.documento, p.cuit), email: p.email ?? "" },
    bultos: b.bultos, grande: b.grande, emailComercio: c!.origen.email, remito,
  }));
  if (!r.ok) { await diagnostico(org, { que: "alta", pedido: pedidoId, motivo: r.motivo, crudo: r.crudo }); throw new ErrorErp(r.motivo); }
  const datos = {
    pedido_id: r.datos.pedidoId, remito, modo: contrato.modo, contrato: contrato.numero, alta: new Date().toISOString(),
    sucursal: modalidad === "sucursal" ? env.sucursal_andreani ?? null : null, bultos: b.bultos, grande: b.grande,
  };
  await consulta(`
    insert into envio (organizacion_id, canal_id, pedido_id, logistica, metodo, estado, tracking, transportista, receptor, direccion, costo_ars, datos_externos)
    values ($1, $2, $3, 'andreani', $4, 'ready_to_ship', $5, 'Andreani', $6, $7, $8, jsonb_build_object('andreani', $9::jsonb))`,
    [org, p.canal_id, pedidoId, modalidad === "sucursal" ? "A sucursal" : "A domicilio", r.datos.tracking, receptor || null,
      JSON.stringify(d), p.costo_envio_ars || null, JSON.stringify(datos)]);
  return r.datos.pedidoId;
}

/** Alta automática: cuando un pedido que va por Andreani (no de Mercado Libre) queda pagado, el envío se da de alta solo.
 *  Si falla, el motivo queda en las notas del pedido y sigue el botón «Despachar por Andreani». Con candado por pedido. */
export async function altaAndreaniAutomatica(org: string, pedidoId: number): Promise<string | null> {
  const p = await una<{ va: boolean }>(`
    select (ca.tipo <> 'mercadolibre' and me.tipo in ('andreani', 'andreani_sucursal') and p.estado_pago = 'pagado'
            and p.estado not in ('cancelado', 'devuelto', 'despachado', 'entregado')) va
      from pedido p join canal ca on ca.id = p.canal_id left join metodo_envio me on me.id = p.metodo_envio_id
     where p.id = $1 and p.organizacion_id = $2`, [pedidoId, org]);
  if (!p?.va) return null;
  const { anotarEnPedido } = await import("@/lib/pedidos/notas");
  return enTransaccion(async (c) => {
    await c.query("select pg_advisory_xact_lock($1::bigint)", [9_500_000_000_000 + pedidoId]);
    if (await envioAndreaniDe(org, pedidoId)) return null;
    try {
      const n = await altaAndreani(org, pedidoId);
      await anotarEnPedido(org, pedidoId, `Envío de Andreani ${n} dado de alta solo al confirmarse el pago. Falta pagarlo en Andreani PyMEs para que tenga etiqueta.`);
      return n;
    } catch (e) {
      console.error("[andreani] alta automática", org, pedidoId, e);
      await anotarEnPedido(org, pedidoId, `No se pudo dar de alta solo el envío en Andreani: ${motivoErp(e)} Usá «Despachar por Andreani» en el recuadro Envío.`);
      return null;
    }
  });
}

/** La etiqueta en PDF de un envío de Andreani (hay recién cuando el envío está pagado y tiene número de seguimiento). */
export async function etiquetaAndreani(org: string, envioId: number): Promise<{ ok: true; pdf: Uint8Array } | { ok: false; motivo: string }> {
  let e = await una<{ tracking: string | null }>("select tracking from envio where id = $1 and organizacion_id = $2 and logistica = 'andreani'", [envioId, org]);
  if (!e) return { ok: false, motivo: "Ese envío no es de Andreani." };
  if (!e.tracking) {
    await seguirEnvio(org, envioId).catch(() => null);
    e = await una<{ tracking: string | null }>("select tracking from envio where id = $1", [envioId]);
  }
  if (!e?.tracking) return { ok: false, motivo: "El envío todavía no tiene etiqueta: falta pagarlo en Andreani PyMEs (Ver envíos › Integraciones)." };
  try {
    const r = await conToken(org, (t) => api.etiqueta(t, [e!.tracking!]));
    return r.ok ? { ok: true, pdf: r.datos } : { ok: false, motivo: r.motivo };
  } catch (err) {
    return { ok: false, motivo: motivoErp(err) };
  }
}

/** Anular: la API de las cuentas PyME no anula envíos. Se marca anulado en Laucen; si ya se pagó, se anula en el portal. */
export async function anularAndreani(org: string, envioId: number): Promise<string> {
  const e = await una<{ estado: string | null; tracking: string | null }>(
    "select estado, tracking from envio where id = $1 and organizacion_id = $2 and logistica = 'andreani'", [envioId, org]);
  if (!e) throw new ErrorErp("Ese envío no es de Andreani.");
  if (e.estado && e.estado !== "ready_to_ship") throw new ErrorErp("El envío ya salió: no se puede anular.");
  await consulta(`update envio set estado = 'cancelled', actualizado_ts = now(),
                         datos_externos = jsonb_set(datos_externos, '{andreani,anulado}', to_jsonb(now()::text)) where id = $1`, [envioId]);
  return e.tracking
    ? `Envío de Andreani anulado en Laucen. Como ya estaba pagado, anulalo también en Andreani PyMEs (${e.tracking}).`
    : "Envío de Andreani anulado en Laucen. Como no se pagó, Andreani no lo va a procesar.";
}

// ── Seguimiento ──────────────────────────────────────────

/** Aplica lo que informa Andreani a un envío y a su pedido (en camino → despachado; entregado → entregado). */
async function aplicar(org: string, e: { id: number; pedido_id: number | null; estado: string | null; tracking: string | null; datos: Record<string, unknown> }, a: api.EnvioAndreani): Promise<string | null> {
  const estado = api.estadoLaucen(a.estadoTracking, a.tracking);
  const ahora = new Date().toISOString();
  const d = e.datos;
  const hist = Array.isArray(d.historial) ? (d.historial as { estado: string; fecha: string }[]) : [];
  const etiquetaEstado = a.estadoTracking ?? (a.tracking ? "Pagado" : a.estado);
  const nuevoHist = etiquetaEstado && hist[hist.length - 1]?.estado !== etiquetaEstado ? [...hist, { estado: etiquetaEstado, fecha: a.trackingActualizado ?? a.actualizado ?? ahora }].slice(-30) : hist;
  const parche = {
    pagado: d.pagado ?? (a.tracking ? ahora : null),
    en_camino: d.en_camino ?? (estado !== "ready_to_ship" ? ahora : null),
    entregado: d.entregado ?? (estado === "delivered" ? ahora : null),
    estado_andreani: a.estadoTracking, estado_api: a.estado, error: a.error, precio: a.precio, historial: nuevoHist, leido: ahora, ultimo_error: null,
  };
  await consulta(`
    update envio set estado = $2, tracking = coalesce($3, tracking), subestado = $4, actualizado_ts = now(),
           datos_externos = jsonb_set(datos_externos, '{andreani}', coalesce(datos_externos -> 'andreani', '{}') || $5::jsonb)
     where id = $1`,
    [e.id, estado, a.tracking, (a.estadoTracking ?? (a.tracking ? null : "Falta pagarlo en Andreani PyMEs"))?.slice(0, 120) ?? null, JSON.stringify(parche)]);
  if (e.pedido_id && estado !== e.estado) {
    const p = await una<{ estado: string }>("select estado from pedido where id = $1 and organizacion_id = $2", [e.pedido_id, org]);
    try {
      if ((estado === "shipped" || estado === "delivered") && p && ["pagado", "en_preparacion", "preparado"].includes(p.estado)) {
        await cambiarEstado(org, e.pedido_id, "despachado", "sistema", "Andreani: en camino");
      }
      if (estado === "delivered" && p && p.estado !== "entregado" && !["nuevo", "cancelado", "devuelto"].includes(p.estado)) {
        await cambiarEstado(org, e.pedido_id, "entregado", "sistema", "Andreani: entregado");
      }
    } catch (err) {
      console.error("[andreani] estado del pedido", e.pedido_id, err instanceof Error ? err.message : err);
    }
  }
  return estado;
}

type EnvioFila = { id: number; pedido_id: number | null; estado: string | null; tracking: string | null; datos: Record<string, unknown> };

/** Lee de Andreani por dónde anda un envío. Devuelve el estado. */
export async function seguirEnvio(org: string, envioId: number): Promise<string | null> {
  const e = await una<EnvioFila>(`select id::int, pedido_id::int, estado, tracking, coalesce(datos_externos -> 'andreani', '{}') datos
                                    from envio where id = $1 and organizacion_id = $2 and logistica = 'andreani'`, [envioId, org]);
  if (!e) return null;
  const remito = String(e.datos.remito ?? e.pedido_id ?? "");
  const r = await conToken(org, (t) => api.envios(t, [remito]));
  if (!r.ok) {
    await consulta("update envio set datos_externos = jsonb_set(datos_externos, '{andreani,ultimo_error}', to_jsonb($2::text)) where id = $1", [envioId, r.motivo.slice(0, 300)]);
    return e.estado;
  }
  const a = r.datos.find((x) => x.remito === remito && (!e.datos.pedido_id || !x.pedidoId || x.pedidoId === String(e.datos.pedido_id))) ?? r.datos.find((x) => x.remito === remito);
  return a ? aplicar(org, e, a) : e.estado;
}

/** El barrido: los envíos de Andreani que no terminaron (de los últimos 60 días), de a 100 por cuenta. */
export async function barrerAndreani(hastaMs: number): Promise<{ revisados: number; cambiaron: number }> {
  const envios = await consulta<EnvioFila & { org: string }>(`
    select e.id::int, e.organizacion_id org, e.pedido_id::int, e.estado, e.tracking, coalesce(e.datos_externos -> 'andreani', '{}') datos from envio e
     where e.logistica = 'andreani' and coalesce(e.estado, '') not in ('delivered', 'cancelled', 'returned') and e.creado_ts > now() - interval '60 days'
     order by e.actualizado_ts limit 300`);
  let revisados = 0, cambiaron = 0;
  const porOrg = new Map<string, typeof envios>();
  for (const e of envios) porOrg.set(e.org, [...(porOrg.get(e.org) ?? []), e]);
  for (const [org, lista] of porOrg) {
    for (let i = 0; i < lista.length; i += 100) {
      if (Date.now() > hastaMs) return { revisados, cambiaron };
      const tanda = lista.slice(i, i + 100);
      try {
        const r = await conToken(org, (t) => api.envios(t, tanda.map((e) => String(e.datos.remito ?? e.pedido_id ?? ""))));
        if (!r.ok) { console.error("[andreani] seguimiento", org, r.motivo); continue; }
        for (const e of tanda) {
          const remito = String(e.datos.remito ?? e.pedido_id ?? "");
          const a = r.datos.find((x) => x.remito === remito);
          revisados++;
          if (!a) continue;
          const nuevo = await aplicar(org, e, a);
          if (nuevo !== e.estado) cambiaron++;
        }
      } catch (err) {
        console.error("[andreani] seguimiento", org, err instanceof Error ? err.message : err);
      }
    }
  }
  return { revisados, cambiaron };
}
