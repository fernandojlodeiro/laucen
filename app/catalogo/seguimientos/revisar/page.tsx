// Catálogo › Seguimientos › Para revisar (pedido de Fer, 1/12): los productos con regla de precio en los que una persona
// tiene que mirar algo: la competencia está más barata que el piso (no se le puede ganar), no queda competencia activa
// (la Clásica va al techo), la referencia tiene un precio raro o cambió quién manda. Los avisos los deja la regla cada vez
// que se revisa (lib/seguimiento/regla.ts); «Revisado» saca el producto de la lista hasta que el aviso cambie.

import Link from "next/link";
import { consulta } from "@/lib/erp/base";
import FotosProducto from "@/app/componentes/FotosProducto";
import TituloCorto from "@/app/componentes/TituloCorto";
import Pestanas from "@/app/componentes/Pestanas";
import { entrarErp, Pantalla, Avisos, Estado, CAJA_TABLA, TABLA, THEAD, TH, THN, TR, TD, TDN } from "@/app/componentes/erp";
import { PRIMARIO, SUAVE } from "@/app/botones";
import { listaClasica } from "@/lib/seguimiento/regla";
import { basesPiso } from "@/lib/seguimiento/piso";
import { AVISOS, objetivoDe, pisoDe, pisoPorMargen, textoMargen, type Aviso, type ComoRegla } from "@/lib/seguimiento/regla-calculo";
import { formatearNumero } from "@/lib/numeros";
import { fechaHora } from "@/app/ventas/formato";
import { accionAvisoRevisado, accionVolverALaRegla } from "./acciones";

export const dynamic = "force-dynamic";

const pesos = (n: number | null) => (n == null ? "—" : `$ ${formatearNumero(Math.round(n), "pesos")}`);
/** El % de ganancia sobre el costo debajo de cada precio (Fer, 2/12). */
const M = ({ t }: { t: string }) => (t ? <span className="block text-right text-[10px] text-[#5C6B76] whitespace-nowrap">{t.trim()}</span> : null);
const TONO: Record<Aviso | "cambio" | "sin_lectura", "rojo" | "amarillo" | "azul" | "gris"> = { piso: "rojo", sin_competencia: "amarillo", rara: "amarillo", cambio: "azul", sin_lectura: "gris" };

type Fila = {
  producto_id: number; variacion_id: number; sku: string; titulo: string; fotos: string[] | null; modo: string; avisos: (Aviso | "cambio" | "sin_lectura")[];
  avisos_ts: Date | null; resultado: string | null; clasica: number | null; piso: number | null; piso_margen: number | null; techo_margen: number | null;
  como: ComoRegla; diferencia: number;
  ref_vendedor: string | null; ref_precio: number | null; ref_permalink: string | null; ref_item: string | null;
};

