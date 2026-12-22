// Facturación: los comprobantes emitidos (facturas y notas de crédito) con su
// estado en ARCA, filtros y reintento de los rechazados o con error.

import { puedeVerTodo } from "@/lib/ver-todo";
import { una } from "@/lib/erp/base";
import { formatear } from "@/lib/moneda";
import { BotonTarea } from "@/app/componentes/TareasFondo";
import Link from "next/link";
import RangoFechas from "@/app/componentes/RangoFechas";
import { emisoresDe, TIPOS_CBTE } from "@/lib/arca/facturar";
import { elegirRazonSocial, nombreRs } from "@/lib/razon-social";
import SelectorRazonSocial from "@/app/componentes/SelectorRazonSocial";
import { SUAVE, PRIMARIO } from "@/app/botones";
import { BotonEnviar } from "@/app/radar/Cliente";
import { entrarErp, Pantalla, Avisos, url, CAMPO, ETIQUETA } from "@/app/componentes/erp";
import { AccionesExcel, TablaVista, paginaDeVista } from "@/app/listas/piezas";
import { ESTADOS_CBTE } from "./comun";
import { LISTA_FACTURACION, filtrosFacturacion } from "./lista";
import { accionReintentar, accionPrepararFacturasMl } from "./acciones";

export const dynamic = "force-dynamic";
// Las tareas de fondo de sus botones corren hasta este tope.
export const maxDuration = 120;

type SP = { rs?: string; estado?: string; tipo?: string; desde?: string; hasta?: string; q?: string; p?: string; orden?: string; dir?: string; ok?: string; error?: string };

export default async function Facturacion({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await entrarErp("facturacion_ver");
  const sp = await searchParams;
  // Cada razón social emite sus comprobantes: se miran de una o de todas.
  const rs = await elegirRazonSocial(s.org.id, sp.rs);
  const emisor = rs.razones.find((x) => x.es_principal) ?? null;

  const { q } = filtrosFacturacion(sp);
  const ctx = { org: s.org.id, moneda: s.moneda };
  const vista = await paginaDeVista(LISTA_FACTURACION, ctx, sp);
  // Con «Ver todo»: lo autorizado de lo que se está mirando, con factura de ARCA y sin factura, por separado.
  const ve = puedeVerTodo(s);
  const base = ve ? await LISTA_FACTURACION.consulta!(ctx, sp) : null;
  const totales = base ? await una<{ fiscal: number; sin: number }>(`
    select coalesce(sum(case when c.tipo_cbte in (3, 8, 13) then -c.importe_total else c.importe_total end) filter (where not c.interno), 0)::float fiscal,
           coalesce(sum(case when c.tipo_cbte in (3, 8, 13) then -c.importe_total else c.importe_total end) filter (where c.interno), 0)::float sin
      from ${base.desde} where ${base.donde} and c.estado = 'autorizado'`, base.valores) : null;
  const volver = url("/administracion/facturacion", { estado: sp.estado, tipo: sp.tipo, desde: sp.desde, hasta: sp.hasta, q: sp.q, rs: rs.multi ? (rs.id ?? "todas") : null });
  const hayFiltro = !!(sp.estado || sp.tipo || sp.desde || sp.hasta || q || rs.id);

  return (
    <Pantalla titulo="Facturación" subtitulo="Facturas y notas de crédito electrónicas de ARCA"
      acciones={<>
        <BotonTarea accion={accionPrepararFacturasMl} tipo="facturas-a-ml" clase={SUAVE} texto="Subir a ML las facturas que faltan" />
        <AccionesExcel lista={LISTA_FACTURACION} org={s.org.id} vista={vista.activa?.id} /><Link href="/config/arca" className={SUAVE}>Configuración</Link>
        {/* Para una factura hecha fuera de Laucen (Virtual Seller); las de Laucen se anulan desde su ficha. */}
        <Link href="/administracion/facturacion/nota-credito" className={PRIMARIO}>+ Nueva nota de crédito</Link></>}>
      <Avisos sp={sp} />
      {!emisor && (
        <p className="text-xs rounded-lg px-3 py-2 mb-3 bg-[#FFF8E5] text-[#8a6100]">
          Todavía no están cargados los datos para facturar. <Link href="/config/arca" className="font-bold underline">Ir a Configuración</Link>
        </p>
      )}
      {rs.razones.filter((x) => x.ambiente === "homologacion" && (!rs.id || x.id === rs.id)).map((x) => (
        <p key={x.id} className="text-xs rounded-lg px-3 py-2 mb-3 bg-[#EEF3F8] text-[#16577F]">
          {rs.multi ? `${nombreRs(x)}: m` : "M"}odo prueba contra ARCA: los comprobantes salen pero no tienen validez fiscal.
        </p>
      ))}

      <form className="flex flex-wrap items-end gap-2 mb-3">
        {rs.multi && rs.id && <input type="hidden" name="rs" value={rs.id} />}
        {rs.multi && <SelectorRazonSocial razones={rs.razones.map((x) => ({ id: x.id, nombre: nombreRs(x) }))} valor={rs.id} />}
        <label><span className={ETIQUETA}>Estado</span>
          <select name="estado" defaultValue={sp.estado ?? ""} className={CAMPO}>
            <option value="">Todos</option>
            {Object.entries(ESTADOS_CBTE).map(([k, v]) => <option key={k} value={k}>{v.texto}</option>)}
          </select></label>
        <label><span className={ETIQUETA}>Tipo</span>
          <select name="tipo" defaultValue={sp.tipo ?? ""} className={CAMPO}>
            <option value="">Todos</option>
            {Object.entries(TIPOS_CBTE).map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)}
            {ve && <option value="sin">Sin factura</option>}
          </select></label>
        <div><span className={ETIQUETA}>Fechas</span><RangoFechas desde={sp.desde ?? ""} hasta={sp.hasta ?? ""} vacio="Todas las fechas" etiqueta="" /></div>
        <label className="flex-1 min-w-48"><span className={ETIQUETA}>Buscar</span>
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Número, receptor, documento o CAE" className={`${CAMPO} w-full`} /></label>
        <button className={PRIMARIO}>Filtrar</button>
        {hayFiltro && <Link href="/administracion/facturacion" className={SUAVE}>Limpiar</Link>}
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-xs flex flex-wrap gap-x-4">
          {totales && <>
            <span>Con factura ARCA: <b className="tabular-nums">{formatear(totales.fiscal, "ARS")}</b></span>
            <span>Sin factura: <b className="tabular-nums">{formatear(totales.sin, "ARS")}</b></span>
            <span>Total: <b className="tabular-nums">{formatear(totales.fiscal + totales.sin, "ARS")}</b></span>
          </>}
        </p>
        {vista.selector}
      </div>
      <TablaVista lista={LISTA_FACTURACION} campos={vista.campos} filas={vista.filas} total={vista.total} ctx={{ moneda: s.moneda, sp }}
        vacio={hayFiltro ? "Nada con esos filtros." : "Todavía no hay comprobantes."}
        acciones={(c) => (
          <>
            {c._estado === "autorizado" && <a href={`/administracion/facturacion/${c.id}/pdf`} target="_blank" rel="noopener" className={SUAVE}>PDF</a>}
            {(c._estado === "rechazado" || c._estado === "error") && (
              <form action={accionReintentar}>
                <input type="hidden" name="id" value={c.id} /><input type="hidden" name="volver" value={volver} />
                <BotonEnviar clase={SUAVE} corriendo="Mandando…">Reintentar</BotonEnviar>
              </form>
            )}
          </>
        )} />
    </Pantalla>
  );
}
