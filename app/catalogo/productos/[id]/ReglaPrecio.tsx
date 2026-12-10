// La caja «Regla de precio» de la pestaña Seguimiento (pedido de Fer, 11/10;
// lib/seguimiento/regla.ts): mirando las publicaciones que se siguen, baja (o sube) el
// precio de la lista Clásicas del producto. Abre en vista; el lápiz del título
// la pasa a edición (?editar=regla) y ahí quedan «Grabar» y «Cancelar».

import { formatear } from "@/lib/moneda";
import { consulta } from "@/lib/erp/base";
import { vistaRegla, MODOS_REGLA, COMO_REGLA } from "@/lib/seguimiento/regla";
import { BotonesFicha, Dato, Estado, TituloSeccion, CAJA, CAMPO, ETIQUETA } from "@/app/componentes/erp";
import CampoNumero from "@/app/componentes/CampoNumero";
import { PRIMARIO, SUAVE } from "@/app/botones";
import { simular, pisoDe, pisoPorMargen, textoMargen, type Candidata } from "@/lib/seguimiento/regla-calculo";
import { textoPiso, TECHO_MARGEN_GENERAL } from "@/lib/seguimiento/regla";
import ResultadoRegla from "./ResultadoRegla";
import { accionVenderDebajoPiso, accionVolverALaRegla } from "@/app/catalogo/seguimientos/revisar/acciones";
import VistaPreviaRegla from "./VistaPreviaRegla";
import { accionGuardarRegla, accionRevisarRegla, accionAplicarPropuesta, accionDescartarPropuesta } from "@/app/catalogo/productos/acciones-seguimiento";

const ESTADOS_AJUSTE: Record<string, { t: string; tono: "verde" | "amarillo" | "gris" | "rojo" }> = {
  propuesto: { t: "Espera tu clic", tono: "amarillo" }, aplicado: { t: "Aplicado", tono: "verde" },
  descartado: { t: "Descartado", tono: "gris" }, reemplazado: { t: "Reemplazado", tono: "gris" },
};
/** El margen mínimo con que arranca una regla nueva (Fer, 1/12). */
const MARGEN_MINIMO_GENERAL = 15;
const pesos = (n: number | null | undefined) => (n == null ? "—" : formatear(n, "ARS"));
const fecha = (d: Date) => new Date(d).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short" });

