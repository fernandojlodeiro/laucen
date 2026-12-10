// Configuración › Métodos de envío › Andreani (orden #1200): la cuenta PyME de
// Andreani de la organización. Con esto la tienda cotiza Andreani a domicilio y
// a sucursal, el pedido se da de alta en Andreani y el seguimiento corre solo.
// La credencial nunca se muestra: sólo si está cargada.
// La ficha abre en vista y se edita con el lápiz (?editar=ficha).

import Link from "next/link";
import { entrarErp, Pantalla, Avisos, Dato, BotonesFicha, TituloSeccion, editandoFicha, CAMPO, ETIQUETA, CAJA, TABLA, THEAD, TR, TD } from "@/app/componentes/erp";
import CampoNumero from "@/app/componentes/CampoNumero";
import { BotonTarea } from "@/app/componentes/TareasFondo";
import { SUAVE } from "@/app/botones";
import { configAndreani, faltaParaAndreani } from "@/lib/andreani/envios";
import { PORTAL_ENVIOS } from "@/lib/andreani/api";
import { PROVINCIAS } from "../comun";
import { accionGuardarAndreani, accionProbarAndreani } from "./acciones";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BASE = "/config/envios/andreani";
const AYUDA = "block text-[10px] text-[#5C6B76] mt-0.5";

type SP = { editar?: string; ok?: string; error?: string };

