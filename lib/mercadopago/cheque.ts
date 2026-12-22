// El Excel «Reporte de impuesto al cheque» (Fer, 22/12): el impuesto a los débitos y créditos que retuvo Mercado Pago,
// por empresa, mes y cuenta, en un único archivo del Drive que se actualiza solo. El cálculo está en cheque-calculo.ts.
//
// Cada vuelta (la corre app/api/erp/tareas, cada 6 horas):
//   1. pide a Mercado Pago («Todas las transacciones») los meses terminados que falten de cada cuenta (los baja la cola
//      de la exportación, cola-export.ts);
//   2. arma el Excel con lo que hay y lo sube si cambió o si ya no está en la carpeta («Actualizar ahora» lo sube siempre);
//   3. si algo falla (cuenta desconectada, mes que no llega, no se pudo subir), avisa por mail. Lo que falta sale como
//      «sin dato» y los totales que lo necesitan, marcados «(incompleto)»: nunca 0 ni un total parcial como entero.

import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { consulta, una, ErrorErp } from "@/lib/erp/base";
import { leerArchivo } from "@/lib/mercadopago/normalizar";
import { periodos } from "@/lib/mercadopago/cola-export";
import { colaEnTabla } from "@/lib/mercadopago/exportacion";
import { mpGet } from "@/lib/mercadopago/conexion";
import { movimientosCheque, sumarPorMes, tablaCheque, traeImpuestos, mesArgentino, mesMas, mesesEntre, mesVisible,
  type Celda, type CuentaCheque, type FilaCheque, type MesCuenta, type MovCheque } from "@/lib/mercadopago/cheque-calculo";
import { estaEnCarpeta, subirACarpeta } from "@/lib/google/drive";
import { enviarMail, plantilla, escapar } from "@/lib/correo/mailer";
import { urlPanel } from "@/lib/tienda/dominios";

export const NOMBRE_ARCHIVO = "Reporte de impuesto al cheque.xlsx";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
/** Desde cuándo se piden reportes si la empresa no tiene su propio mes de arranque. */
const PRIMER_MES = "2025-07";

export type CuentaInfo = {
  conexionId: number | null; email: string; emisorId: number | null; cvu: string | null; estado: "activa" | "desconectada" | "sin conectar";
  meses: Map<string, MesCuenta>; problemas: string[];
};
export type EmpresaCheque = { emisorId: number; pestana: string; cierre: number; desde: string | null; cuentas: CuentaInfo[]; filas: FilaCheque[] };
export type Reporte = { ultimo: string; empresas: EmpresaCheque[]; sinEmpresa: CuentaInfo[]; problemas: string[] };

const soloNumeros = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** El CUIT de la cuenta según Mercado Pago (del inventario guardado; si es nueva, se le pregunta y se guarda). */
async function documentoDe(org: string, conexionId: number): Promise<string> {
  const f = await una<{ d: string | null }>(`select datos->'usuario'->>'documento' d from mp_export_sonda where conexion_id = $1 and datos->'usuario'->>'documento' is not null order by ts desc limit 1`, [conexionId]);
  if (f?.d) return soloNumeros(f.d);
  const yo = await mpGet<{ identification?: { number?: string }; nickname?: string }>(conexionId, "/users/me");
  const d = soloNumeros(yo.datos?.identification?.number);
  if (d) await consulta("insert into mp_export_sonda (organizacion_id, conexion_id, datos) values ($1, $2, $3)",
    [org, conexionId, JSON.stringify({ usuario: { documento: d, nickname: yo.datos.nickname ?? null } })]);
  return d;
}

/** Los meses con dato de una cuenta: sólo los que un reporte con las columnas de impuestos cubre enteros. */
async function mesesDe(conexionId: number): Promise<{ meses: Map<string, MesCuenta>; problemas: string[] }> {
  const ids = await consulta<{ id: number }>("select id::int from mp_export_archivo where conexion_id = $1 and fuente = 'settlement_report' order by bajado_ts desc, id desc", [conexionId]);
  const movs: MovCheque[] = [];
  const cubiertos = new Set<string>();
  const problemas: string[] = [];
  for (const { id } of ids) {
    const a = await una<{ nombre: string; desde: Date | null; hasta: Date | null; bajado_ts: Date; contenido: Buffer }>(
      "select nombre, desde, hasta, bajado_ts, contenido from mp_export_archivo where id = $1", [id]);
    if (!a) continue;
    const t = await leerArchivo({ id, fuente: "settlement_report", nombre: a.nombre, desde: a.desde, hasta: a.hasta, bajado: a.bajado_ts, contenido: a.contenido });
    if (!t || !traeImpuestos(t.cab)) continue;
    try { movs.push(...movimientosCheque(t, a.nombre)); } catch (e) { problemas.push(e instanceof Error ? e.message : String(e)); continue; }
    if (a.desde && a.hasta) {
      const d = new Date(a.desde), h = new Date(new Date(a.hasta).getTime() + 1000);
      for (let m = mesArgentino(d); m <= mesArgentino(h); m = mesMas(m, 1)) {
        const [y, n] = m.split("-").map(Number);
        if (d.getTime() <= Date.UTC(y, n - 1, 1, 3) && h.getTime() >= Date.UTC(y, n, 1, 3)) cubiertos.add(m);
      }
    }
  }
  const todos = sumarPorMes(movs);
  return { meses: new Map([...todos].filter(([m]) => cubiertos.has(m))), problemas };
}

