// Administración → Impuesto al cheque (Fer, 22/12): el estado del Excel que se deja en el Drive y las cuentas de
// Mercado Pago que lo forman, con su CVU. El cálculo y la vuelta automática, en lib/mercadopago/cheque.ts.

import Link from "next/link";
import { SUAVE, PRIMARIO } from "@/app/botones";
import { entrarErp, Pantalla, Avisos, Estado, Lapiz, CAJA, CAJA_TABLA, TABLA, THEAD, TH, TR, TD, CAMPO } from "@/app/componentes/erp";
import { consulta, una } from "@/lib/erp/base";
import { BotonTarea } from "@/app/componentes/TareasFondo";
import { accionActualizarCheque, accionGrabarCuentaCheque } from "./acciones";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const PAGINA = "/administracion/mercadopago/cheque";
const hora = (d: Date) => new Date(d).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function ImpuestoCheque({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; editar?: string }> }) {
  const s = await entrarErp("mercadopago_ver");
  const sp = await searchParams;
  const cfg = await una<{ archivo_id: string | null; subido_ts: Date | null; vuelta_ts: Date | null; resultado: string | null; problemas: string[] }>(
    "select archivo_id, subido_ts, vuelta_ts, resultado, problemas from mp_cheque_config where organizacion_id = $1", [s.org.id]);
  const emisores = await consulta<{ id: number; nombre: string; cuit: string }>(
    `select e.id::int, x.pestana nombre, e.cuit::text from mp_cheque_empresa x join emisor e on e.id = x.emisor_id where x.organizacion_id = $1 order by e.id`, [s.org.id]);
  // Las conectadas y las anotadas sin conectar. La empresa de una conectada sale de su CUIT en Mercado Pago.
  const cuentas = await consulta<{ email: string; conectada: boolean; estado: string | null; por_cuit: number | null; emisor_id: number | null; cvu: string | null }>(`
    with con as (
      select coalesce(c.email, c.nombre, c.mp_user_id::text) email, c.estado,
             (select e.id::int from mp_export_sonda x join emisor e on e.organizacion_id = c.organizacion_id
                 and regexp_replace(e.cuit::text, '\\D', '', 'g') = regexp_replace(x.datos->'usuario'->>'documento', '\\D', '', 'g')
               where x.conexion_id = c.id order by x.ts desc limit 1) por_cuit
        from mp_conexion c where c.organizacion_id = $1)
    select coalesce(con.email, a.email) email, con.email is not null conectada, con.estado, con.por_cuit, a.emisor_id::int, a.cvu
      from con full join (select * from mp_cheque_cuenta where organizacion_id = $1) a on lower(a.email) = lower(con.email)
     order by con.email is null, 1`, [s.org.id]);

  return (
    <Pantalla titulo="Impuesto al cheque" subtitulo="Lo que retuvo Mercado Pago por débitos y créditos, en un Excel del Drive que se actualiza solo."
      acciones={cfg ? <BotonTarea accion={accionActualizarCheque} tipo="cheque" texto="Actualizar ahora" clase={PRIMARIO} /> : undefined}>
      <Avisos sp={sp} />
      <section className={`${CAJA} text-xs grid gap-1 mb-3`}>
        {!cfg ? <p>El reporte todavía no está configurado.</p> : <>
          <p><b>Reporte de impuesto al cheque.xlsx</b>{" "}
            {cfg.archivo_id && <a href={`https://drive.google.com/file/d/${cfg.archivo_id}/view`} target="_blank" rel="noreferrer" className="text-[#16577F] hover:underline">Abrir en el Drive ↗</a>}</p>
          <p className="text-[#5C6B76]">{cfg.subido_ts ? `Última subida: ${hora(cfg.subido_ts)}.` : "Todavía no se subió."} {cfg.vuelta_ts ? `Última revisión: ${hora(cfg.vuelta_ts)}.` : ""} {cfg.resultado}</p>
          {cfg.problemas.map((p) => <p key={p} className="text-[#C03420]">{p}</p>)}
        </>}
      </section>
      <div className={CAJA_TABLA}>
        <table className={TABLA}>
          <thead className={THEAD}><tr><th className={TH}>Cuenta</th><th className={TH}>Empresa</th><th className={TH}>CVU</th><th className={TH}>Estado</th><th className={TH}></th></tr></thead>
          <tbody>
            {cuentas.map((c) => {
              const editando = sp.editar === c.email;
              const emisor = c.por_cuit ?? c.emisor_id;
              return (
                <tr key={c.email} className={TR}>
                  <td className={TD}>{c.email}</td>
                  <td className={TD}>
                    {editando && !c.por_cuit
                      ? <select name="emisor" form="cuenta" defaultValue={c.emisor_id ?? ""} className={CAMPO}><option value="">Sin definir</option>{emisores.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>
                      : emisores.find((e) => e.id === emisor)?.nombre ?? "Sin definir"}
                  </td>
                  <td className={`${TD} tabular-nums`}>
                    {editando ? <input name="cvu" form="cuenta" defaultValue={c.cvu ?? ""} inputMode="numeric" maxLength={26} className={`${CAMPO} w-52`} /> : c.cvu ?? "—"}
                  </td>
                  <td className={TD}>
                    <Estado texto={!c.conectada ? "Sin conectar: sin dato" : c.estado === "activa" ? "Conectada" : "Desconectada"} tono={!c.conectada ? "ambar" : c.estado === "activa" ? "verde" : "rojo"} />
                  </td>
                  <td className={`${TD} text-right whitespace-nowrap`}>
                    {editando ? (
                      <form id="cuenta" action={accionGrabarCuentaCheque} className="inline-flex gap-1">
                        <input type="hidden" name="email" value={c.email} />
                        {c.por_cuit && <input type="hidden" name="emisor" value={c.emisor_id ?? ""} />}
                        <button className={PRIMARIO}>Grabar</button>
                        <Link href={PAGINA} className={SUAVE}>Cancelar</Link>
                      </form>
                    ) : <Lapiz href={`${PAGINA}?editar=${encodeURIComponent(c.email)}`} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="text-xs mt-3 grid gap-1">
        <div><Link href="/config/canales/mercadopago?reporte=1" prefetch={false} className={SUAVE}>Conectar otra cuenta de Mercado Pago</Link></div>
        <p className="text-[11px] text-[#5C6B76]">Se conecta la cuenta con la que estés logueado en Mercado Pago en este navegador: antes de tocar el botón, entrá a Mercado Pago con la cuenta que querés sumar.</p>
      </div>
    </Pantalla>
  );
}
