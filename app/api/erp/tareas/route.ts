// Tareas periódicas del ERP: pg_cron de Supabase lo revisa cada 2 minutos pero
// sólo lo llama (?clave=, tabla erp_llave) si hay algo pendiente de verdad, y
// como red de seguridad cada media hora (Fer, 3/10). Hoy: facturación automática (pedidos que
// llegaron al estado elegido) y reintento de comprobantes con error; comprobantes de pago cuya
// transferencia todavía no aparecía en Mercado Pago; ventas
// facturadas a cuenta corriente; asientos contables que falten; e
// importaciones que siguen solas en segundo plano; la cola de salida a
// Mercado Libre (lib/mercadolibre/cola.ts) y, de 2 a 5, la barrida nocturna
// y la lectura de la facturación de ML (lib/mercadolibre/facturacion.ts) y de las declaraciones juradas que el
// contador dejó en el Drive (lib/impuestos/drive-ddjj.ts) y el Libro de IVA al Drive (lib/administracion/libro-iva-drive.ts).

import { after } from "next/server";
import { revalidateTag } from "next/cache";
import { pool } from "@/db";
import { asegurarEsquemaErp } from "@/lib/erp/esquema";
import { facturarPendientes } from "@/lib/arca/facturar";
import { sincronizarVentasCc } from "@/lib/administracion/cc";
import { contabilizarPendientes } from "@/lib/administracion/contabilidad";
import { ejecutarImportacion } from "@/lib/importar/ejecutar";
import { avanzar as avanzarVs } from "@/lib/importar/virtualseller";
import { procesarCola, hayPendientes } from "@/lib/mercadolibre/cola";
import { procesarCambiosStock, sincronizarStockMl, variacionesConEventos } from "@/lib/mercadolibre/stock";
import { barridaNocturna, enVentanaBarrida } from "@/lib/mercadolibre/barrida";
import { hayMotivosPendientes, leerMotivosPendientes } from "@/lib/mercadolibre/moderaciones";
import { traerFacturacionMl, facturacionPendiente, facturacionAReintentar, enVentanaFacturacion } from "@/lib/mercadolibre/facturacion";
import { procesarFacturasMl, hayFacturasMlPendientes } from "@/lib/mercadolibre/facturas-pdf";
import { revisarFacturadas } from "@/lib/facturacion/revision";
import { reintentarFacturasWhatsapp } from "@/lib/facturacion/envio";
import { reintentarComprobantes } from "@/lib/pagos/comprobante";
import { repasarComprobantesWhatsapp } from "@/lib/pagos/comprobante-whatsapp";
import { hayLecturaFullPendiente, leerFull } from "@/lib/full/lectura";
import { avisarDejarFull } from "@/lib/full/dejar-full";
import { hayCargosFullPendientes, leerCargosFull } from "@/lib/full/costos";
import { hayConsultasPendientes, responderConsultas } from "@/lib/mercadolibre/consultas";
import { hayPreparacionesPendientes, prepararPendientes } from "@/lib/mercadolibre/preparaciones";
import { hayAgrupadoPendiente, avanzarAgrupado } from "@/lib/mercadolibre/agrupado-auto";
import { leerDdjjDelDrive, organizacionesParaLeerDrive } from "@/lib/impuestos/drive-ddjj";
import { leerFacturasDelDrive, organizacionesParaLeerFacturas } from "@/lib/compras/drive-facturas";
import { vueltaLibrosIva, organizacionesParaLibroIva } from "@/lib/administracion/libro-iva-drive";
import { vueltaCheque, organizacionesParaCheque } from "@/lib/mercadopago/cheque";
import { renovarTokensInstagram } from "@/lib/mensajes/instagram";
import { avisarErroresDelAsistente } from "@/lib/asistente/avisos-errores";
import { anunciosMetaPendientes, leerAnunciosMeta } from "@/lib/publicidad/meta-ads";
import { googleAdsPendientes, leerGoogleAds } from "@/lib/publicidad/google-ads";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request) {
  await asegurarEsquemaErp();
  const clave = new URL(req.url).searchParams.get("clave");
  const ok = clave ? await pool.query("select 1 from erp_llave where id = 1 and clave = $1", [clave]) : null;
  if (!ok?.rowCount) return new Response("No", { status: 403 });
  const t0 = Date.now();
  const informe: Record<string, unknown> = {};
  const orgs = (await pool.query<{ organizacion_id: string }>("select distinct organizacion_id from emisor")).rows;
  for (const { organizacion_id } of orgs) {
    if (Date.now() - t0 > 60_000) break;
    informe[organizacion_id] = {
      facturacion: await facturarPendientes(organizacion_id, t0 + 60_000),
      // Lo que el comprador escribió después de la factura: si pide cambiarla, se refactura (lib/facturacion/revision.ts).
      refacturacion: await revisarFacturadas(organizacion_id, t0 + 60_000).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
      // Facturas por WhatsApp que quedaron pendientes (plantilla en aprobación, sin línea…).
      whatsapp: await reintentarFacturasWhatsapp(organizacion_id, t0 + 60_000).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
      // Comprobantes de pago cuya transferencia todavía no aparecía en Mercado Pago (lib/pagos/comprobante.ts).
      comprobantes: await reintentarComprobantes(organizacion_id, t0 + 60_000).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
      // Fotos y PDF de WhatsApp de clientes con un pedido sin pagar que no quedaron cargados como comprobante.
      comprobantes_whatsapp: await repasarComprobantesWhatsapp(organizacion_id, t0 + 60_000).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
    };
  }
  // Lo que resolvió (o no pudo) la revisión automática de errores del asistente: mail a Fer y a quien avisó.
  const errores = await avisarErroresDelAsistente().catch((e) => (e instanceof Error ? e.message : String(e)));
  if (errores) informe.errores_asistente = errores;
  // Administración: sólo las organizaciones que ya usan algo de ella (o facturan).
  const adm = (await pool.query<{ organizacion_id: string }>(`
    select organizacion_id from emisor union select organizacion_id from plan_cuenta
     union select organizacion_id from cuenta_fondos union select organizacion_id from factura_compra`)).rows;
  for (const { organizacion_id } of adm) {
    if (Date.now() - t0 > 40_000) break;
    const r: Record<string, unknown> = (informe[organizacion_id] as Record<string, unknown>) ?? {};
    try {
      r.cuenta_corriente = await sincronizarVentasCc(organizacion_id);
      r.contabilidad = await contabilizarPendientes(organizacion_id, t0 + 40_000);
    } catch (e) {
      r.error_administracion = e instanceof Error ? e.message : String(e);
    }
    informe[organizacion_id] = r;
  }
  // Importaciones en segundo plano: después de contestar (con after), así
  // pg_net no queda esperando ~100 s y no frena las otras llamadas de la base
  // (el barrido de Mercado Libre usa la misma cola).
  const imps = (await pool.query<{ id: number; organizacion_id: string; usuario_id: string | null }>(
    "select id::int, organizacion_id, usuario_id from importacion where segundo_plano and estado = 'ejecutando' order by id")).rows;
  const vs = (await pool.query<{ id: number; organizacion_id: string }>(
    "select id::int, organizacion_id from importacion_vs where estado in ('cargando', 'importando') or coalesce((resumen ->> 'iva_en_curso')::boolean, false) order by id")).rows;
  // Stock que cruzó el umbral (eventos de mover_stock): se encola enseguida
  // la pausa de esas publicaciones, sin esperar al barrido de media hora.
  const conEventos = (await pool.query<{ organizacion_id: string }>(`
    select distinct organizacion_id from evento where tipo = 'stock_bajo_umbral' and procesado_ts is null`)).rows;
  for (const { organizacion_id } of conEventos) {
    try {
      const vars = await variacionesConEventos(organizacion_id);
      if (vars.length) informe[`stock_${organizacion_id}`] = await sincronizarStockMl(organizacion_id, vars, t0 + 50_000);
    } catch (e) {
      informe[`stock_${organizacion_id}_error`] = e instanceof Error ? e.message : String(e);
    }
  }
  // Cambios de stock que no se avisaron al instante (falló la llamada de
  // pg_net a /api/erp/stock; ver db/stock.sql): lo mismo que haría esa ruta.
  try {
    const cambios = await procesarCambiosStock();
    if (cambios.variaciones) informe.cambios_stock = cambios;
    for (const canal of cambios.tiendas) revalidateTag(`tienda-${canal}`);
  } catch (e) {
    informe.cambios_stock_error = e instanceof Error ? e.message : String(e);
  }
  // Los tokens de Instagram duran 60 días: de noche se renuevan los que vencen en menos de 20 (lib/mensajes/instagram.ts).
  if (enVentanaBarrida()) informe.instagram = await renovarTokensInstagram().catch((e) => (e instanceof Error ? e.message : String(e)));
  // El gasto de los anuncios de Meta (embudo de publicidad): cada 3 horas, sólo lectura (lib/publicidad/meta-ads.ts).
  for (const org of await anunciosMetaPendientes()) {
    if (Date.now() - t0 > 30_000) break;
    informe[`meta_ads_${org}`] = await leerAnunciosMeta(org).catch((e) => (e instanceof Error ? e.message : String(e)));
  }
  // Lo mismo con Google Ads (lib/publicidad/google-ads.ts).
  for (const org of await googleAdsPendientes()) {
    if (Date.now() - t0 > 35_000) break;
    informe[`google_ads_${org}`] = await leerGoogleAds(org).catch((e) => (e instanceof Error ? e.message : String(e)));
  }
  // Mercado Libre: la cola de salida (hasta ~45 s) y, de noche, la barrida.
  // Van en paralelo con las importaciones: son pedidos a ML, no a la base.
  const cola = await hayPendientes();
  const barrida = enVentanaBarrida() && !!(await pool.query(
    "select 1 from canal where tipo = 'mercadolibre' and estado = 'activo' and coalesce((config ->> 'sincronizar_stock')::boolean, false) limit 1")).rowCount;
  if (imps.length || vs.length) {
    informe.importaciones = imps.map((i) => i.id);
    informe.importaciones_vs = vs.map((i) => i.id);
  }
  // La facturación de ML (sólo lectura): una vez por noche y por cuenta.
  // La lectura del día, de 8 a 10 (lejos de la barrida de 2 a 5, Fer 4/11); si falló, se reintenta a la hora, nunca durante la barrida.
  // Lo que quedó a medias sigue enseguida, de a poco (unos 5 pedidos por minuto: lib/mercadolibre/cupo-facturacion.ts).
  const facturacionMl = !enVentanaBarrida()
    && ((enVentanaFacturacion() && await facturacionPendiente().catch(() => false)) || await facturacionAReintentar().catch(() => false));
  if (cola) informe.cola_ml = true;
  if (barrida) informe.barrida_ml = true;
  if (facturacionMl) informe.facturacion_ml = true;
  // Los PDF de las facturas de ML y MP que todavía no pasaron a Facturas de compra (lib/mercadolibre/facturas-pdf.ts).
  const pdfMl = await hayFacturasMlPendientes().catch(() => false);
  if (pdfMl) informe.facturas_pdf_ml = true;
  // Por qué está en revisión cada publicación (sólo lectura, una vez por día cada una).
  const motivos = await hayMotivosPendientes().catch(() => false);
  if (motivos) informe.motivos_revision_ml = true;
  // Lo que hay en Full de cada cuenta (sólo lectura, cada media hora) y la conciliación (lib/full/lectura.ts).
  const full = await hayLecturaFullPendiente().catch(() => false);
  if (full) informe.full_ml = true;
  // Lo que cobró ML por Full (facturación, sólo lectura; 5 pedidos por minuto: unos pocos por vuelta).
  const cargosFull = await hayCargosFullPendientes().catch(() => false);
  if (cargosFull) informe.cargos_full_ml = true;
  // Consultas de sólo lectura a ML que pidió una sesión (lib/mercadolibre/consultas.ts).
  const consultasMl = await hayConsultasPendientes().catch(() => false);
  if (consultasMl) informe.consultas_ml = true;
  // Lotes que pidió preparar una sesión (agrupar planes, títulos; lib/mercadolibre/preparaciones.ts). Sólo prepara.
  const preparaciones = await hayPreparacionesPendientes().catch(() => false);
  if (preparaciones) informe.preparaciones_ml = true;
  // El agrupado de planes en tandas que autorizó Fer con un clic (lib/mercadolibre/agrupado-auto.ts).
  const agrupado = await hayAgrupadoPendiente().catch(() => false);
  if (agrupado) informe.agrupado_ml = true;
  // Las declaraciones que el contador dejó en el Drive (lib/impuestos/drive-ddjj.ts): una vez por noche.
  const ddjjDrive = enVentanaBarrida() ? await organizacionesParaLeerDrive().catch(() => [] as string[]) : [];
  if (ddjjDrive.length) informe.ddjj_drive = ddjjDrive.length;
  // Las facturas de compra que se dejan en las carpetas del Drive (lib/compras/drive-facturas.ts): también una vez por noche.
  const facturasDrive = enVentanaBarrida() ? await organizacionesParaLeerFacturas().catch(() => [] as string[]) : [];
  if (facturasDrive.length) informe.facturas_drive = facturasDrive.length;
  // El Libro de IVA al Drive (lib/administracion/libro-iva-drive.ts): una vez por noche, de 3 a 5 (hora argentina), así
  // ya se leyeron las declaraciones de la 1.ª hora y un mes recién liquidado no se vuelve a subir.
  const horaAr = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  const libroIva = horaAr >= 3 && horaAr < 5 ? await organizacionesParaLibroIva().catch(() => [] as string[]) : [];
  if (libroIva.length) informe.libro_iva = libroIva.length;
  // El Excel del impuesto al cheque en el Drive (lib/mercadopago/cheque.ts): pide los meses que falten y lo actualiza.
  const cheque = await organizacionesParaCheque().catch(() => [] as string[]);
  if (cheque.length) informe.impuesto_cheque = cheque.length;
  if (imps.length || vs.length || cola || barrida || facturacionMl || pdfMl || motivos || full || consultasMl || cargosFull || preparaciones || agrupado || ddjjDrive.length || facturasDrive.length || libroIva.length || cheque.length) {
    after(async () => {
      await Promise.all([
        (async () => {
          for (const org of cheque) {
            try {
              console.log("[tareas] impuesto al cheque", org, await vueltaCheque(org));
            } catch (e) {
              console.error("[tareas] impuesto al cheque", org, e instanceof Error ? e.message : e);
            }
          }
        })(),
        (async () => {
          for (const org of ddjjDrive) {
            try {
              console.log("[tareas] declaraciones del Drive", org, JSON.stringify(await leerDdjjDelDrive(org, "drive", { hastaMs: t0 + 100_000 })));
            } catch (e) {
              console.error("[tareas] declaraciones del Drive", org, e instanceof Error ? e.message : e);
            }
          }
          for (const org of libroIva) {
            try {
              console.log("[tareas] libro de IVA al Drive", org, JSON.stringify(await vueltaLibrosIva(undefined, org)));
            } catch (e) {
              console.error("[tareas] libro de IVA al Drive", org, e instanceof Error ? e.message : e);
            }
          }
          for (const org of facturasDrive) {
            try {
              console.log("[tareas] facturas del Drive", org, JSON.stringify(await leerFacturasDelDrive(org, "drive", { hastaMs: t0 + 110_000 })));
            } catch (e) {
              console.error("[tareas] facturas del Drive", org, e instanceof Error ? e.message : e);
            }
          }
        })(),
        (async () => {
          if (!facturacionMl) return;
          try {
            console.log("[tareas] facturación ML", JSON.stringify(await traerFacturacionMl(null, { hastaMs: t0 + 100_000, periodos: 2, seguir: true })));
          } catch (e) {
            console.error("[tareas] facturación ML", e instanceof Error ? e.message : e);
          }
        })(),
        // Los PDF de las facturas de ML y MP que ya se leyeron y todavía no se cargaron (Fer, 4/11; sale enseguida si no hay).
        (async () => {
          // Nunca a la vez que la lectura de la facturación: las dos piden a ML y se rechazan por exceso de pedidos.
          if (!pdfMl || facturacionMl) return;
          try {
            const r = await procesarFacturasMl(null, t0 + 110_000);
            if (r.procesadas) console.log("[tareas] facturas PDF de ML", JSON.stringify(r));
          } catch (e) {
            console.error("[tareas] facturas PDF de ML", e instanceof Error ? e.message : e);
          }
        })(),
        (async () => {
          try {
            if (cola) console.log("[tareas] cola ML", JSON.stringify(await procesarCola(t0 + 45_000)));
            if (barrida) {
              console.log("[tareas] barrida ML", JSON.stringify(await barridaNocturna(t0 + 100_000)));
              // Lo que encoló la barrida sale enseguida.
              if (t0 + 108_000 - Date.now() > 10_000) await procesarCola(t0 + 108_000);
            }
          } catch (e) {
            console.error("[tareas] Mercado Libre", e instanceof Error ? e.message : e);
          }
        })(),
        (async () => {
          try {
            if (preparaciones) console.log("[tareas] preparaciones ML", JSON.stringify(await prepararPendientes(t0 + 110_000)));
            if (agrupado) console.log("[tareas] agrupado ML", JSON.stringify(await avanzarAgrupado(t0 + 110_000)));
          } catch (e) {
            console.error("[tareas] preparaciones ML", e instanceof Error ? e.message : e);
          }
        })(),
        (async () => {
          if (!consultasMl) return;
          try {
            console.log("[tareas] consultas ML", JSON.stringify(await responderConsultas(t0 + 60_000)));
          } catch (e) {
            console.error("[tareas] consultas ML", e instanceof Error ? e.message : e);
          }
        })(),
        (async () => {
          if (!full && !cargosFull) return;
          try {
            if (full) console.log("[tareas] Full ML", JSON.stringify(await leerFull(null, t0 + 90_000)));
            // Un producto de Full que quedó en 0 sin nada en camino: mail al superadministrador para probar «Dejar de ofrecer Full».
            if (full) await avisarDejarFull(null).catch((e) => console.error("[tareas] aviso dejar Full", e instanceof Error ? e.message : e));
            if (cargosFull) console.log("[tareas] cargos de Full ML", JSON.stringify(await leerCargosFull(null, t0 + 100_000)));
          } catch (e) {
            console.error("[tareas] Full ML", e instanceof Error ? e.message : e);
          }
        })(),
        (async () => {
          if (!motivos) return;
          try {
            console.log("[tareas] motivos de revisión ML", JSON.stringify(await leerMotivosPendientes(null, t0 + 40_000)));
          } catch (e) {
            console.error("[tareas] motivos de revisión ML", e instanceof Error ? e.message : e);
          }
        })(),
        (async () => {
          for (const i of vs) {
            if (t0 + 105_000 - Date.now() < 10_000) break;
            await avanzarVs(i.organizacion_id, i.id, t0 + 105_000);
          }
          for (const i of imps) {
            const resto = t0 + 105_000 - Date.now();
            if (resto < 10_000) break;
            try {
              const r = await ejecutarImportacion(i.organizacion_id, i.id, i.usuario_id ?? "sistema", resto);
              if (!r.pendientes) await pool.query("update importacion set segundo_plano = false where id = $1", [i.id]);
            } catch (e) {
              // "Ya se está ejecutando": la está procesando la pantalla; la próxima vuelta sigue.
              console.error("[tareas] importación", i.id, e instanceof Error ? e.message : e);
            }
          }
        })(),
      ]);
    });
  }
  return Response.json({ ok: true, segundos: Math.round((Date.now() - t0) / 1000), informe });
}