const ultimoMesCerrado = () => mesMas(mesArgentino(new Date()), -1);

export async function armarReporte(org: string): Promise<Reporte> {
  const ultimo = ultimoMesCerrado();
  const emisores = await consulta<{ emisor_id: number; pestana: string; cierre_mes: number; desde_mes: string | null; cuit: string }>(`
    select x.emisor_id::int, x.pestana, x.cierre_mes, x.desde_mes, e.cuit::text from mp_cheque_empresa x join emisor e on e.id = x.emisor_id
     where x.organizacion_id = $1 order by x.emisor_id`, [org]);
  const conexiones = await consulta<{ id: number; email: string | null; nombre: string | null; mp_user_id: string; estado: string }>(
    "select id::int, email, nombre, mp_user_id::text, estado from mp_conexion where organizacion_id = $1 order by id", [org]);
  const anotadas = await consulta<{ email: string; emisor_id: number | null; cvu: string | null }>(
    "select email, emisor_id::int, cvu from mp_cheque_cuenta where organizacion_id = $1 order by email", [org]);
  const porMail = new Map(anotadas.map((a) => [a.email.toLowerCase(), a]));
  const cuentas: CuentaInfo[] = [];
  for (const c of conexiones) {
    const email = c.email ?? c.nombre ?? c.mp_user_id;
    const anotada = porMail.get(email.toLowerCase());
    const doc = await documentoDe(org, c.id);
    const emisorId = emisores.find((e) => soloNumeros(e.cuit) === doc)?.emisor_id ?? anotada?.emisor_id ?? null;
    const { meses, problemas } = await mesesDe(c.id);
    cuentas.push({ conexionId: c.id, email, emisorId, cvu: anotada?.cvu ?? null, estado: c.estado === "activa" ? "activa" : "desconectada", meses, problemas });
  }
  const conectadas = new Set(cuentas.map((c) => c.email.toLowerCase()));
  for (const a of anotadas.filter((x) => !conectadas.has(x.email.toLowerCase()))) {
    cuentas.push({ conexionId: null, email: a.email, emisorId: a.emisor_id, cvu: a.cvu, estado: "sin conectar", meses: new Map(), problemas: [] });
  }
  const sinEmpresa = cuentas.filter((c) => c.emisorId == null);
  const empresas = emisores.map((e) => {
    const suyas = cuentas.filter((c) => c.emisorId === e.emisor_id);
    // Las que no se sabe de quién son pueden ser de cualquiera: los totales de las dos quedan incompletos.
    const columnas: CuentaCheque[] = [...suyas, ...sinEmpresa].map((c) => ({ nombre: c.email, meses: c.meses }));
    return { emisorId: e.emisor_id, pestana: e.pestana, cierre: e.cierre_mes, desde: e.desde_mes, cuentas: [...suyas, ...sinEmpresa], filas: tablaCheque(columnas, e.cierre_mes, ultimo, e.desde_mes) };
  });
  const problemas: string[] = [];
  const dia = new Date(Date.now() - 3 * 3600_000).getUTCDate();
  for (const c of cuentas.filter((x) => x.conexionId != null)) {
    if (c.estado === "desconectada") problemas.push(`${c.email}: está desconectada de Mercado Pago; los meses nuevos no van a llegar hasta volver a conectarla.`);
    else if (dia >= 5 && !c.meses.has(ultimo)) {
      // Sólo si ya se pidió y la cola terminó sin traerlo: mientras está en camino no es un problema.
      const p = periodos(ultimo, ultimo, false)[0];
      const terminado = await una("select 1 from mp_export_item where conexion_id = $1 and fuente = 'settlement_report' and desde = $2 and hasta = $3 and estado not in ('pendiente', 'pedido')",
        [c.conexionId, p.desde, p.hasta]);
      if (terminado) problemas.push(`${c.email}: no se pudo traer de Mercado Pago el reporte de ${mesVisible(ultimo)}.`);
    }
    problemas.push(...c.problemas.map((p) => `${c.email}: ${p}`));
  }
  return { ultimo, empresas, sinEmpresa, problemas };
}