export default async function ConfigAndreani({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await entrarErp("tienda_config");
  const sp = await searchParams;
  const c = await configAndreani(s.org.id);
  const editando = editandoFicha(sp, "ficha");
  const o = c?.origen;
  const falta = faltaParaAndreani(c, "alta");

  const campo = (nombre: string, etiqueta: string, valor: string | null | undefined, extra: { ayuda?: string; clase?: string; tipo?: string; placeholder?: string } = {}) => editando
    ? <label className={extra.clase}><span className={ETIQUETA}>{etiqueta}</span>
        <input name={nombre} type={extra.tipo ?? "text"} defaultValue={valor ?? ""} placeholder={extra.placeholder} className={`${CAMPO} w-full`} />
        {extra.ayuda && <span className={AYUDA}>{extra.ayuda}</span>}</label>
    : <Dato etiqueta={etiqueta} ayuda={extra.ayuda} className={extra.clase}>{valor || null}</Dato>;
  const numeroCampo = (nombre: string, etiqueta: string, valor: number | null | undefined) => editando
    ? <label><span className={ETIQUETA}>{etiqueta}</span><CampoNumero name={nombre} valor={valor ?? null} tipo="entero" className={`${CAMPO} w-full`} /></label>
    : <Dato etiqueta={etiqueta} numero>{valor != null ? valor.toLocaleString("es-AR") : null}</Dato>;

  return (
    <Pantalla titulo="Andreani" camino={[{ texto: "Andreani" }]} ancho="max-w-5xl"
      subtitulo="Tu cuenta PyME de Andreani: con esto la tienda cotiza el envío, el pedido se da de alta en Andreani y el seguimiento se actualiza solo."
      acciones={<>
        {!editando && c?.tieneCredencial && <BotonTarea accion={accionProbarAndreani} tipo="andreani-probar" texto="Probar con Andreani" clase={SUAVE} />}
        <BotonesFicha editando={editando} ver={BASE} editar={`${BASE}?editar=ficha`} />
      </>}>
      <Avisos sp={sp} />
      {!editando && falta && <p className="text-xs rounded-lg px-3 py-2 mb-3 bg-[#FFF8E5] text-[#8a6100] border border-[#F2D08A]">{falta} Tocá el lápiz para cargarlo.</p>}
      {!editando && c?.ultimaPrueba && (
        <p className={`text-xs rounded-lg px-3 py-2 mb-3 border ${c.ultimaPrueba.ok ? "bg-[#EEF7F1] text-[#1F6E4A] border-[#BFE3CC]" : "bg-[#FDECEA] text-[#C03420] border-[#F3C6C0]"}`}>
          Última prueba ({new Date(c.ultimaPrueba.ts).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}): {c.ultimaPrueba.texto}
        </p>
      )}

      <form id="ficha" action={accionGuardarAndreani}>
        <TituloSeccion titulo="Cuenta" />
        <div className={`${CAJA} grid grid-cols-1 sm:grid-cols-3 gap-3 items-start mb-4`}>
          {editando
            ? <label className="sm:col-span-2"><span className={ETIQUETA}>Credencial ID</span>
                <input name="credencial" type="password" autoComplete="new-password" placeholder={c?.tieneCredencial ? "Cargada (dejá vacío para no cambiarla)" : ""} className={`${CAMPO} w-full`} />
                <span className={AYUDA}>La que se genera en andreani.com › Panel de integraciones › WooCommerce. No se vuelve a mostrar. Si la regenerás allá, cargá la nueva acá.</span></label>
            : <Dato etiqueta="Credencial ID" className="sm:col-span-2">{c?.tieneCredencial ? (c.credencialDelServidor ? "Cargada en el servidor" : "Cargada") : null}</Dato>}
          <Dato etiqueta="Envíos en Andreani">
            <a href={PORTAL_ENVIOS} target="_blank" rel="noopener" className="text-[#16577F] underline">Andreani PyMEs ↗</a>
          </Dato>
        </div>

        {!editando && (c?.contratos.length ?? 0) > 0 && (
          <>
            <TituloSeccion titulo={`Contratos (${c!.contratos.length})`} />
            <div className="mb-4 overflow-x-auto">
              <table className={TABLA}>
                <thead className={THEAD}><tr><th className="text-left px-2 py-1">Modo de entrega</th><th className="text-left px-2 py-1">Tipo</th><th className="text-left px-2 py-1">Contrato</th></tr></thead>
                <tbody>{c!.contratos.map((x) => <tr key={x.id || x.numero} className={TR}><td className={TD}>{x.modo || "—"}</td><td className={TD}>{x.tipo || "—"}</td><td className={TD}>{x.numero || "—"}</td></tr>)}</tbody>
              </table>
              <p className="text-[11px] text-[#5C6B76] mt-1">Los informa Andreani al entrar con la credencial.</p>
            </div>
          </>
        )}

        <TituloSeccion titulo="De dónde sale" />
        <div className={`${CAJA} grid grid-cols-2 sm:grid-cols-4 gap-3 items-start mb-4`}>
          {campo("origen_calle", "Calle", o?.calle, { clase: "col-span-2" })}
          {campo("origen_numero", "Número", o?.numero)}
          {campo("origen_cp", "Código postal", o?.cp)}
          {campo("origen_piso", "Piso / depto", o?.piso)}
          {campo("origen_localidad", "Localidad", o?.localidad)}
          {editando
            ? <label><span className={ETIQUETA}>Provincia</span>
                <select name="origen_provincia" defaultValue={o?.provincia ?? ""} className={`${CAMPO} w-full`}>
                  <option value="">Elegí…</option>
                  {PROVINCIAS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select></label>
            : <Dato etiqueta="Provincia">{o?.provincia || null}</Dato>}
          {campo("origen_remitente", "Remitente", o?.remitente, { ayuda: "El nombre que sale en la etiqueta." })}
          {campo("origen_email", "Mail", o?.email, { tipo: "email", ayuda: "Andreani avisa a este mail." })}
          {campo("origen_telefono", "Teléfono", o?.telefono)}
          {campo("sucursal_origen", "Sucursal donde lo dejás", c?.sucursalOrigen, { clase: "col-span-2",
            ayuda: "El código de la sucursal de Andreani donde entregás los paquetes. Vacío = la que asigna Andreani." })}
        </div>

        <TituloSeccion titulo="Caja estándar" />
        <div className={`${CAJA} grid grid-cols-2 sm:grid-cols-4 gap-3 items-start mb-2`}>
          {numeroCampo("peso_std_g", "Peso (gramos)", c?.pesoStdG ?? 500)}
          {numeroCampo("caja_largo", "Largo (cm)", c?.caja.largo ?? 20)}
          {numeroCampo("caja_ancho", "Ancho (cm)", c?.caja.ancho ?? 15)}
          {numeroCampo("caja_alto", "Alto (cm)", c?.caja.alto ?? 10)}
        </div>
        <p className="text-[11px] text-[#5C6B76] mb-4">
          Para los productos que no tienen el peso o las medidas cargados en su ficha: cada unidad cuenta como esta caja. Todo el pedido viaja en una sola caja;
          si pasa de 50 kg, de 165 cm de un lado o de 300 cm sumando los tres, va como «Bigger» (cada producto en su caja, sólo a domicilio).
        </p>
      </form>

      <p className="text-[11px] text-[#5C6B76]">
        Después, en <Link href="/config/envios" className="text-[#16577F] underline">Métodos de envío</Link>, creá «Andreani a domicilio» y/o «Andreani a sucursal» y prendelos.
        «Probar con Andreani» entra con la credencial, trae los contratos y cotiza una caja estándar a Córdoba capital (CP 5000).
        En una cuenta PyME cada envío se paga en <a href={PORTAL_ENVIOS} target="_blank" rel="noopener" className="text-[#16577F] underline">Andreani PyMEs ↗</a> (Ver envíos › Integraciones): recién pagado tiene etiqueta y número de seguimiento.
      </p>
    </Pantalla>
  );
}
