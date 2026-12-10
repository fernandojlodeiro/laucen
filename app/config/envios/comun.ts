// Tipos de método de envío y las 24 provincias (las claves de
// metodo_envio.tarifas; "*" = resto del país). El checkout de la tienda tiene
// que ofrecer las provincias con estos mismos nombres.

export const TIPOS_ENVIO = {
  retiro: { texto: "Retiro en el local", disponible: true },
  tarifa_fija: { texto: "Tarifa fija", disponible: true },
  por_provincia: { texto: "Por provincia", disponible: true },
  a_convenir: { texto: "A convenir", disponible: true },
  oca: { texto: "OCA a domicilio", disponible: true },
  oca_sucursal: { texto: "OCA a sucursal", disponible: true },
  andreani: { texto: "Andreani a domicilio", disponible: true },
  andreani_sucursal: { texto: "Andreani a sucursal", disponible: true },
} as const;
export type TipoEnvio = keyof typeof TIPOS_ENVIO;
export const esTipoEnvio = (x: unknown): x is TipoEnvio => typeof x === "string" && Object.hasOwn(TIPOS_ENVIO, x);

export const PROVINCIAS = [
  "Buenos Aires", "Ciudad Autónoma de Buenos Aires", "Catamarca", "Chaco", "Chubut", "Córdoba", "Corrientes", "Entre Ríos",
  "Formosa", "Jujuy", "La Pampa", "La Rioja", "Mendoza", "Misiones", "Neuquén", "Río Negro", "Salta", "San Juan", "San Luis",
  "Santa Cruz", "Santa Fe", "Santiago del Estero", "Tierra del Fuego", "Tucumán",
] as const;

/** Cómo se sigue el envío (Fer, 7/10): automático = lo informa el transportista (OCA, Andreani);
 *  manual = se marca con los botones del pedido (cadetería, envío propio, retiro). */
export const SEGUIMIENTOS = { automatico: "Automático (lo informa el transportista)", manual: "Manual (con los botones del pedido)" } as const;
export type Seguimiento = keyof typeof SEGUIMIENTOS;
/** Los tipos que informan solos por dónde anda el envío. */
export const conSeguimientoAutomatico = (tipo: string) => transportistaDe(tipo) != null;

/** El transportista que cotiza y lleva un tipo de envío (null = ninguno: retiro, tarifa propia, a convenir). */
export function transportistaDe(tipo: string | null | undefined): "oca" | "andreani" | null {
  if (tipo === "oca" || tipo === "oca_sucursal") return "oca";
  if (tipo === "andreani" || tipo === "andreani_sucursal") return "andreani";
  return null;
}
/** Los tipos en que el comprador retira en una sucursal del transportista. */
export const esASucursal = (tipo: string | null | undefined) => tipo === "oca_sucursal" || tipo === "andreani_sucursal";
export const NOMBRE_TRANSPORTISTA = { oca: "OCA", andreani: "Andreani" } as const;