// ── El Excel ────────────────────────────────────────────────────────────

const PLATA = "#,##0.00";
const INCOMPLETO = '#,##0.00" (incompleto)";-#,##0.00" (incompleto)"';
const relleno = (color: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: color } });

export async function excelCheque(r: Reporte): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  for (const e of r.empresas) {
    const h = libro.addWorksheet(e.pestana.slice(0, 31), { views: [{ state: "frozen", xSplit: 1, ySplit: 3 }] });
    const ancho = 1 + e.cuentas.length * 3 + 2;
    h.getColumn(1).width = 38;
    for (let i = 2; i <= ancho - 1; i++) h.getColumn(i).width = 22;
    h.getColumn(ancho).width = 60;
    // Encabezado: cuenta, su CVU y las tres columnas.
    e.cuentas.forEach((c, i) => {
      const col = 2 + i * 3;
      h.mergeCells(1, col, 1, col + 2);
      h.mergeCells(2, col, 2, col + 2);
      h.getCell(1, col).value = c.email;
      h.getCell(2, col).value = c.cvu ? `CVU ${c.cvu}` : "CVU: falta cargar";
      ["Cobros", "Pagos y transferencias", "Total"].forEach((t, k) => { h.getCell(3, col + k).value = t; });
    });
    h.getCell(1, 1).value = "Impuesto a los débitos y créditos";
    h.getCell(2, 1).value = "retenido por Mercado Pago";
    h.getCell(3, 1).value = "Mes";
    h.getCell(3, ancho - 1).value = "Total empresa";
    h.getCell(3, ancho).value = "Falta";
    for (const n of [1, 2, 3]) { h.getRow(n).font = { bold: true }; h.getRow(n).alignment = { horizontal: "center" }; }
    for (const f of e.filas) {
      const fila = h.addRow([f.titulo]);
      const poner = (col: number, c: Celda) => {
        const x = fila.getCell(col);
        x.value = c.valor ?? "sin dato";
        x.alignment = { horizontal: "right" };
        if (c.valor != null) x.numFmt = c.incompleto ? INCOMPLETO : PLATA;
        if (c.incompleto) x.fill = relleno("FFFFE2B8");
      };
      f.cuentas.forEach((c, i) => { poner(2 + i * 3, c.cobros); poner(3 + i * 3, c.pagos); poner(4 + i * 3, c.total); });
      poner(ancho - 1, f.total);
      fila.getCell(ancho).value = f.falta.join(", ");
      if (f.tipo === "ejercicio") { fila.font = { bold: true }; fila.getCell(1).fill = relleno("FFDDE7F0"); }
    }
    h.addRow([]);
    h.addRow([`Último mes incluido: ${mesVisible(r.ultimo)}. Cobros: neto de devoluciones. «sin dato»: no hay información de esa cuenta en ese mes (no es cero). «(incompleto)»: falta alguna cuenta o mes; no usar como total.`]);
  }
  return Buffer.from(await libro.xlsx.writeBuffer());
}

// ── La vuelta ───────────────────────────────────────────────────────────

/** Pone en la cola los meses terminados que falten de cada cuenta conectada (desde el día 2). Devuelve cuántos. */
async function pedirFaltantes(org: string, r: Reporte): Promise<number> {
  if (new Date(Date.now() - 3 * 3600_000).getUTCDate() < 2) return 0;
  let n = 0;
  const cuentas = [...new Map(r.empresas.flatMap((e) => e.cuentas).concat(r.sinEmpresa).filter((c) => c.conexionId != null).map((c) => [c.conexionId!, c])).values()];
  for (const c of cuentas.filter((x) => x.estado === "activa")) {
    const desde = r.empresas.find((e) => e.emisorId === c.emisorId)?.desde ?? PRIMER_MES;
    const faltan = mesesEntre(desde, r.ultimo).filter((m) => !c.meses.has(m));
    if (!faltan.length) continue;
    const cola = colaEnTabla("mp_export_item", c.conexionId!, org);
    // La configuración del reporte (las columnas de impuestos), si la cuenta todavía no la tiene.
    await cola.crear([{ fuente: "config", desde: null, hasta: null, etiqueta: "configuración de los reportes" }]);
    for (const m of faltan) {
      const p = periodos(m, m, false)[0];
      n += await cola.crear([{ fuente: "settlement_report", ...p }]);
      // Uno que ya se había pedido y no sirvió (falló, o vino sin las columnas): se vuelve a pedir, una vez por día.
      await consulta(`update mp_export_item set estado = 'pendiente', intentos = 0, proximo_ts = now(), mensaje = null, actualizado_ts = now()
        where conexion_id = $1 and fuente = 'settlement_report' and desde = $2 and hasta = $3 and estado in ('listo', 'error') and actualizado_ts < now() - interval '20 hours'`,
        [c.conexionId, p.desde, p.hasta]);
    }
  }
  return n;
}

