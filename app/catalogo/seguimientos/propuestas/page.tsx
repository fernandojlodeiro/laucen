// Catálogo › Seguimientos › Propuestas pendientes (pedido de Fer, 23/10): todo lo que la regla de precio (en modo
// «Proponer») dejó esperando «Aplicar», en una sola lista, para aplicar o descartar producto por producto o todo junto.

import Link from "next/link";
import { consulta } from "@/lib/erp/base";
import FotosProducto from "@/app/componentes/FotosProducto";
import { BotonTarea } from "@/app/componentes/TareasFondo";
import Pestanas from "@/app/componentes/Pestanas";
import { entrarErp, Pantalla, Avisos, CAJA_TABLA, TABLA, THEAD, TH, THN, TR, TD, TDN } from "@/app/componentes/erp";
import { PRIMARIO, SUAVE } from "@/app/botones";
import { basesPiso } from "@/lib/seguimiento/piso";
import { pisoDe } from "@/lib/seguimiento/regla-calculo";
import { formatearNumero } from "@/lib/numeros";
import { fechaHora } from "@/app/ventas/formato";
import { accionAplicarPropuesta, accionDescartarPropuesta } from "@/app/catalogo/productos/acciones-seguimiento";
import { accionAplicarTodas, accionDescartarTodas } from "./acciones";

export const dynamic = "force-dynamic";

const pesos = (n: number) => `$ ${formatearNumero(Math.round(n), "pesos")}`;

type Fila = { producto_id: number; sku_base: string; titulo: string; fotos: string[] | null; sku: string; antes: number; nuevo: number; referencia: string | null; ts: Date; piso: number | null; piso_margen: number | null; variacion_id: number };