export default async function ReglaPrecio({ org, productoId, seguidas, editando, ver, editar }: {
  org: string; productoId: number;
  seguidas: { id: number; item_id: string; vendedor: string | null; precio: number | null; estado: string | null; moneda: string | null; excluido: boolean; internacional: boolean | null; confirmada: boolean; leido_ts: Date | null }[];
  editando: boolean; ver: string; editar: string;
}) {
  const v = await vistaRegla(org, productoId);
  const r = v.regla;
  const contraTexto = r.contra === "mas_barato" ? "El más barato de los que sigo"
    : (() => { const x = seguidas.find((s) => s.id === r.seguimientoId); return x ? `${x.vendedor ?? x.item_id}` : "La que elegí (ya no se sigue)"; })();
  const comoTexto = r.como === "igual" ? COMO_REGLA.igual : r.como === "pesos" ? `${pesos(r.diferencia)} abajo` : `${r.diferencia.toLocaleString("es-AR")} % abajo`;
  const campos = { producto_id: String(productoId) };
  // Lo más importante, arriba y en grande (Fer, 12/10): qué haría la regla, o cuánto estás de la referencia si está apagada.
  const candidatas: Candidata[] = seguidas.map((s) => ({ id: s.id, nombre: s.vendedor ?? s.item_id, precio: s.precio, estado: s.estado, moneda: s.moneda,
    excluido: s.excluido, internacional: s.internacional, confirmada: s.confirmada, leidoTs: s.leido_ts ?? null }));
  const prendida = r.modo !== "apagada";
  const hoy = simular(v.clasicas, candidatas, r);
  // El piso de hoy (la variación principal): con margen, sale del costo al dólar del día.
  const base0 = v.clasicas[0]?.base ?? null;
  // Un kit sin costo: su costo es la suma de sus componentes (lo calcula la base); se dice a cuáles les falta.
  const faltanKit = base0 ? [] : (await consulta<{ sku: string }>(`
    select distinct c.sku from producto p join variacion vk on vk.producto_id = p.id and vk.es_default
      join kit_componente k on k.variacion_kit_id = vk.id join variacion c on c.id = k.variacion_componente_id
     where p.id = $2 and p.organizacion_id = $1 and c.costo_ultimo_usd is null order by c.sku`, [org, productoId])).map((x) => x.sku);
  const sinCosto = faltanKit.length ? `Es un kit y a ${faltanKit.length === 1 ? "este componente" : "estos componentes"} le${faltanKit.length === 1 ? "" : "s"} falta el costo en dólares: ${faltanKit.join(", ")}.` : "Este producto no tiene costo en dólares.";
  // El % de ganancia sobre el costo al lado de cada precio (Fer, 2/12): con el costo y el dólar de hoy de cada variación.
  const baseDe = (sku: string) => v.clasicas.find((c) => c.sku === sku)?.base ?? base0;
  const pisoHoy = pisoDe(r, base0);
  // Una regla nueva arranca con el margen mínimo general (Fer, 1/12: 15 % sobre el costo).
  const nueva = r.modo === "apagada" && r.piso == null && r.pisoMargen == null;
  const margenForm = r.pisoMargen ?? (nueva ? MARGEN_MINIMO_GENERAL : null);
  const techoForm = r.techoMargen ?? (nueva ? TECHO_MARGEN_GENERAL : null);
  const techoHoy = r.techoMargen != null && base0 ? Math.max(pisoPorMargen(base0, r.techoMargen), pisoHoy ?? 0) : null;

  return (
    <>
    <section className={`${CAJA} border-2 !border-[#BFD3E6]`}>
      <ResultadoRegla s={hoy} prendida={prendida}
        titulo={prendida ? `Lo que hace la regla (${MODOS_REGLA[r.modo].toLowerCase()}) con tu Clásica de hoy:` : "Tu Clásica frente a la competencia (la regla está apagada):"} />
    </section>
    <section className={CAJA}>
      <TituloSeccion titulo="Regla de precio">
        {!editando && r.modo !== "apagada" && (
          <form action={accionRevisarRegla}>
            <input type="hidden" name="producto_id" value={productoId} />
            <button className={SUAVE} title="Vuelve a calcular la regla ahora, con los precios ya leídos de las que seguís (no las lee de nuevo ni gasta). Si la Clásica tiene que cambiar, deja una propuesta nueva para «Aplicar» (en automático, la cambia); si no, anota que no hace falta.">Revisar ahora</button>
          </form>
        )}
        <BotonesFicha editando={editando} ver={ver} editar={editar} form="regla" />
      </TituloSeccion>
      <p className="text-[11px] text-[#5C6B76] mb-3">
        Baja el precio de la <b>lista Clásicas</b> de este producto según lo que cobran las publicaciones que seguís. No toca Mercado Libre: desde la
        lista, el esquema de precios lo lleva a todas las cuentas y todos los planes. Baja hasta el objetivo sin pasar el piso; con «También subir», también sube hasta el objetivo. <b>Nunca deja la Clásica debajo del piso</b>: si está debajo (por una planilla, un cambio a mano o porque subió el costo), la sube al piso sola, en cualquier modo; venderla más barata es sólo con «Vender debajo del piso». Si no queda ninguna seguida activa, sube al techo (el techo nunca baja el precio). Se revisa sola después de cada lectura y al grabar la regla; «Revisar ahora» la recalcula en el momento con lo ya leído (sin gastar). Sólo mira las seguidas <b>revisadas</b>: las 🤖 automáticas sin revisar no cuentan.
      </p>

      {editando ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_24rem] items-start">
        <form id="regla" action={accionGuardarRegla} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="producto_id" value={productoId} />
          <label><span className={ETIQUETA}>Qué hace</span>
            <select name="modo" defaultValue={r.modo} className={`${CAMPO} w-full`}>
              {Object.entries(MODOS_REGLA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
          </label>
          <label><span className={ETIQUETA}>Contra quién</span>
            <select name="contra" defaultValue={r.contra === "una" && r.seguimientoId ? String(r.seguimientoId) : "mas_barato"} className={`${CAMPO} w-full`}>
              <option value="mas_barato">El más barato de los que sigo</option>
              {seguidas.map((s) => <option key={s.id} value={s.id}>{`${s.vendedor ?? s.item_id}${s.precio != null ? ` (${pesos(s.precio)})` : ""}`}</option>)}
            </select>
          </label>
          <label><span className={ETIQUETA}>Cómo</span>
            <select name="como" defaultValue={r.como} className={`${CAMPO} w-full`}>
              {Object.entries(COMO_REGLA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
          </label>
          <label><span className={ETIQUETA}>X (pesos o %; con «Igualar» no se usa)</span>
            <CampoNumero name="diferencia" valor={r.diferencia} tipo="decimal" className={`${CAMPO} w-full`} />
          </label>
          <label><span className={ETIQUETA}>Piso: margen mínimo sobre el costo (%)</span>
            <CampoNumero name="piso_margen" valor={margenForm} tipo="pct" className={`${CAMPO} w-full`} />
            <span className="block text-[10px] text-[#5C6B76] mt-0.5">La Clásica nunca baja del precio que, pagado lo de Mercado Libre, deja el costo en dólares al dólar del día más este %. Se recalcula todos los días.{base0 ? ` Hoy: ${textoPiso(margenForm ?? 0, base0)}.` : ` ${sinCosto}`}</span>
          </label>
          <label><span className={ETIQUETA}>O piso fijo: la Clásica nunca baja de</span>
            <CampoNumero name="piso" valor={r.piso} tipo="pesos" className={`${CAMPO} w-full`} />
            <span className="block text-[10px] text-[#5C6B76] mt-0.5">Sólo si el margen está vacío. Para prenderla hace falta uno de los dos.</span>
          </label>
          <label className="flex items-start gap-2 text-xs sm:col-span-2">
            <input type="checkbox" name="subir" value="1" defaultChecked={nueva || r.subir} className="h-4 w-4 mt-px shrink-0 accent-[#16577F]" />
            <span><b>También subir</b>
              <span className="block text-[11px] text-[#5C6B76]">Si el que seguís sube su precio (o el más barato se pausa y pasa a mandar uno más caro), la Clásica sube hasta el objetivo. El tope lo pone la competencia que sigue.</span>
            </span>
          </label>
          <label><span className={ETIQUETA}>Techo sin competencia: % sobre el costo</span>
            <CampoNumero name="techo_margen" valor={techoForm} tipo="pct" className={`${CAMPO} w-full`} />
            <span className="block text-[10px] text-[#5C6B76] mt-0.5">Si no queda ninguna seguida activa, la Clásica va al precio que deja este % sobre el costo (100 % = el doble del costo). Vacío: sin competencia no cambia nada.</span>
          </label>
        </form>
        {/* Al lado, mientras se cambian los campos: qué haría el sistema (sin grabar). */}
        <VistaPreviaRegla form="regla" clasicas={v.clasicas} candidatas={candidatas} />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Dato etiqueta="Qué hace">{MODOS_REGLA[r.modo]}</Dato>
          <Dato etiqueta="Contra quién">{contraTexto}</Dato>
          <Dato etiqueta="Cómo">{comoTexto}</Dato>
          {r.pisoMargen != null ? (
            <Dato etiqueta={`Piso: ${r.pisoMargen.toLocaleString("es-AR")} % sobre el costo (hoy)`} numero
              ayuda={base0 ? `${textoMargen(base0, pisoHoy).trim()} · ${textoPiso(r.pisoMargen, base0)}.` : undefined}>{pisoHoy != null ? pesos(pisoHoy) : "sin costo en dólares"}</Dato>
          ) : (
            <Dato etiqueta="Piso: la Clásica nunca baja de" numero ayuda={textoMargen(base0, r.piso).trim() || undefined}>{r.piso != null ? pesos(r.piso) : null}</Dato>
          )}
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={r.subir} disabled readOnly className="h-4 w-4 shrink-0 accent-[#16577F]" /> También subir
          </label>
          {r.techoMargen != null ? (
            <Dato etiqueta={`Techo sin competencia: ${r.techoMargen.toLocaleString("es-AR")} % sobre el costo (hoy)`} numero
              ayuda={base0 ? `${textoMargen(base0, techoHoy).trim()} · ${textoPiso(r.techoMargen, base0)}.` : undefined}>{techoHoy != null ? pesos(techoHoy) : "sin costo en dólares"}</Dato>
          ) : (
            <Dato etiqueta="Techo: la Clásica nunca sube de" numero ayuda={r.subir ? textoMargen(base0, r.techo).trim() || undefined : undefined}>{r.subir && r.techo != null ? pesos(r.techo) : null}</Dato>
          )}
        </div>
      )}

      <div className="mt-3 grid gap-1 text-xs">
        {r.revisadaTs && <div className="text-[#5C6B76]">Última revisión, {fecha(r.revisadaTs)}: {r.resultado}</div>}
      </div>

      {/* Debajo del piso (Fer, 10/12): sólo a propósito, con doble confirmación; la regla no lo toca hasta «Volver a la regla». */}
      {r.bajoPiso && (
        <div className="mt-3 rounded-lg border-2 border-[#C03420] bg-[#FDEDE8] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
          <span>
            <b className="text-[#C03420]">Vendido debajo del piso:</b> {pesos(r.bajoPiso.precio)}{textoMargen(base0, r.bajoPiso.precio)}
            {pisoHoy != null && <> contra un piso de {pesos(pisoHoy)}{textoMargen(base0, pisoHoy)}</>}. Lo hizo {r.bajoPiso.por ?? "una persona"} el {fecha(r.bajoPiso.ts)}.
            La regla no lo toca mientras siga así; figura en <a href="/catalogo/seguimientos/revisar?ver=bajo_piso" className="text-[#16577F] underline">Para revisar › Debajo del piso</a>.
          </span>
          <form action={accionVolverALaRegla}>
            <input type="hidden" name="producto_id" value={productoId} />
            <input type="hidden" name="desde" value="ficha" />
            <button className={PRIMARIO} title="La regla vuelve a mandar: si la Clásica está debajo del piso, sube al piso">Volver a la regla</button>
          </form>
        </div>
      )}
      {prendida && !editando && !r.bajoPiso && pisoHoy != null && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer font-semibold text-[#C03420]">Vender debajo del piso…</summary>
          <form action={accionVenderDebajoPiso} className="mt-2 rounded-lg border border-[#F2B8A8] bg-[#FDEDE8] p-3 grid gap-2">
            <input type="hidden" name="producto_id" value={productoId} />
            <span>
              La regla nunca deja la Clásica debajo del piso ({pesos(pisoHoy)}{textoMargen(base0, pisoHoy)}). Si igual querés venderlo más barato, escribí el
              precio <b>dos veces</b>. Se cambia la Clásica de {v.clasicas.length > 1 ? "todas las variaciones" : "este producto"}, la regla deja de tocarlo y el producto
              queda en Para revisar › Debajo del piso hasta que toques «Volver a la regla». Va a Mercado Libre.
            </span>
            <span className="flex flex-wrap items-end gap-2">
              <label><span className={ETIQUETA}>Precio de la Clásica</span><CampoNumero name="precio" valor={null} tipo="pesos" className={CAMPO} /></label>
              <label><span className={ETIQUETA}>Repetí el precio</span><CampoNumero name="repetido" valor={null} tipo="pesos" className={CAMPO} /></label>
              <button className="rounded-md bg-[#C03420] px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110">Sí, vender debajo del piso</button>
            </span>
          </form>
        </details>
      )}

      {v.propuestas > 0 && (
        <div className="mt-3 rounded-lg border border-[#F2D27A] bg-[#FFF8E5] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
          <span>
            <b>Propuesto:</b> {v.ajustes.filter((a) => a.estado === "propuesto").map((a) => `${a.sku} de ${pesos(a.antes)}${textoMargen(baseDe(a.sku), a.antes)} a ${pesos(a.nuevo)}${textoMargen(baseDe(a.sku), a.nuevo)}`).join(" · ")}
          </span>
          <span className="flex items-center gap-2">
            <form action={accionAplicarPropuesta}><input type="hidden" name="producto_id" value={campos.producto_id} /><button className={PRIMARIO}>Aplicar</button></form>
            <form action={accionDescartarPropuesta}><input type="hidden" name="producto_id" value={campos.producto_id} /><button className={SUAVE}>Descartar</button></form>
          </span>
        </div>
      )}

      {v.ajustes.length > 0 && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer font-semibold">Lo que hizo la regla ({v.ajustes.length})</summary>
          <table className="mt-2">
            <thead><tr className="text-[#5C6B76]">
              <th className="text-left pr-4 font-semibold">Cuándo</th><th className="text-left pr-4 font-semibold">SKU</th>
              <th className="text-right pr-4 font-semibold">Antes</th><th className="text-right pr-4 font-semibold">Después</th>
              <th className="text-left pr-4 font-semibold">Referencia</th><th className="text-left font-semibold">Estado</th>
            </tr></thead>
            <tbody>
              {v.ajustes.map((a) => (
                <tr key={a.id}>
                  <td className="pr-4 py-0.5 whitespace-nowrap">{fecha(a.ts)}</td>
                  <td className="pr-4 py-0.5">{a.sku}</td>
                  <td className="pr-4 py-0.5 text-right whitespace-nowrap">{pesos(a.antes)}<span className="text-[#5C6B76]">{textoMargen(baseDe(a.sku), a.antes)}</span></td>
                  <td className="pr-4 py-0.5 text-right whitespace-nowrap">{pesos(a.nuevo)}<span className="text-[#5C6B76]">{textoMargen(baseDe(a.sku), a.nuevo)}</span></td>
                  <td className="pr-4 py-0.5">{a.referencia ?? "—"}</td>
                  <td className="py-0.5"><Estado texto={`${ESTADOS_AJUSTE[a.estado]?.t ?? a.estado}${a.modo === "automatico" ? " (automático)" : ""}`} tono={ESTADOS_AJUSTE[a.estado]?.tono ?? "gris"} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
    </>
  );
}
