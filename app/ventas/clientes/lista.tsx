// Clientes como lista configurable (lib/listas/tipos.ts): catálogo de campos y
// la consulta con los filtros de la pantalla (la comparten la pantalla y su Excel).

import { verTodo } from "@/lib/ver-todo";
import Link from "next/link";
import { url } from "@/app/componentes/erp";
import { parametroBusqueda, sqlBusqueda, terminosBusqueda, type CampoBusqueda } from "@/lib/busqueda";
import { cuitLegible } from "@/lib/cuit";
import { telefonoConAclaracion, telefonoLegible } from "@/lib/telefono";
import { campoFecha, traducido, type Campo, type Lista, type SP } from "@/lib/listas/tipos";
import { TIPOS_CLIENTE, CONDICIONES_IVA, ACCESOS_MAYORISTA, etiqueta } from "@/app/ventas/formato";

export function filtrosClientes(sp: SP) {
  return {
    q: sp.q?.trim() ?? "",
    comienza: sp.contiene !== "1",
    tipo: sp.tipo === "mayorista" || sp.tipo === "consumidor_final" ? sp.tipo : "",
    // El acceso a la sección mayorista: solicitado, habilitado o «con» (cualquiera de los dos).
    acceso: sp.acceso === "solicitado" || sp.acceso === "habilitado" || sp.acceso === "con" ? sp.acceso : "",
  };
}

/** Los campos de texto del cliente (alias `a`) donde buscan los buscadores: Clientes, Pedidos y el
 *  "Cliente" de Nuevo pedido. CUIT, documento y teléfonos, como números (lib/busqueda.ts). */
export function camposCliente(a: string): CampoBusqueda[] {
  return [
    `${a}.id::text`, `${a}.nombre`, `${a}.razon_social`, `${a}.nombre_pila`, `${a}.apellido`, `${a}.email`, `${a}.apodo_ml`,
    `${a}.documento_tipo`, { num: `${a}.documento_numero` }, { num: `${a}.cuit` }, { num: `${a}.telefono` }, `${a}.telefono_aclaracion`,
    { num: `${a}.whatsapp` }, `${a}.notas`,
  ];
}

/** Un filtro previo rápido (Fer, 7/10: 105.000 clientes): cada término tiene que aparecer en
 *  cliente.busqueda (todos los datos de camposCliente juntos, en minúsculas, con los números
 *  también sin guiones), que tiene un índice de trigramas. Va además de sqlBusqueda, que decide
 *  el criterio fino: sólo achica las filas que hay que revisar. Agrega sus valores a `valores`. */
