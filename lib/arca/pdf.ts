// El PDF de un comprobante (factura o nota de crédito) con el QR de ARCA
// (RG 4892). Hecho con pdf-lib (sin navegador): sirve para bajarlo,
// mandarlo por mail o subirlo a Mercado Libre.

import { nombreInterno } from "@/lib/arca/nombre";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import bwipjs from "bwip-js/node";
import sharp from "sharp";
import { una, consulta, ErrorErp } from "@/lib/erp/base";
import { TIPOS_CBTE, DOC_TIPOS, CONDICION_RECEPTOR_TEXTO, emisorDe } from "@/lib/arca/facturar";

const IVA_EMISOR: Record<string, string> = { responsable_inscripto: "IVA Responsable Inscripto", monotributo: "Responsable Monotributo", exento: "IVA Exento" };
const pesos = (n: number) => `$ ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (iso: string) => iso.split("-").reverse().join("/");

/** Para que las fuentes estándar (WinAnsi) no rompan con caracteres raros. */
const limpio = (s: string) => s.normalize("NFC").replace(/[^\x20-\x7E -ÿ]/g, "?");

const cuitConGuiones = (c: string) => { const d = c.replace(/\D/g, ""); return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : c; };

/** El logo de la razón social o, si no tiene, el de la empresa (link público de
 *  Supabase Storage), listo para dibujar y sin su margen. Una falla de red o un
 *  archivo que no es imagen → sin logo. */
async function logoDe(doc: PDFDocument, org: string, delEmisor: string | null): Promise<PDFImage | null> {
  try {
    const logo = delEmisor || (await una<{ logo: string | null }>("select logo from empresa where organizacion_id = $1", [org]))?.logo;
    if (!logo || !/^https:\/\//.test(logo)) return null;
    const r = await fetch(logo, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    // Sin el margen blanco o transparente alrededor (Fer, 28/10: un logo de 1024×747 con el dibujo en
    // el medio salía chiquito), y en PNG: así entra cualquier formato (WebP incluido).
    const b = Buffer.from(await r.arrayBuffer());
    const recortado = await sharp(b).trim({ threshold: 25 }).png().toBuffer().catch(() => sharp(b).png().toBuffer());
    return await doc.embedPng(recortado);
  } catch (err) {
    console.error("[pdf] no se pudo poner el logo:", err);
    return null;
  }
}

export async function pdfComprobante(org: string, id: number): Promise<Uint8Array> {
  const c = await una<{ tipo_cbte: number; punto_venta: number; numero: string; fecha: string; doc_tipo: number; doc_nro: string; receptor_nombre: string | null;
    receptor_condicion_iva: number | null; receptor_domicilio: string | null; importe_total: string; importe_neto: string; importe_iva: string;
    iva_detalle: { pct: number; base: number; importe: number }[]; cae: string | null; cae_vto: string | null; estado: string; pedido_id: string | null; ambiente: string; emisor_id: string | null; leyenda: string | null; interno: boolean;
    asociado: { tipo: number; punto_venta: number; numero: number; fecha: string; interno?: boolean; pedido_id?: number } | null }>(`
    select tipo_cbte, punto_venta, numero, to_char(fecha, 'YYYY-MM-DD') fecha, doc_tipo, doc_nro, receptor_nombre, receptor_condicion_iva,
           receptor_domicilio, importe_total, importe_neto, importe_iva, iva_detalle, cae, to_char(cae_vto, 'YYYY-MM-DD') cae_vto, estado, leyenda, interno,
           pedido_id, ambiente, emisor_id,
           -- La factura que anula una nota de crédito: la de Laucen o una de afuera (asociado_externo).
           coalesce((select jsonb_build_object('tipo', a.tipo_cbte, 'punto_venta', a.punto_venta, 'numero', a.numero, 'fecha', to_char(a.fecha, 'YYYY-MM-DD'), 'interno', a.interno, 'pedido_id', a.pedido_id)
                       from comprobante a where a.id = comprobante.comprobante_asociado_id), asociado_externo) asociado
      from comprobante where id = $1 and organizacion_id = $2`, [id, org]);
  if (!c) throw new ErrorErp("El comprobante no existe.");
  if (c.estado !== "autorizado") throw new ErrorErp("El comprobante todavía no tiene CAE.");
  const e = await emisorDe(org, c.emisor_id ? Number(c.emisor_id) : null);
  if (!e) throw new ErrorErp("Faltan los datos del emisor.");
  const lineas = await consulta<{ descripcion: string; cantidad: string; precio_unit: string; iva_pct: string; neto: string; total: string; bonif_pct: string }>(
    "select descripcion, cantidad, precio_unit, iva_pct, neto, total, bonif_pct from comprobante_linea where comprobante_id = $1 order by orden, id", [id]);
  // Con alguna línea bonificada (descuento del carrito de la tienda), la columna «% Bonif.» y el precio unitario de antes del descuento.
  const conBonif = lineas.some((l) => Number(l.bonif_pct) > 0);
  const tipo = TIPOS_CBTE[c.tipo_cbte];
  const discrimina = tipo.letra === "A";

  const doc = await PDFDocument.create();
  const pagina = doc.addPage([595.28, 841.89]); // A4
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const fb = await doc.embedFont(StandardFonts.HelveticaBold);
  const gris = rgb(0.35, 0.4, 0.45);
  const texto = (p: PDFPage, s: string, x: number, y: number, size = 9, font: PDFFont = f, color = rgb(0, 0, 0)) => p.drawText(limpio(s), { x, y, size, font, color });
  const derecha = (p: PDFPage, s: string, xDer: number, y: number, size = 9, font: PDFFont = f) => texto(p, s, xDer - font.widthOfTextAtSize(limpio(s), size), y, size, font);

  // Encabezado: emisor a la izquierda, tipo/número a la derecha, letra en el medio.
  pagina.drawRectangle({ x: 30, y: 700, width: 535, height: 112, borderWidth: 1, borderColor: rgb(0, 0, 0) });
  pagina.drawLine({ start: { x: 297, y: 700 }, end: { x: 297, y: 772 }, thickness: 1 });
  // Un comprobante interno («Pedido FC / NC») va sin letra, sin punto de venta, sin CAE y sin QR: no es una factura.
  if (!c.interno) {
    pagina.drawRectangle({ x: 277, y: 772, width: 40, height: 40, borderWidth: 1, borderColor: rgb(0, 0, 0), color: rgb(1, 1, 1) });
    texto(pagina, tipo.letra, 289, 785, 24, fb);
    texto(pagina, `COD. ${String(c.tipo_cbte).padStart(3, "0")}`, 283, 775, 6, f);
  }
  // Con logo (el de la razón social o el de Configuración → Empresa), va arriba
  // a la izquierda y los datos del emisor bajan un poco y se aprietan.
  const logo = await logoDe(doc, org, e.logo);
  if (logo) {
    // Hasta 34 de alto (Fer, 28/10: un 20 % más chico que antes) y centrado en el blanco de arriba a la
    // izquierda: entre el borde y el recuadro de la letra (x 30–277) y entre el borde y la razón social (y 812–764).
    const k = Math.min(180 / logo.width, 34 / logo.height);
    const ancho = logo.width * k, alto = logo.height * k;
    pagina.drawImage(logo, { x: 153.5 - ancho / 2, y: 788 - alto / 2, width: ancho, height: alto });
  }
  const y0 = logo ? [754, 744, 735, 726, 717, 708] : [790, 760, 748, 736, 724, 712];
  texto(pagina, e.razon_social, 40, y0[0], logo ? 11 : 13, fb);
  texto(pagina, `Domicilio: ${e.domicilio ?? "-"}`, 40, y0[1], 8);
  texto(pagina, IVA_EMISOR[e.condicion_iva], 40, y0[2], 8);
  texto(pagina, `CUIT: ${cuitConGuiones(e.cuit)}`, 40, y0[3], 8);
  if (e.iibb) texto(pagina, `Ingresos Brutos: ${e.iibb}`, 40, y0[4], 8);
  if (e.inicio_actividades) texto(pagina, `Inicio de actividades: ${fecha(e.inicio_actividades)}`, 40, y0[5], 8);
  if (c.interno) {
    texto(pagina, nombreInterno(c), 330, 790, 14, fb);
    texto(pagina, "Documento no válido como factura", 330, 760, 10, fb);
  } else {
    texto(pagina, tipo.nombre.toUpperCase(), 330, 790, 13, fb);
    texto(pagina, `Punto de venta: ${String(c.punto_venta).padStart(5, "0")}   Comp. Nro: ${String(c.numero).padStart(8, "0")}`, 330, 760, 9, fb);
  }
  texto(pagina, `Fecha de emisión: ${fecha(c.fecha)}`, 330, 746, 9);
  if (!c.interno && c.ambiente !== "produccion") texto(pagina, "HOMOLOGACIÓN - SIN VALIDEZ FISCAL", 330, 716, 8, fb, rgb(0.75, 0.1, 0.1));

  // Receptor.
  pagina.drawRectangle({ x: 30, y: 640, width: 535, height: 54, borderWidth: 1, borderColor: rgb(0, 0, 0) });
  texto(pagina, `${DOC_TIPOS[c.doc_tipo] ?? "Doc."}: ${c.doc_tipo === 99 ? "-" : c.doc_nro}`, 40, 678, 9);
  texto(pagina, `Apellido y nombre / Razón social: ${c.receptor_nombre ?? "-"}`, 200, 678, 9);
  texto(pagina, `Condición frente al IVA: ${CONDICION_RECEPTOR_TEXTO[c.receptor_condicion_iva ?? 5] ?? "-"}`, 40, 662, 9);
  // Con comprobante asociado (nota de crédito), el domicilio se corta antes para dejarle lugar a la derecha.
  texto(pagina, `Domicilio: ${(c.receptor_domicilio ?? "-").slice(0, c.asociado && tipo.nc ? 40 : 70)}`, 40, 648, 9);
  if (c.pedido_id) derecha(pagina, `Pedido ${c.pedido_id}`, 555, 662, 8);
  if (c.asociado && tipo.nc) {
    const a = c.asociado;
    derecha(pagina, `Comprobante asociado: ${a.interno ? nombreInterno({ tipo_cbte: a.tipo, numero: a.numero, pedido_id: a.pedido_id }) : `${TIPOS_CBTE[a.tipo]?.nombre ?? "Factura"} ${String(a.punto_venta).padStart(5, "0")}-${String(a.numero).padStart(8, "0")}`}${a.fecha ? ` del ${fecha(a.fecha)}` : ""}`, 555, 648, 8);
  }

  // Detalle.
  let y = 620;
  pagina.drawRectangle({ x: 30, y: y - 4, width: 535, height: 16, color: rgb(0.9, 0.92, 0.94) });
  texto(pagina, "Descripción", 36, y, 8, fb);
  const xUnit = conBonif ? 410 : 440;
  derecha(pagina, "Cant.", conBonif ? 335 : 360, y, 8, fb);
  derecha(pagina, discrimina ? "P. unit. s/IVA" : "P. unitario", xUnit, y, 8, fb);
  if (conBonif) derecha(pagina, "% Bonif.", 455, y, 8, fb);
  if (discrimina) derecha(pagina, "IVA", 490, y, 8, fb);
  derecha(pagina, discrimina ? "Subtotal s/IVA" : "Subtotal", 559, y, 8, fb);
  y -= 18;
  for (const l of lineas) {
    if (y < 190) break; // una página alcanza para los pedidos de hoy; si no, se corta (TODO: más páginas)
    const cant = Number(l.cantidad);
    const desc = limpio(l.descripcion);
    const largo = conBonif ? 56 : 62;
    const corte = desc.length > largo ? desc.slice(0, largo) + "…" : desc;
    texto(pagina, corte, 36, y, 8);
    derecha(pagina, cant.toLocaleString("es-AR"), conBonif ? 335 : 360, y, 8);
    const bonif = Number(l.bonif_pct);
    // Bonificada: el unitario es el de antes del descuento (sin IVA, en la A); si no, como siempre.
    const unit = discrimina ? (bonif > 0 ? Number(l.precio_unit) / (1 + Number(l.iva_pct) / 100) : Number(l.neto) / cant) : Number(l.precio_unit);
    derecha(pagina, pesos(unit), xUnit, y, 8);
    if (conBonif) derecha(pagina, bonif > 0 ? `${bonif.toLocaleString("es-AR", { maximumFractionDigits: 2 })}%` : "", 455, y, 8);
    if (discrimina) derecha(pagina, `${Number(l.iva_pct)}%`, 490, y, 8);
    derecha(pagina, pesos(discrimina ? Number(l.neto) : Number(l.total)), 559, y, 8);
    y -= 14;
  }

  // Observaciones (la leyenda que pidió el comprador, lib/facturacion/revision.ts): debajo del detalle.
  if (c.leyenda?.trim()) {
    const renglones = limpio(c.leyenda.trim()).match(/.{1,100}(\s|$)/g)?.slice(0, 3) ?? [];
    y -= 6;
    texto(pagina, "Observaciones:", 36, y, 8, fb);
    for (const r of renglones) { if (y < 190) break; texto(pagina, r.trim(), 110, y, 8); y -= 11; }
  }

  // Totales.
  let yt = 170;
  pagina.drawLine({ start: { x: 30, y: 185 }, end: { x: 565, y: 185 }, thickness: 0.5, color: gris });
  if (discrimina) {
    derecha(pagina, `Importe neto gravado: ${pesos(Number(c.importe_neto))}`, 559, yt, 9); yt -= 13;
    for (const a of c.iva_detalle ?? []) { derecha(pagina, `IVA ${Number(a.pct)}%: ${pesos(Number(a.importe))}`, 559, yt, 9); yt -= 13; }
  } else if (tipo.letra === "B" && Number(c.importe_iva) > 0) {
    // Ley 27.743 (transparencia fiscal): el IVA contenido se informa en B.
    texto(pagina, `Régimen de Transparencia Fiscal al Consumidor (Ley 27.743) - IVA contenido: ${pesos(Number(c.importe_iva))}`, 36, yt, 7, f, gris);
    yt -= 13;
  }
  derecha(pagina, `TOTAL: ${pesos(Number(c.importe_total))}`, 559, yt - 4, 12, fb);

  if (c.interno) {
    texto(pagina, "Documento no válido como factura", 36, 60, 11, fb);
    return doc.save();
  }

  // CAE y QR.
  const qrDatos = {
    ver: 1, fecha: c.fecha, cuit: Number(e.cuit.replace(/\D/g, "")), ptoVta: c.punto_venta, tipoCmp: c.tipo_cbte, nroCmp: Number(c.numero),
    importe: Number(c.importe_total), moneda: "PES", ctz: 1, tipoDocRec: c.doc_tipo, nroDocRec: Number(c.doc_nro) || 0, tipoCodAut: "E", codAut: Number(c.cae),
  };
  const qrUrl = `https://www.afip.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(qrDatos)).toString("base64")}`;
  const png = await bwipjs.toBuffer({ bcid: "qrcode", text: qrUrl, scale: 3 });
  const qr = await doc.embedPng(png);
  pagina.drawImage(qr, { x: 36, y: 40, width: 90, height: 90 });
  texto(pagina, "Comprobante autorizado por ARCA", 140, 110, 9, fb);
  texto(pagina, `CAE: ${c.cae}`, 140, 95, 9);
  texto(pagina, `Vencimiento del CAE: ${c.cae_vto ? fecha(c.cae_vto) : "-"}`, 140, 82, 9);
  return doc.save();
}
