// Detalle de un comprobante: cabecera, líneas, IVA por alícuota, CAE, lo que
// contestó ARCA y el XML de ida y vuelta. Desde acá se anula una factura con
// nota de crédito o se reintenta un rechazado.

import { puedeVerTodo } from "@/lib/ver-todo";
import { nombreInterno } from "@/lib/arca/nombre";
import { cuitLegible } from "@/lib/cuit";
import Link from "next/link";
import { notFound } from "next/navigation";
import { una, consulta } from "@/lib/erp/base";
import { formatear } from "@/lib/moneda";
import { DOC_TIPOS, CONDICION_RECEPTOR_TEXTO } from "@/lib/arca/facturar";
import { SUAVE, APAGAR, DESPLEGABLE, FLECHA } from "@/app/botones";
import { BotonEnviar, BotonConfirmar } from "@/app/radar/Cliente";
import {
  entrarErp, Pantalla, Avisos, Estado, CAJA_TABLA, TABLA, THEAD, TH, THN, TR, TD, TDN, CAJA, ETIQUETA,
} from "@/app/componentes/erp";
import { fecha, fechaHora } from "@/app/ventas/formato";
import { ESTADOS_CBTE, numeroCbte, nombreTipo, type EstadoCbte } from "../comun";
import { accionReintentar, accionSubirFacturaMl } from "../acciones";
import { estadoFacturaMl } from "@/lib/mercadolibre/facturas";
import { TextoFacturaMl, BotonFacturaMl, puedeSubir } from "../FacturaMl";
import { accionAnular } from "./acciones";

export const dynamic = "force-dynamic";

type SP = { ok?: string; error?: string };

type Cbte = {
  id: number; pedido_id: number | null; cliente_id: number | null; ambiente: string; tipo_cbte: number; punto_venta: number; numero: string | null;
  fecha: Date; doc_tipo: number; doc_nro: string; receptor_nombre: string | null; receptor_condicion_iva: number | null; receptor_domicilio: string | null;
  importe_total: number; importe_neto: number; importe_iva: number; tc_dia: number | null; iva_detalle: { pct: number; base: number; importe: number }[];
  asociado_id: number | null; asociado_externo: { tipo: number; punto_venta: number; numero: number; fecha: string } | null; emisor_id: number | null; estado: EstadoCbte; cae: string | null; cae_vto: Date | null; observaciones: string | null; leyenda: string | null; intentos: number;
  interno: boolean; pedido_a_arca: { xml?: string } | null; respuesta_arca: { xml?: string } | null; creado_ts: Date; autorizado_ts: Date | null;
};
type Relacionado = { id: number; tipo_cbte: number; punto_venta: number; numero: string | null; estado: EstadoCbte; interno: boolean; pedido_id: number | null };

/** El XML sin el token y la firma del login de ARCA (siguen sirviendo unas horas). */
const sinCredenciales = (xml: string) =>
  xml.replace(/<((?:\w+:)?(?:Token|Sign))>[\s\S]*?<\/\1>/g, "<$1>(oculto)</$1>");

const pct = (n: number) => `${Number(n).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %`;