export default async function Propuestas({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; ver?: string }> }) {
  const s = await entrarErp("productos_ver");
  const sp = await searchParams;
  // De dónde sale la propuesta (Fer, 4/12): la regla de precio, o una planilla de precios cargada aparte.
  const ver = sp.ver === "regla" || sp.ver === "planilla" ? sp.ver : null;
  const cuentas = await consulta<{ planilla: boolean; n: number }>(`
    select a.referencia like 'Planilla%' planilla, count(distinct a.producto_id)::int n from seguimiento_ajuste a
     where a.organizacion_id = $1 and a.estado = 'propuesto' group by 1`, [s.org.id]);
  const cuenta = (pl: boolean) => cuentas.find((c) => c.planilla === pl)?.n ?? 0;
  const filas = await consulta<Fila>(`
    select a.producto_id::int, p.sku_base, p.titulo, (select array_agg(pf.url order by pf.orden, pf.id) from producto_foto pf where pf.producto_id = p.id) fotos,
           v.sku, a.antes_ars::float8 antes, a.nuevo_ars::float8 nuevo, a.referencia, a.ts, r.piso::float8 piso, r.piso_margen_pct::float8 piso_margen, v.id::int variacion_id
      from seguimiento_ajuste a join producto p on p.id = a.producto_id join variacion v on v.id = a.variacion_id
      left join seguimiento_regla r on r.organizacion_id = a.organizacion_id and r.producto_id = a.producto_id
     where a.organizacion_id = $1 and a.estado = 'propuesto'
       and ($2::text is null or coalesce(a.referencia like 'Planilla%', false) = ($2 = 'planilla'))
     order by abs(a.nuevo_ars - a.antes_ars) / nullif(a.antes_ars, 0) desc, p.sku_base, v.sku`, [s.org.id, ver]);
  // Con piso por margen, el de hoy (costo al dólar del día), como lo calcula la regla.
  const bases = await basesPiso(s.org.id, filas.filter((f) => f.piso_margen != null).map((f) => f.variacion_id));
  for (const f of filas) if (f.piso_margen != null) f.piso = pisoDe({ piso: f.piso, pisoMargen: f.piso_margen }, bases.get(f.variacion_id));
  const productos = new Set(filas.map((f) => f.producto_id)).size;
  const vistos = new Set<number>();

  return (
    <Pantalla titulo={`Propuestas pendientes (${productos})`} camino={[{ texto: "Propuestas pendientes" }]}
      subtitulo="Lo que quedó esperando un clic: el cambio de la Clásica de cada producto que propuso la regla de precio (en «Proponer el cambio y esperar mi clic») o que sale de una planilla de precios. Aplicar cambia la lista Clásicas; desde ahí, el esquema de precios lo lleva a las cuentas y planes."
      acciones={productos > 0 ? <>
        <BotonTarea accion={accionAplicarTodas} tipo="seguimiento-propuestas" clase={PRIMARIO} campos={ver ? { ver } : {}}
          texto={`Aplicar ${ver ? "estas" : "todas"} (${productos})`}
          pregunta={`¿Cambiar la Clásica de los ${productos} productos? Va a Mercado Libre.`} />
        <BotonTarea accion={accionDescartarTodas} tipo="seguimiento-propuestas" clase={SUAVE} campos={ver ? { ver } : {}}
          texto={`Descartar ${ver ? "estas" : "todas"}`} pregunta={`¿Descartar las ${productos} propuestas?`} />
      </> : null}>
      <Avisos sp={sp} />
      <Pestanas items={[
        { href: "/catalogo/seguimientos/propuestas", texto: "Todas", cuenta: cuenta(true) + cuenta(false), activa: !ver },
        { href: "/catalogo/seguimientos/propuestas?ver=regla", texto: "De la regla", cuenta: cuenta(false), activa: ver === "regla" },
        { href: "/catalogo/seguimientos/propuestas?ver=planilla", texto: "De una planilla", cuenta: cuenta(true), activa: ver === "planilla" },
      ]} />
      <div className={CAJA_TABLA}>
        <table className={TABLA}>
          <thead className={THEAD}>
            <tr><th className={TH}>Producto</th><th className={THN} title="La Clásica de hoy">Clásica</th><th className={THN}>Propuesta</th>
              <th className={THN}>Cambio</th><th className={THN} title="La regla nunca baja de acá">Piso</th><th className={TH}>Contra quién</th>
              <th className={THN}>Desde</th><th /></tr>
          </thead>
          <tbody>
            {filas.length === 0 && <tr><td colSpan={8} className={`${TD} text-[#5C6B76]`}>No hay propuestas esperando.</td></tr>}
            {filas.map((f, i) => {
              const primera = !vistos.has(f.producto_id);
              vistos.add(f.producto_id);
              const d = f.nuevo - f.antes, pct = f.antes ? (d / f.antes) * 100 : 0;
              return (
                <tr key={i} className={TR}>
                  <td className={`${TD} max-w-80`}>
                    <span className="inline-flex items-center gap-2 align-middle">
                      <FotosProducto fotos={f.fotos} titulo={f.titulo} />
                      <Link href={`/catalogo/productos/${f.producto_id}?seccion=seguimiento`} className="font-mono text-[#16577F] hover:underline whitespace-nowrap">{f.sku}</Link>
                    </span>
                    <span className="block text-[10px] text-[#5C6B76] line-clamp-2" title={f.titulo}>{f.titulo}</span>
                  </td>
                  <td className={TDN}>{pesos(f.antes)}</td>
                  <td className={`${TDN} font-semibold`}>{pesos(f.nuevo)}</td>
                  <td className={`${TDN} whitespace-nowrap ${d < 0 ? "text-[#C03420]" : "text-[#1F6E4A]"}`}>
                    {d < 0 ? "▼" : "▲"} {pesos(Math.abs(d))} <span className="block text-[10px]">{Math.abs(pct).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %</span>
                  </td>
                  <td className={TDN}>{f.piso != null ? pesos(f.piso) : "—"}{f.piso_margen != null && <span className="block text-[10px] text-[#5C6B76]">{f.piso_margen.toLocaleString("es-AR")} % s/costo</span>}</td>
                  <td className={`${TD} text-[11px] max-w-56`}>{f.referencia ?? "—"}</td>
                  <td className={`${TDN} whitespace-nowrap text-[11px]`}>{fechaHora(f.ts)}</td>
                  <td className={`${TD} text-right whitespace-nowrap`}>
                    {primera && (
                      <span className="inline-flex gap-1">
                        <form action={accionAplicarPropuesta}><input type="hidden" name="producto_id" value={f.producto_id} /><input type="hidden" name="volver" value="propuestas" /><button className={PRIMARIO}>Aplicar</button></form>
                        <form action={accionDescartarPropuesta}><input type="hidden" name="producto_id" value={f.producto_id} /><input type="hidden" name="volver" value="propuestas" /><button className={SUAVE}>Descartar</button></form>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Pantalla>
  );
}
