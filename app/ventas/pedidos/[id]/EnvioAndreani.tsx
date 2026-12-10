// El recuadro de Andreani en la ficha del pedido (orden #1200): sin envío, el botón
// «Despachar por Andreani» (lo da de alta en Andreani); con envío, el número de
// Andreani, el aviso de pagarlo en Andreani PyMEs mientras no tenga número de
// seguimiento, la etiqueta (ya pagado), lo que informa Andreani, «Actualizar
// seguimiento» y, mientras no salió, «Anular». Todo corre de fondo.

import { BotonTarea } from "@/app/componentes/TareasFondo";
import { PRIMARIO, SUAVE, BORRAR } from "@/app/botones";
import { PORTAL_ENVIOS } from "@/lib/andreani/api";
import { accionAltaAndreani, accionSeguirAndreani, accionAnularAndreani } from "./acciones";

type Paso = { estado: string; fecha: string | null };

const fechaCorta = (d: string | null) => d ? new Date(d).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

export default function EnvioAndreani({ pid, envio, sucursal }: {
  pid: number; sucursal: string | null;
  envio: { id: number; estado: string | null; tracking: string | null; datos: Record<string, unknown> } | null;
}) {
  const campos = { pedido_id: String(pid) };
  if (!envio) {
    return (
      <div className="mt-3 pt-3 border-t border-[#E3E9F0] flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-[#5C6B76]">{sucursal ? `Retira en la sucursal de Andreani ${sucursal}.` : "Se puede despachar por Andreani."}</span>
        <BotonTarea accion={accionAltaAndreani} tipo={`andreani-alta-${pid}`} texto="🚚 Despachar por Andreani" clase={PRIMARIO} campos={campos}
          pregunta="¿Dar de alta el envío en Andreani?" />
      </div>
    );
  }
  const d = envio.datos;
  const historial = ((d.historial as Paso[] | undefined) ?? []).slice().reverse();
  const error = typeof d.ultimo_error === "string" ? d.ultimo_error : null;
  const errorAndreani = typeof d.error === "string" ? d.error : null;
  return (
    <div className="mt-3 pt-3 border-t border-[#E3E9F0] grid gap-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          Andreani · {envio.tracking ? <>seguimiento <b className="font-mono">{envio.tracking}</b></> : "sin número de seguimiento todavía"}
          {d.pedido_id ? <span className="text-[#5C6B76]"> · envío {String(d.pedido_id)}</span> : null}
          {d.modo ? <span className="text-[#5C6B76]"> · {String(d.modo)}</span> : null}
        </span>
        <span className="flex flex-wrap gap-2">
          {envio.tracking
            ? <a href={`/ventas/pedidos/${pid}/etiqueta-andreani`} target="_blank" rel="noopener" className={SUAVE}>🖨 Etiqueta de Andreani</a>
            : <a href={PORTAL_ENVIOS} target="_blank" rel="noopener" className={SUAVE}>Pagar en Andreani PyMEs ↗</a>}
          <BotonTarea accion={accionSeguirAndreani} tipo={`andreani-seguir-${pid}`} texto="↻ Actualizar seguimiento" clase={SUAVE} campos={campos} />
          {envio.estado === "ready_to_ship" && (
            <BotonTarea accion={accionAnularAndreani} tipo={`andreani-anular-${pid}`} texto="Anular" clase={BORRAR} campos={campos} pregunta="¿Anular el envío de Andreani?" />
          )}
        </span>
      </div>
      {!envio.tracking && envio.estado === "ready_to_ship" && (
        <p className="text-[11px] text-[#8a6100]">Falta pagar el envío en Andreani PyMEs (Ver envíos › Integraciones). Pagado, aparece el número de seguimiento y se puede imprimir la etiqueta.</p>
      )}
      {errorAndreani && <p className="text-[11px] text-[#C03420]">Andreani informa: {errorAndreani}</p>}
      {error && <p className="text-[11px] text-[#C03420]">La última lectura del seguimiento falló: {error}</p>}
      {historial.length > 0 ? (
        <ul className="grid gap-0.5 text-[11px]">
          {historial.slice(0, 8).map((p, i) => (
            <li key={i} className={i === 0 ? "font-semibold" : "text-[#5C6B76]"}>{fechaCorta(p.fecha)} · {p.estado}</li>
          ))}
        </ul>
      ) : <p className="text-[11px] text-[#5C6B76]">Andreani todavía no informó movimientos. El seguimiento se actualiza solo cada media hora.</p>}
    </div>
  );
}