async function avisar(org: string, problemas: string[]) {
  const para = await consulta<{ email: string }>(`
    select distinct u.email from membresias m join usuarios u on u.id = m.usuario_id
     where m.organizacion_id = $1 and m.superadmin and upper(m.estado) = 'ACTIVO' and u.email is not null`, [org]);
  const huella = createHash("sha256").update(problemas.join("\n")).digest("hex").slice(0, 16);
  const panel = urlPanel();
  for (const p of para) {
    await enviarMail(org, {
      para: p.email, tipo: "impuesto_cheque", clave: `cheque:${huella}:${p.email}`, asunto: "Reporte de impuesto al cheque: hay un problema",
      remitente: { nombre: "Laucen", email: null },
      html: plantilla({ nombre: "Laucen", web: panel }, "El reporte del impuesto al cheque está incompleto",
        `<ul>${problemas.map((x) => `<li>${escapar(x)}</li>`).join("")}</ul>`, { texto: "Ver el reporte", url: `${panel}/administracion/mercadopago/cheque` }),
    });
  }
}

/** Una vuelta entera. Devuelve qué hizo, en criollo. `subirSiempre`: aunque no haya cambiado nada. */
export async function vueltaCheque(org: string, subirSiempre = false): Promise<string> {
  const cfg = await una<{ carpeta_id: string; huella: string | null }>("select carpeta_id, huella from mp_cheque_config where organizacion_id = $1", [org]);
  if (!cfg) throw new ErrorErp("El reporte del impuesto al cheque no está configurado.");
  await consulta("update mp_cheque_config set vuelta_ts = now() where organizacion_id = $1", [org]);
  let resultado: string, problemas: string[] = [];
  try {
    const r = await armarReporte(org);
    problemas = r.problemas;
    const pedidos = await pedirFaltantes(org, r);
    if (!r.empresas.some((e) => e.filas.length)) throw new ErrorErp("No hay ningún mes con datos para armar el reporte.");
    // La huella es de lo que se ve: un Excel armado dos veces no sale byte por byte igual.
    const huella = createHash("sha256").update(JSON.stringify(r.empresas.map((e) => [e.pestana, e.cuentas.map((c) => [c.email, c.cvu]), e.filas]))).digest("hex");
    let subido = false;
    if (subirSiempre || huella !== cfg.huella || !(await estaEnCarpeta(org, cfg.carpeta_id, NOMBRE_ARCHIVO))) {
      const id = await subirACarpeta(org, cfg.carpeta_id, { nombre: NOMBRE_ARCHIVO, contenido: await excelCheque(r), tipo: XLSX });
      await consulta("update mp_cheque_config set archivo_id = $2, huella = $3, subido_ts = now() where organizacion_id = $1", [org, id, huella]);
      subido = true;
    }
    resultado = `${subido ? "Archivo actualizado en el Drive" : "Sin cambios en el archivo"} (hasta ${mesVisible(r.ultimo)}).${pedidos ? ` Se pidieron ${pedidos} reportes a Mercado Pago.` : ""}`;
  } catch (e) {
    resultado = `No se pudo actualizar: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
    problemas = [...problemas, resultado];
  }
  await consulta("update mp_cheque_config set resultado = $2, problemas = $3 where organizacion_id = $1", [org, resultado, JSON.stringify(problemas)]);
  if (problemas.length) await avisar(org, problemas).catch((e) => console.error("[cheque] aviso", e instanceof Error ? e.message : e));
  return resultado;
}

/** Para la tarea periódica: cada 6 horas. */
export async function organizacionesParaCheque(): Promise<string[]> {
  return (await consulta<{ organizacion_id: string }>("select organizacion_id from mp_cheque_config where vuelta_ts is null or vuelta_ts < now() - interval '6 hours'")).map((x) => x.organizacion_id);
}
