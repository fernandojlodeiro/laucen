// Resumen del checkout: cotiza el carrito con el envío y el medio elegidos
// (lib/tienda/cotizar.ts, la misma cuenta que usa comprar) y además el costo
// de cada método de envío, para mostrarlo al lado de cada opción.

import { consulta } from "@/lib/erp/base";
import { cotizar } from "@/lib/tienda/cotizar";
import { ahorroPreventa } from "@/lib/tienda/cotizar";
import type { LineaCarrito } from "@/lib/tienda/cotizar";
import type { Tienda } from "@/lib/tienda/tienda";
import { configPreventa } from "@/lib/preventa";
import { TIPOS_ENVIO } from "@/app/config/envios/comun";

export type MetodoEnvio = { id: number; tipo: string; nombre: string; plazo: string | null; instrucciones: string | null; disponible: boolean };

/** Métodos de envío activos del canal (o generales). Un tipo que todavía no anda (TIPOS_ENVIO) va deshabilitado. */
export async function metodosEnvio(t: Tienda): Promise<MetodoEnvio[]> {
  const filas = await consulta<Omit<MetodoEnvio, "disponible">>(`
    select id::int, tipo, nombre, plazo, instrucciones from metodo_envio
     where organizacion_id = $1 and activo and (canal_id is null or canal_id = $2) order by orden, id`, [t.organizacionId, t.canalId]);
  return filas.map((m) => ({ ...m, disponible: (TIPOS_ENVIO as Record<string, { disponible: boolean }>)[m.tipo]?.disponible ?? true }));
}

export type Eleccion = { metodoEnvioId: number | null; medio: string | null; provincia: string | null; codigoPostal?: string | null; cuotas?: number | null };

export type Resumen = {
  /** subtotal de cada línea a precio de venta (los descuentos van aparte, en `descuentos`). */
  lineas: { variacionId: number; titulo: string; foto: string | null; cantidad: number; subtotal: number }[];
  subtotal: number;
  descuentos: { nombre: string; importe: number }[];
  envio: { nombre: string | null; costo: number; bonificado: boolean; aConvenir: boolean; sinCp?: boolean } | null;
  total: number;
  sinStock: string[];
  /** Costo de cada método de envío (null si no se pudo calcular). */
  costos: Record<number, { costo: number; bonificado: boolean; aConvenir: boolean; sinCp?: boolean; plazoDias?: number | null } | null>;
  moneda: "ARS" | "USD";
  /** Planes de cuotas de la compra con tarjeta de crédito (esquema de cuotas prendido), o null. */
  cuotas: { planes: { cuotas: number; interes_pct: number }[]; productos: number; descuentoPorCuotas: Record<number, number>; elegidas: number } | null;
  /** Preventa: cuándo llega, si se mezcla con productos en stock (dos pedidos, se paga todo) y la seña posible. */
  /** Lo que se ahorra por comprar en preventa (ya está descontado en el subtotal: se muestra aparte). */
  ahorroPreventa: { importe: number; pct: number | null } | null;
  preventa: { llegada: string; mezcla: boolean; variasOrdenes: boolean; senaPct: number; sena: number } | null;
};

export async function resumir(t: Tienda, carrito: LineaCarrito[], e: Eleccion, metodos?: MetodoEnvio[]): Promise<Resumen> {
  const lista = metodos ?? await metodosEnvio(t);
  const elegido = lista.find((m) => m.id === e.metodoEnvioId && m.disponible);
  const op = { medio: e.medio, cuotas: e.cuotas ?? null, provincia: e.provincia, codigoPostal: e.codigoPostal ?? null };
  const cot = await cotizar(t, carrito, { ...op, metodoEnvioId: elegido?.id ?? null });
  const costoDe = (x: NonNullable<typeof cot.envio>) => ({ costo: x.costo, bonificado: x.bonificado, aConvenir: x.aConvenir, sinCp: x.sinCp, plazoDias: x.plazoDias ?? null });
  const costos: Resumen["costos"] = {};
  await Promise.all(lista.filter((m) => m.disponible).map(async (m) => {
    if (m.id === elegido?.id && cot.envio) { costos[m.id] = costoDe(cot.envio); return; }
    try {
      const c = await cotizar(t, carrito, { ...op, metodoEnvioId: m.id });
      costos[m.id] = c.envio ? costoDe(c.envio) : null;
    } catch {
      costos[m.id] = null;
    }
  }));
  return {
    lineas: cot.lineas.map((l) => ({ variacionId: l.variacionId, titulo: l.titulo, foto: l.foto, cantidad: l.cantidad, subtotal: Math.round(l.ventaUnit * l.cantidad * 100) / 100 })),
    subtotal: cot.subtotal, descuentos: cot.descuentos, ahorroPreventa: ahorroPreventa(cot.lineas),
    envio: cot.envio ? { nombre: cot.envio.nombre, costo: cot.envio.costo, bonificado: cot.envio.bonificado, aConvenir: cot.envio.aConvenir, sinCp: cot.envio.sinCp } : null,
    total: cot.total, sinStock: cot.sinStock, costos, moneda: t.moneda, cuotas: cot.cuotas,
    preventa: cot.preventa ? await (async () => {
      const pct = (await configPreventa(t.organizacionId)).senaPct;
      const productos = cot.lineas.filter((l) => l.preventa).reduce((x, l) => x + l.finalUnit * l.cantidad, 0);
      return { llegada: cot.preventa!.llegada, mezcla: cot.preventa!.mezcla, variasOrdenes: cot.preventa!.variasOrdenes, senaPct: pct, sena: Math.round(productos * pct) / 100 };
    })() : null,
  };
}