export default async function ParaRevisar({ searchParams }: { searchParams: Promise<{ ver?: string; ok?: string; error?: string }> }) {
  const s = await entrarErp("productos_ver");
  const sp = await searchParams;
  const filas = await consulta<Fila>(`
    with lista as (select id from lista_precios where organizacion_id = $1
                    order by lower(nombre) in ('clásicas', 'clasicas', 'clásica', 'clasica') desc, orden, id limit 1)
    select r.producto_id::int, va.id::int variacion_id, va.sku, p.titulo, r.modo, r.avisos, r.avisos_ts, r.resultado,
           (select array_agg(pf.url order by pf.orden, pf.id) from producto_foto pf where pf.producto_id = p.id) fotos,
           (select pd.lista_ars from lista, precio_de($1, va.id, lista.id) pd)::float8 clasica,
           r.piso::float8 piso, r.piso_margen_pct::float8 piso_margen, r.como, r.diferencia::float8 diferencia, r.techo_margen_pct::float8 techo_margen,
           sp.vendedor ref_vendedor, sp.precio::float8 ref_precio, sp.permalink ref_permalink, sp.item_id ref_item
      from seguimiento_regla r
      join producto p on p.id = r.producto_id
      join variacion va on va.producto_id = p.id and va.es_default
      left join seguimiento_pub sp on sp.id = r.referencia_id
     where r.organizacion_id = $1 and r.modo <> 'apagada' and cardinality(r.avisos) > 0
       and (r.avisos_vistos_ts is null or r.avisos_ts > r.avisos_vistos_ts)
     order by r.avisos_ts desc nulls last, va.sku`, [s.org.id]);
  // Piso y techo de hoy (costo en dólares al dólar del día), como los calcula la regla.
  const bases = await basesPiso(s.org.id, filas.map((f) => f.variacion_id));
  // Los que una persona mandó debajo del piso (Fer, 10/12): quedan acá para acordarse, hasta «Volver a la regla».
  const lista = await listaClasica(s.org.id).catch(() => null);
  const bajos = await consulta<{ producto_id: number; variacion_id: number; sku: string; titulo: string; fotos: string[] | null; precio: number; clasica: number | null;
    piso: number | null; piso_margen: number | null; ts: Date; por: string | null }>(`
    select r.producto_id::int, va.id::int variacion_id, va.sku, p.titulo, r.bajo_piso_precio::float8 precio, r.bajo_piso_ts ts, coalesce(u.nombre, u.email) por,
           (select array_agg(pf.url order by pf.orden, pf.id) from producto_foto pf where pf.producto_id = p.id) fotos,
           (select pd.lista_ars from precio_de($1, va.id, $2::bigint) pd)::float8 clasica, r.piso::float8 piso, r.piso_margen_pct::float8 piso_margen
      from seguimiento_regla r join producto p on p.id = r.producto_id join variacion va on va.producto_id = p.id and va.es_default
      left join usuarios u on u.id::text = r.bajo_piso_por
     where r.organizacion_id = $1 and r.bajo_piso_ts is not null order by r.bajo_piso_ts desc`, [s.org.id, lista]);
  const basesBajos = await basesPiso(s.org.id, bajos.map((f) => f.variacion_id));
  const tipos = Object.keys(AVISOS) as (Aviso | "cambio" | "sin_lectura")[];
  const verBajos = sp.ver === "bajo_piso";
  const ver = tipos.includes(sp.ver as Aviso) ? (sp.ver as Aviso | "cambio" | "sin_lectura") : null;
  const muestra = ver ? filas.filter((f) => f.avisos.includes(ver)) : filas;

  return (
    <Pantalla titulo={`Para revisar (${filas.length})`} camino={[{ texto: "Para revisar" }]}
      subtitulo="Productos con regla de precio en los que conviene que una persona mire: la competencia está más barata que tu piso (la Clásica queda en el piso), no queda competencia activa (la Clásica va al techo), la referencia tiene un precio raro o cambió quién manda. «Revisado» lo saca de la lista hasta que cambie algo. En «Debajo del piso», los que se mandaron a vender debajo del piso a propósito.">
      <Avisos sp={sp} />
      <Pestanas items={[
        { href: "/catalogo/seguimientos/revisar", texto: "Todos", cuenta: filas.length, activa: !ver && !verBajos },
        ...tipos.map((t) => ({ href: `/catalogo/seguimientos/revisar?ver=${t}`, texto: AVISOS[t], cuenta: filas.filter((f) => f.avisos.includes(t)).length, activa: ver === t })),
        { href: "/catalogo/seguimientos/revisar?ver=bajo_piso", texto: "Debajo del piso", cuenta: bajos.length, activa: verBajos },
      ]} />
      {verBajos ? (
      <div className={CAJA_TABLA}>
        <p className="text-[11px] text-[#5C6B76] px-3 py-2">Los que una persona mandó a vender debajo del piso con «Vender debajo del piso». La regla no los toca hasta «Volver a la regla»: ahí, si siguen debajo del piso, suben al piso.</p>
        <table className={TABLA}>
          <thead className={THEAD}>
            <tr><th className={TH}>Producto</th><th className={THN} title="La Clásica de hoy">Clásica</th><th className={THN} title="Lo que pide la regla: margen mínimo sobre el costo, al dólar de hoy">Piso</th>
              <th className={TH}>Quién</th><th className={THN}>Desde</th><th /></tr>
          </thead>
          <tbody>
            {bajos.length === 0 && <tr><td colSpan={6} className={`${TD} text-[#5C6B76]`}>Ningún producto debajo del piso.</td></tr>}
            {bajos.map((f) => {
              const b = basesBajos.get(f.variacion_id);
              const piso = pisoDe({ piso: f.piso, pisoMargen: f.piso_margen }, b);
              return (
                <tr key={f.producto_id} className={TR}>
                  <td className={`${TD} max-w-80`}>
                    <span className="inline-flex items-center gap-2 align-middle">
                      <FotosProducto fotos={f.fotos} titulo={f.titulo} />
                      <Link href={`/catalogo/productos/${f.producto_id}?seccion=seguimiento`} className="font-mono text-[#16577F] hover:underline whitespace-nowrap">{f.sku}</Link>
                    </span>
                    <TituloCorto titulo={f.titulo} />
                  </td>
                  <td className={`${TDN} text-[#C03420] font-semibold`}>{pesos(f.clasica)}<M t={textoMargen(b, f.clasica)} /></td>
                  <td className={TDN}>{pesos(piso)}<M t={textoMargen(b, piso)} /></td>
                  <td className={TD}>{f.por ?? "—"}</td>
                  <td className={`${TDN} whitespace-nowrap text-[11px]`}>{fechaHora(f.ts)}</td>
                  <td className={`${TD} text-right`}>
                    <form action={accionVolverALaRegla}>
                      <input type="hidden" name="producto_id" value={f.producto_id} />
                      <button className={PRIMARIO} title="La regla vuelve a mandar: si sigue debajo del piso, sube al piso">Volver a la regla</button>
                    </form>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      ) : (
      <div className={CAJA_TABLA}>
        <table className={TABLA}>
          <thead className={THEAD}>
            <tr><th className={TH}>Producto</th><th className={TH}>Qué pasa</th><th className={THN} title="La Clásica de hoy">Clásica</th>
              <th className={THN} title="La regla nunca baja de acá (margen mínimo sobre el costo, al dólar de hoy)">Piso</th>
              <th className={THN} title="Adonde va la Clásica si no queda competencia activa">Techo</th>
              <th className={TH} title="La publicación que manda hoy">Referencia</th>
              <th className={THN} title="1 % (o lo que diga la regla) abajo de la referencia; sin competencia, el techo. Si queda debajo del piso, la Clásica queda en el piso">Objetivo</th>
              <th className={THN}>Desde</th><th /></tr>
          </thead>
          <tbody>
            {muestra.length === 0 && <tr><td colSpan={9} className={`${TD} text-[#5C6B76]`}>No hay nada para revisar.</td></tr>}
            {muestra.map((f) => {
              const b = bases.get(f.variacion_id);
              const piso = pisoDe({ piso: f.piso, pisoMargen: f.piso_margen }, b);
              const techo = f.techo_margen != null && b ? Math.max(pisoPorMargen(b, f.techo_margen), piso ?? 0) : null;
              // Sin competencia, el objetivo es el techo sólo si sube el precio: el techo nunca lo baja (Fer, 2/12).
              const objetivo = f.ref_precio != null ? objetivoDe(f.ref_precio, f.como, f.como === "igual" ? 0 : f.diferencia)
                : techo != null && f.clasica != null && techo > f.clasica ? techo : null;
              const bajoPiso = objetivo != null && piso != null && objetivo < piso;
              return (
                <tr key={f.producto_id} className={TR}>
                  <td className={`${TD} max-w-80`}>
                    <span className="inline-flex items-center gap-2 align-middle">
                      <FotosProducto fotos={f.fotos} titulo={f.titulo} />
                      <Link href={`/catalogo/productos/${f.producto_id}?seccion=seguimiento`} className="font-mono text-[#16577F] hover:underline whitespace-nowrap">{f.sku}</Link>
                    </span>
                    <TituloCorto titulo={f.titulo} />
                  </td>
                  <td className={TD}>
                    <span className="flex flex-wrap gap-1">{f.avisos.map((a) => <Estado key={a} texto={AVISOS[a]} tono={TONO[a]} />)}</span>
                    {f.resultado && <span className="block text-[10px] text-[#5C6B76] mt-0.5 max-w-96 line-clamp-2" title={f.resultado}>{f.resultado}</span>}
                  </td>
                  <td className={TDN}>{pesos(f.clasica)}<M t={textoMargen(b, f.clasica)} /></td>
                  <td className={TDN}>{pesos(piso)}<M t={textoMargen(b, piso)} /></td>
                  <td className={TDN}>{pesos(techo)}<M t={textoMargen(b, techo)} /></td>
                  <td className={TD}>
                    {f.ref_precio == null ? <span className="text-[#5C6B76]">ninguna activa</span> : <>
                      {f.ref_permalink
                        ? <a href={f.ref_permalink} target="_blank" rel="noopener noreferrer" className="text-[#16577F] hover:underline">{f.ref_vendedor ?? f.ref_item} ↗</a>
                        : (f.ref_vendedor ?? f.ref_item)}
                      <span className="block text-right tabular-nums">{pesos(f.ref_precio)}</span><M t={textoMargen(b, f.ref_precio)} />
                    </>}
                  </td>
                  <td className={`${TDN} ${bajoPiso ? "text-[#C03420] font-semibold" : ""}`}>{pesos(objetivo)}<M t={textoMargen(b, objetivo)} />
                    {bajoPiso && <span className="block text-[10px]">debajo del piso</span>}</td>
                  <td className={`${TDN} whitespace-nowrap text-[11px]`}>{f.avisos_ts ? fechaHora(f.avisos_ts) : "—"}</td>
                  <td className={`${TD} text-right`}>
                    <span className="inline-flex flex-col items-end gap-1">
                    <form action={accionAvisoRevisado}>
                      <input type="hidden" name="producto_id" value={f.producto_id} />
                      {ver && <input type="hidden" name="ver" value={ver} />}
                      <button className={SUAVE} title="Ya lo miré: sale de la lista hasta que cambie algo">✓ Revisado</button>
                    </form>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
    </Pantalla>
  );
}