export function prefiltroCliente(a: string, q: string, valores: unknown[]): string {
  const conds = terminosBusqueda(q).map((t) => {
    const esc = (x: string) => `%${x.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    valores.push(esc(t));
    const texto = `${a}.busqueda like $${valores.length}`;
    const digitos = t.replace(/\D/g, "");
    if (!digitos || digitos === t) return texto;
    valores.push(esc(digitos));
    return `(${texto} or ${a}.busqueda like $${valores.length})`;
  });
  return conds.length ? conds.join(" and ") : "true";
}

/** Lo mismo para la pantalla Clientes, que busca también en las direcciones: los clientes
 *  candidatos son los que tienen el término más largo en sus datos o en alguna dirección
 *  (los dos con índice); después sqlBusqueda decide el criterio fino. */
export function prefiltroClienteConDirecciones(a: string, q: string, valores: unknown[]): string {
  const t = [...terminosBusqueda(q)].sort((x, y) => y.length - x.length)[0];
  if (!t) return "true";
  const esc = (x: string) => `%${x.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  valores.push(esc(t));
  const n = valores.length;
  const digitos = t.replace(/\D/g, "");
  let m = 0;
  if (digitos && digitos !== t) { valores.push(esc(digitos)); m = valores.length; }
  const cond = (col: string) => `(${col} like $${n}${m ? ` or ${col} like $${m}` : ""})`;
  return `${a}.id in (select id from cliente where ${cond("busqueda")} union select cliente_id from cliente_direccion where ${cond("busqueda")})`;
}

/** Además, en la pantalla Clientes: los datos de sus direcciones. */
const BUSCA_EN: CampoBusqueda[] = [
  ...camposCliente("c"),
  {
    de: "select 1 from cliente_direccion d where d.cliente_id = c.id",
    campos: ["d.etiqueta", "d.calle", "d.numero", "d.piso_depto", "d.localidad", "d.provincia", "d.codigo_postal", "d.pais",
      "d.receptor", { num: "d.receptor_telefono" }, "d.referencia"],
  },
];

// Sus pedidos como los ve quien mira: sin «Ver todo», las ventas sin factura no cuentan (lib/ver-todo.ts).
const deSusPedidos = (ve: boolean) => `from pedido p where p.cliente_id = c.id${ve ? "" : " and not p.sin_factura"}`;
const deDireccion = (col: string) => `(select d.${col} from cliente_direccion d where d.cliente_id = c.id order by d.principal desc, d.id limit 1)`;

const camposDeClientes = (ve: boolean): Campo[] => {
const PEDIDOS = `(select count(*) ${deSusPedidos(ve)})`;
const ULTIMO = `(select max(p.fecha) ${deSusPedidos(ve)})`;
return [
  { clave: "id", titulo: "N.º", sql: "c.id::int", formato: "entero", desc: false, celda: (f) => <Link href={`/ventas/clientes/${f.id}`} className="hover:underline text-[#5C6B76]">{f.id}</Link> },
  { clave: "nombre", titulo: "Nombre", sql: "c.nombre", ancho: 30, celda: (f) => <Link href={`/ventas/clientes/${f.id}`} className="font-semibold text-[#16577F] hover:underline">{f.nombre}</Link> },
  { clave: "razon_social", titulo: "Razón social", sql: "c.razon_social", ancho: 30 },
  { clave: "nombre_pila", titulo: "Nombre del contacto", sql: "c.nombre_pila" },
  { clave: "apellido", titulo: "Apellido del contacto", sql: "c.apellido" },
  {
    clave: "tipo", titulo: "Tipo", sql: "c.tipo", valor: traducido("tipo", TIPOS_CLIENTE),
    celda: (f) => <Link href={url("/ventas/clientes", { tipo: f.tipo })} className="hover:text-[#16577F] hover:underline">{etiqueta(TIPOS_CLIENTE, f.tipo)}</Link>,
  },
  {
    clave: "acceso_mayorista", titulo: "Acceso mayorista", sql: "c.acceso_mayorista", valor: traducido("acceso_mayorista", ACCESOS_MAYORISTA),
    celda: (f) => f.acceso_mayorista
      ? <Link href={url("/ventas/clientes", { acceso: f.acceso_mayorista })} className="hover:text-[#16577F] hover:underline">{etiqueta(ACCESOS_MAYORISTA, f.acceso_mayorista)}</Link>
      : "—",
  },
  campoFecha("acceso_mayorista_ts", "Acceso mayorista desde", "c.acceso_mayorista_ts"),
  { clave: "documento", titulo: "Documento", sql: "nullif(concat_ws(' ', c.documento_tipo, c.documento_numero), '')", orden: "c.documento_numero", celda: (f) => <span className="whitespace-nowrap">{f.documento ?? "—"}</span> },
  { clave: "documento_numero", titulo: "Número de documento", sql: "c.documento_numero" },
  { clave: "cuit", titulo: "CUIT / CUIL", sql: "c.cuit", valor: (f) => (f.cuit ? cuitLegible(f.cuit as string) : null) },
  { clave: "iva", titulo: "Condición IVA", sql: "c.condicion_iva", valor: traducido("iva", CONDICIONES_IVA) },
  { clave: "email", titulo: "Mail", sql: "c.email", ancho: 28, celda: (f) => f.email ? <a href={`mailto:${f.email}`} className="hover:text-[#16577F] hover:underline">{f.email}</a> : "—" },
  {
    clave: "telefono", titulo: "Teléfono", sql: "c.telefono", usa: ["telefono_aclaracion"],
    valor: (f) => telefonoConAclaracion(f.telefono, f.telefono_aclaracion) || null,
    celda: (f) => <span className="whitespace-nowrap">{telefonoConAclaracion(f.telefono, f.telefono_aclaracion) || "—"}</span>,
  },
  { clave: "telefono_aclaracion", titulo: "Interno / aclaración del teléfono", sql: "c.telefono_aclaracion" },
  { clave: "whatsapp", titulo: "WhatsApp", sql: "c.whatsapp", valor: (f) => (f.whatsapp ? telefonoLegible(f.whatsapp as string) : null) },
  { clave: "apodo_ml", titulo: "Apodo en Mercado Libre", sql: "c.apodo_ml" },
  { clave: "lista", titulo: "Lista de precios", sql: "(select l.nombre from lista_precios l where l.id = c.lista_precios_id)" },
  { clave: "cuenta_corriente", titulo: "Cuenta corriente", sql: "c.cuenta_corriente", formato: "sino" },
  { clave: "calle", titulo: "Dirección", sql: `nullif(concat_ws(' ', ${deDireccion("calle")}, ${deDireccion("numero")}, ${deDireccion("piso_depto")}), '')`, orden: false, ancho: 30 },
  { clave: "localidad", titulo: "Localidad", sql: deDireccion("localidad") },
  { clave: "provincia", titulo: "Provincia", sql: deDireccion("provincia") },
  { clave: "codigo_postal", titulo: "Código postal", sql: deDireccion("codigo_postal") },
  {
    clave: "pedidos", titulo: "Pedidos", sql: `${PEDIDOS}::int`, orden: PEDIDOS, formato: "entero",
    celda: (f) => f.pedidos ? <Link href={url("/ventas/pedidos", { cliente: f.id })} className="text-[#16577F] hover:underline">{f.pedidos}</Link> : "0",
  },
  {
    clave: "comprado", titulo: "Total comprado", formato: "pesos",
    sql: `(select coalesce(sum(p.total_ars), 0)::float ${deSusPedidos(ve)} and p.estado not in ('presupuesto', 'cancelado', 'devuelto'))`,
    sqlUsd: `(select coalesce(sum(p.total_usd), 0)::float ${deSusPedidos(ve)} and p.estado not in ('presupuesto', 'cancelado', 'devuelto'))`,
  },
  campoFecha("ultimo", "Último pedido", ULTIMO),
  campoFecha("creado", "Alta", "c.creado_ts"),
  { clave: "notas", titulo: "Notas", sql: "c.notas", orden: false, ancho: 40 },
];
};

export const LISTA_CLIENTES: Lista = {
  pantalla: "clientes",
  titulo: "Clientes",
  ruta: "/ventas/clientes",
  permiso: "clientes_ver",
  vistas: true,
  porDefecto: "nombre",
  campos: async () => camposDeClientes(await verTodo()),
  enPantalla: ["id", "nombre", "tipo", "documento", "iva", "email", "telefono", "pedidos", "ultimo"],
  siempre: "c.id::int id",
  consulta: async (ctx, sp) => {
    const { q, comienza, tipo, acceso } = filtrosClientes(sp);
    const valores: unknown[] = [ctx.org];
    const donde = ["c.organizacion_id = $1"];
    if (tipo) { valores.push(tipo); donde.push(`c.tipo = $${valores.length}`); }
    if (acceso === "con") donde.push("c.acceso_mayorista is not null");
    else if (acceso) { valores.push(acceso); donde.push(`c.acceso_mayorista = $${valores.length}`); }
    if (q) {
      donde.push(prefiltroClienteConDirecciones("c", q, valores));
      valores.push(parametroBusqueda(q, comienza)); donde.push(sqlBusqueda(`$${valores.length}`, BUSCA_EN));
    }
    return { desde: "cliente c", donde: donde.join(" and "), valores, orden: "c.nombre, c.id" };
  },
};
