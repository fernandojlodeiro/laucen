// El piso de la regla de precio por margen sobre el costo (pedido de Fer, 1/12): con el costo en dólares de cada variación
// (el último costo, el de su última compra) al dólar oficial del día, y lo que cobra Mercado Libre en la Clásica: la
// comisión de la categoría de sus publicaciones (si no tiene, la general), el cargo fijo y el envío gratis por su peso.
// Las cuentas son puras (pisoPorMargen en lib/seguimiento/regla-calculo.ts); acá se juntan los datos.

import { consulta, una } from "@/lib/erp/base";
import { comisionesMl } from "@/lib/precios-ml/datos";
import type { BasePiso } from "@/lib/seguimiento/regla-calculo";

/** Los datos del piso de cada variación (null si no tiene costo en dólares o no hay dólar del día). */
export async function basesPiso(org: string, variaciones: number[]): Promise<Map<number, BasePiso | null>> {
  const salida = new Map<number, BasePiso | null>();
  if (!variaciones.length) return salida;
  const [tc, filas, cf, envios, com] = await Promise.all([
    una<{ tc: number | null }>("select tc_del_dia($1, current_date)::float8 tc", [org]),
    consulta<{ id: number; costo_usd: number | null; peso_g: number | null; categorias: string[] | null }>(`
      select va.id::int, va.costo_ultimo_usd::float8 costo_usd, p.peso_g::float8 peso_g,
             (select array_agg(distinct pu.categoria_externa) from publicacion pu join canal ca on ca.id = pu.canal_id and ca.tipo = 'mercadolibre'
               where pu.variacion_id = va.id and pu.categoria_externa is not null) categorias
        from variacion va join producto p on p.id = va.producto_id
       where va.organizacion_id = $1 and va.id = any($2::bigint[])`, [org, variaciones]),
    consulta<{ desde: number; valor: number }>(
      "select precio::float8 desde, coalesce(cargo_fijo, 0)::float8 valor from ml_costos_cargo_fijo_vigente where tipo = 'gold_special' and logistica = '-' order by precio").catch(() => []),
    consulta<{ peso_g: number; desde: number; valor: number }>(
      "select peso_g::float8, precio::float8 desde, coalesce(costo, 0)::float8 valor from ml_costos_envio_gratis_vigente where logistica = 'xd_drop_off' order by peso_g, precio").catch(() => []),
    comisionesMl(),
  ]);
  // Abajo del primer tramo del cargo fijo, vale el primero.
  const cargoFijo: [number, number][] = cf.length ? [[0, cf[0].valor], ...cf.map((x) => [x.desde, x.valor] as [number, number])] : [];
  const pesos = [...new Set(envios.map((e) => e.peso_g))].sort((a, b) => a - b);
  for (const f of filas) {
    if (!f.costo_usd || !tc?.tc) { salida.set(f.id, null); continue; }
    // La comisión de la Clásica: la mayor de las categorías de sus publicaciones; si no tiene ninguna relevada, la general.
    const pcts = (f.categorias ?? []).map((c) => com.porCategoria.get(c)?.clasica_pct).filter((x): x is number => x != null);
    // El envío del tramo de peso que le toca (de 300 g para arriba, como en la sugerencia de compra).
    const peso = pesos.find((p) => p >= Math.max(f.peso_g ?? 0, 300)) ?? pesos[pesos.length - 1];
    salida.set(f.id, {
      costoUsd: f.costo_usd, tc: tc.tc, comisionPct: pcts.length ? Math.max(...pcts) : com.general.clasica,
      cargoFijo, envio: envios.filter((e) => e.peso_g === peso).map((e) => [e.desde, e.valor]),
    });
  }
  return salida;
}