export default async function DetalleComprobante({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const s = await entrarErp("facturacion_ver");
  const { id } = await params;
  const sp = await searchParams;
  const cid = Number(id);
  if (!Number.isInteger(cid) || cid <= 0) notFound();
  const c = await una<Cbte>(`
    select id::int, pedido_id::int, cliente_id::int, ambiente, tipo_cbte, punto_venta, numero::text, fecha, doc_tipo, doc_nro, receptor_nombre,
           receptor_condicion_iva, receptor_domicilio, tc_dia::float tc_dia, importe_total::float importe_total, importe_neto::float importe_neto,
           importe_iva::float importe_iva, iva_detalle, comprobante_asociado_id::int asociado_id, asociado_externo, emisor_id::int, estado, cae, cae_vto, observaciones, leyenda, intentos,
           pedido_a_arca, respuesta_arca, creado_ts, autorizado_ts, interno
      from comprobante where id = $1 and organizacion_id = $2`, [cid, s.org.id]);
  // Un comprobante interno no existe para quien no tiene «Ver todo».
  if (!c || (c.interno && !puedeVerTodo(s))) notFound();
  const [lineas, notas, asociado, enMl] = await Promise.all([
    consulta<{ id: number; descripcion: string; cantidad: number; precio_unit: number; iva_pct: number; neto: number; iva: number; total: number; bonif_pct: number }>(`
      select id::int, descripcion, cantidad::float, precio_unit::float, iva_pct::float, neto::float, iva::float, total::float, bonif_pct::float
        from comprobante_linea where comprobante_id = $1 and organizacion_id = $2 order by orden, id`, [cid, s.org.id]),
    consulta<Relacionado>(`select id::int, tipo_cbte, punto_venta, numero::text, estado, interno, pedido_id::int from comprobante
                            where comprobante_asociado_id = $1 and organizacion_id = $2 order by id`, [cid, s.org.id]),
    c.asociado_id ? una<Relacionado>("select id::int, tipo_cbte, punto_venta, numero::text, estado, interno, pedido_id::int from comprobante where id = $1 and organizacion_id = $2",
      [c.asociado_id, s.org.id]) : null,
    estadoFacturaMl(s.org.id, cid),
  ]);
  const esMl = c.estado === "autorizado" && !!enMl?.es_ml;
  const est = ESTADOS_CBTE[c.estado] ?? ESTADOS_CBTE.pendiente;
  const esFactura = [1, 6, 11].includes(c.tipo_cbte);
  const ncViva = notas.some((n) => n.estado !== "rechazado");
  const volver = `/administracion/facturacion/${cid}`;
  const discrimina = c.iva_detalle.length > 0;
  // La factura es en pesos; en dólares se ve al dólar del día en que se hizo (tc_dia, grabado con el comprobante).
  const plata = (n: number) => (s.moneda === "USD" && c.tc_dia ? formatear(n / c.tc_dia, "USD") : formatear(n, "ARS"));
  const Dato = ({ t, children }: { t: string; children: React.ReactNode }) => (
    <div><span className={ETIQUETA}>{t}</span><div className="text-xs">{children}</div></div>
  );
  const Rel = ({ r }: { r: Relacionado }) => (
    <Link href={`/administracion/facturacion/${r.id}`} className="text-[#16577F] hover:underline">
      {r.interno ? nombreInterno(r) : <>{nombreTipo(r.tipo_cbte)} {numeroCbte(r.punto_venta, r.numero)}</>}
    </Link>
  );

  return (
    <Pantalla ancho="max-w-5xl"
      titulo={c.interno ? nombreInterno(c) : <>{nombreTipo(c.tipo_cbte)} <span className="font-mono">{numeroCbte(c.punto_venta, c.numero)}</span></>}
      camino={[{ texto: c.interno ? nombreInterno(c) : `${nombreTipo(c.tipo_cbte)} ${numeroCbte(c.punto_venta, c.numero)}` }]}
      subtitulo={<>{fecha(c.fecha)}
        {c.ambiente === "homologacion" && " · homologación (prueba, sin validez fiscal)"}</>}
      acciones={<>
        {c.estado === "autorizado" && <a href={`/administracion/facturacion/${cid}/pdf`} target="_blank" rel="noopener" className={SUAVE}>PDF</a>}
        {(c.estado === "rechazado" || c.estado === "error") && (
          <form action={accionReintentar}>
            <input type="hidden" name="id" value={cid} /><input type="hidden" name="volver" value={volver} />
            <BotonEnviar clase={SUAVE} corriendo="Mandando…">Reintentar</BotonEnviar>
          </form>
        )}
        {esMl && enMl && puedeSubir(enMl) && <BotonFacturaMl accion={accionSubirFacturaMl} campos={{ id: String(cid), volver }} />}
        {c.estado === "autorizado" && esFactura && !ncViva && (
          <BotonConfirmar accion={accionAnular} campos={{ id: String(cid) }} clase={APAGAR} texto="Anular con nota de crédito"
            pregunta="¿Anular? Se emite una nota de crédito por el total." corriendo="Emitiendo…" />
        )}
      </>}>
      <Avisos sp={sp} />

      <div className={`${CAJA} grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4`}>
        <Dato t="Estado"><Estado texto={est.texto} tono={est.tono} />{c.intentos > 1 && <span className="text-[#5C6B76]"> · {c.intentos} intentos</span>}</Dato>
        {!c.interno && <Dato t="CAE"><span className="font-mono">{c.cae ?? "—"}</span>{c.cae_vto && <div className="text-[#5C6B76]">vence {fecha(c.cae_vto)}</div>}</Dato>}
        <Dato t="Total"><span className="font-bold tabular-nums">{plata(c.importe_total)}</span></Dato>
        <Dato t="Pedido">{c.pedido_id ? <Link href={`/ventas/pedidos/${c.pedido_id}`} className="text-[#16577F] hover:underline">{c.pedido_id}</Link> : "—"}</Dato>
        <Dato t="Receptor">
          {c.cliente_id ? <Link href={`/ventas/clientes/${c.cliente_id}`} className="font-semibold text-[#16577F] hover:underline">{c.receptor_nombre ?? "—"}</Link> : (c.receptor_nombre ?? "—")}
          {c.receptor_domicilio && <div className="text-[#5C6B76]">{c.receptor_domicilio}</div>}
        </Dato>
        <Dato t="Documento">{c.doc_tipo === 99 ? "Consumidor final" : `${DOC_TIPOS[c.doc_tipo] ?? c.doc_tipo} ${c.doc_tipo === 80 || c.doc_tipo === 86 ? cuitLegible(c.doc_nro) : c.doc_nro}`}</Dato>
        <Dato t="Condición IVA">{c.receptor_condicion_iva ? CONDICION_RECEPTOR_TEXTO[c.receptor_condicion_iva] ?? c.receptor_condicion_iva : "—"}</Dato>
        <Dato t="Creado">{fechaHora(c.creado_ts)}{c.autorizado_ts && <div className="text-[#5C6B76]">autorizado {fechaHora(c.autorizado_ts)}</div>}</Dato>
        {esMl && enMl && <div className="col-span-2"><Dato t="En Mercado Libre"><TextoFacturaMl x={enMl} /></Dato></div>}
        {asociado && <div className="col-span-2"><Dato t="Anula a"><Rel r={asociado} /></Dato></div>}
        {c.asociado_externo && (
          <div className="col-span-2"><Dato t="Anula a">
            {nombreTipo(c.asociado_externo.tipo)} {numeroCbte(c.asociado_externo.punto_venta, c.asociado_externo.numero)}
            {c.asociado_externo.fecha && <> del {fecha(new Date(`${c.asociado_externo.fecha}T12:00:00`))}</>} (emitida fuera de Laucen){" "}
            <Link href={`/administracion/facturacion/nota-credito?rs=${c.emisor_id ?? ""}&tipo=${c.asociado_externo.tipo}&pv=${c.asociado_externo.punto_venta}&nro=${c.asociado_externo.numero}`}
              className="text-[#16577F] hover:underline">ver sus notas de crédito</Link>
          </Dato></div>
        )}
        {c.leyenda && <div className="col-span-2"><Dato t="Observaciones"><span className="whitespace-pre-wrap">{c.leyenda}</span></Dato></div>}
        {notas.length > 0 && <div className="col-span-2"><Dato t="Notas de crédito">
          {notas.map((n) => <div key={n.id}><Rel r={n} /> <Estado texto={ESTADOS_CBTE[n.estado]?.texto ?? n.estado} tono={ESTADOS_CBTE[n.estado]?.tono ?? "gris"} /></div>)}
        </Dato></div>}
      </div>

      {c.observaciones && (
        <p className={`text-xs rounded-lg px-3 py-2 mb-4 ${c.estado === "rechazado" ? "bg-[#FDF1EF] text-[#C03420]" : c.estado === "error" ? "bg-[#FFF8E5] text-[#8a6100]" : "bg-[#EEF3F8] text-[#16577F]"}`}>
          <b>ARCA:</b> {c.observaciones}
        </p>
      )}

      <h2 className="text-sm font-bold mb-2">Líneas</h2>
      <div className={`${CAJA_TABLA} mb-4`}>
        <table className={TABLA}>
          <thead className={THEAD}>
            <tr>
              <th className={TH}>Descripción</th><th className={THN}>Cantidad</th><th className={THN}>Unitario (con IVA)</th>
              {lineas.some((l) => l.bonif_pct > 0) && <th className={THN} title="Descuento del carrito de la tienda (forma de pago, promociones)">% Bonif.</th>}
              {discrimina && <><th className={THN}>IVA</th><th className={THN}>Neto</th><th className={THN}>IVA $</th></>}
              <th className={THN}>Total</th>
            </tr>
          </thead>
          <tbody>
            {lineas.map((l) => (
              <tr key={l.id} className={TR}>
                <td className={TD}>{l.descripcion}</td>
                <td className={TDN}>{l.cantidad.toLocaleString("es-AR")}</td>
                <td className={TDN}>{plata(l.precio_unit)}</td>
                {lineas.some((x) => x.bonif_pct > 0) && <td className={TDN}>{l.bonif_pct > 0 ? pct(l.bonif_pct) : ""}</td>}
                {discrimina && <><td className={TDN}>{pct(l.iva_pct)}</td><td className={TDN}>{plata(l.neto)}</td><td className={TDN}>{plata(l.iva)}</td></>}
                <td className={TDN}>{plata(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div>
          <h2 className="text-sm font-bold mb-2">IVA por alícuota</h2>
          <div className={CAJA_TABLA}>
            <table className={TABLA}>
              <thead className={THEAD}><tr><th className={TH}>Alícuota</th><th className={THN}>Neto gravado</th><th className={THN}>IVA</th></tr></thead>
              <tbody>
                {!discrimina && <tr><td colSpan={3} className={`${TD} text-[#5C6B76]`}>{c.interno ? "Documento no válido como factura." : "Comprobante C: no discrimina IVA."}</td></tr>}
                {c.iva_detalle.map((a, i) => (
                  <tr key={i} className={TR}>
                    <td className={TD}>{pct(a.pct)}</td>
                    <td className={TDN}>{plata(a.base)}</td>
                    <td className={TDN}>{plata(a.importe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className={`${CAJA} text-xs grid grid-cols-[1fr_auto] gap-y-1 self-start`}>
          <span className="text-[#5C6B76]">Neto</span><span className="text-right tabular-nums">{plata(c.importe_neto)}</span>
          <span className="text-[#5C6B76]">IVA</span><span className="text-right tabular-nums">{plata(c.importe_iva)}</span>
          <span className="font-bold">Total</span><span className="text-right tabular-nums font-bold">{plata(c.importe_total)}</span>
        </div>
      </div>

      {(c.pedido_a_arca?.xml || c.respuesta_arca?.xml) && (
        <details className="group">
          <summary className={DESPLEGABLE}>Lo que se mandó y lo que contestó ARCA (XML) <span className={FLECHA}>▾</span></summary>
          <div className="grid gap-3 mt-2">
            {c.pedido_a_arca?.xml && <div><span className={ETIQUETA}>Enviado</span><pre className="text-[10px] bg-[#FAFBFC] border border-[#E3E9F0] rounded-lg p-2 overflow-x-auto whitespace-pre-wrap break-all">{sinCredenciales(c.pedido_a_arca.xml)}</pre></div>}
            {c.respuesta_arca?.xml && <div><span className={ETIQUETA}>Recibido</span><pre className="text-[10px] bg-[#FAFBFC] border border-[#E3E9F0] rounded-lg p-2 overflow-x-auto whitespace-pre-wrap break-all">{sinCredenciales(c.respuesta_arca.xml)}</pre></div>}
          </div>
        </details>
      )}
    </Pantalla>
  );
}
