// El cálculo del impuesto a los débitos y créditos que retiene Mercado Pago (Fer, 22/12). Puro.
//
// Sale del reporte «Todas las transacciones» (settlement_report):
//   · Cobros: en TAXES_DISAGGREGATED, lo de financial_entity = "debitos_creditos" (neto: las devoluciones restan).
//   · Pagos y transferencias: en las filas cuyo desglose tiene detail "tax_withholding_payer" o "…_payout", la columna
//     TAXES_AMOUNT (no el monto del desglose, que en algunas trae menos).
//   · Ingresos Brutos y otras retenciones no entran.
// El mes es el de SETTLEMENT_DATE en hora argentina. Los importes se informan en positivo (en el reporte son negativos).

export type Tabla = { cab: string[]; filas: string[][] };
export type MovCheque = { clave: string; mes: string; cobro: number; pago: number };

const NECESARIAS = ["SOURCE_ID", "TRANSACTION_TYPE", "SETTLEMENT_DATE", "TAXES_AMOUNT", "TAXES_DISAGGREGATED"];
const PAGOS = new Set(["tax_withholding_payer", "tax_withholding_payout"]);

const numero = (s: string | undefined) => {
  if (s == null || s.trim() === "") return null;
  const n = Number(s.trim().replace(/,(?=\d{1,2}$)/, "."));
  return Number.isFinite(n) ? n : null;
};
const centavos = (n: number) => Math.round(n * 100);

/** El mes "AAAA-MM" de un instante, en hora argentina (UTC−3 todo el año). */
export const mesArgentino = (d: Date) => new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 7);

/** ¿El archivo trae las columnas de impuestos? Los reportes viejos no: no sirven para este cálculo. */
export const traeImpuestos = (cab: string[]) => NECESARIAS.every((c) => cab.includes(c));

/** Las filas de un archivo con su clave sin duplicados (la misma fila en otro archivo da la misma clave; si un archivo
 *  la trae n veces, son n movimientos) y los importes en centavos. Si un desglose no se puede leer, tira: nunca se
 *  informa de menos sin avisar. */
export function movimientosCheque(t: Tabla, archivo: string): MovCheque[] {
  const col = (n: string) => t.cab.indexOf(n);
  const iId = col("SOURCE_ID"), iTipo = col("TRANSACTION_TYPE"), iNeto = col("SETTLEMENT_NET_AMOUNT"), iReal = col("REAL_AMOUNT"),
    iSaldo = col("SETTLEMENT_DATE"), iOp = col("TRANSACTION_DATE"), iRef = col("EXTERNAL_REFERENCE"), iTax = col("TAXES_AMOUNT"), iDes = col("TAXES_DISAGGREGATED");
  const veces = new Map<string, number>();
  const salida: MovCheque[] = [];
  t.filas.forEach((f, i) => {
    if (!f[iTipo]) return;
    const cuando = new Date(f[iSaldo] || f[iOp] || "");
    if (Number.isNaN(cuando.getTime())) throw new Error(`${archivo}, renglón ${i + 2}: no se entiende la fecha.`);
    const neto = numero(f[iNeto]) ?? numero(f[iReal]);
    const base = [f[iId], f[iTipo], neto ?? "", cuando.toISOString(), f[iRef] ?? ""].join("|");
    const nro = (veces.get(base) ?? 0) + 1;
    veces.set(base, nro);

    let cobro = 0, pago = 0;
    const des = (f[iDes] ?? "").trim();
    if (des && des !== "[]") {
      let lista: { financial_entity?: string; amount?: string | number; detail?: string }[];
      try { lista = JSON.parse(des); } catch { throw new Error(`${archivo}, renglón ${i + 2}: no se pudo leer el desglose de impuestos.`); }
      for (const x of lista) if (x.financial_entity === "debitos_creditos") cobro -= centavos(Number(x.amount ?? 0));
      if (lista.some((x) => PAGOS.has(x.detail ?? ""))) {
        const total = numero(f[iTax]);
        if (total == null) throw new Error(`${archivo}, renglón ${i + 2}: falta el importe del impuesto.`);
        pago -= centavos(total);
      }
    }
    salida.push({ clave: `${base}#${nro}`, mes: mesArgentino(cuando), cobro, pago });
  });
  return salida;
}

export type MesCuenta = { filas: number; cobros: number; pagos: number };

/** Suma por mes, sin repetir lo que viene en más de un archivo. En pesos. */
export function sumarPorMes(movs: Iterable<MovCheque>): Map<string, MesCuenta> {
  const vistos = new Set<string>();
  const m = new Map<string, MesCuenta>();
  for (const x of movs) {
    if (vistos.has(x.clave)) continue;
    vistos.add(x.clave);
    const a = m.get(x.mes) ?? { filas: 0, cobros: 0, pagos: 0 };
    a.filas++; a.cobros += x.cobro; a.pagos += x.pago;
    m.set(x.mes, a);
  }
  for (const a of m.values()) { a.cobros /= 100; a.pagos /= 100; }
  return m;
}

// ── Meses y ejercicios ──────────────────────────────────────────────────

export const mesMas = (mes: string, n: number) => {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export const mesesEntre = (desde: string, hasta: string) => {
  const l: string[] = [];
  for (let m = desde; m <= hasta; m = mesMas(m, 1)) l.push(m);
  return l;
};
export const mesVisible = (mes: string) => mes.split("-").reverse().join("/");

/** El ejercicio al que pertenece un mes, con cierre en `cierre` (6 = 30 de junio; 12 = 31 de diciembre). */
export function ejercicioDe(mes: string, cierre: number): { desde: string; hasta: string; nombre: string } {
  const [a, m] = mes.split("-").map(Number);
  const fin = m <= cierre ? a : a + 1;
  const hasta = `${fin}-${String(cierre).padStart(2, "0")}`;
  const desde = mesMas(hasta, -11);
  return { desde, hasta, nombre: cierre === 12 ? String(fin) : `${fin - 1}/${String(fin).slice(2)}` };
}

// ── La tabla de una empresa ─────────────────────────────────────────────

/** Una columna: una cuenta conectada o una que falta conectar. `meses` sólo tiene los meses con dato. */
export type CuentaCheque = { nombre: string; meses: Map<string, MesCuenta> };

/** null = sin dato. `incompleto`: suma sólo de lo que hay, nunca se muestra como total completo. */
export type Celda = { valor: number | null; incompleto: boolean };
export type FilaCheque = { tipo: "mes" | "ejercicio"; titulo: string; cuentas: { cobros: Celda; pagos: Celda; total: Celda }[]; total: Celda; falta: string[] };

const redondo = (n: number) => Math.round(n * 100) / 100;
const sumar = (celdas: Celda[]): Celda => {
  const con = celdas.filter((c) => c.valor != null);
  return { valor: con.length ? redondo(con.reduce((t, c) => t + c.valor!, 0)) : null, incompleto: con.length > 0 && (con.length < celdas.length || con.some((c) => c.incompleto)) };
};

/** Las filas de una empresa: un renglón por mes desde `desde` (sin él, desde el inicio del primer ejercicio con
 *  datos) hasta `ultimo` (el último mes terminado) y, al cierre de cada ejercicio (o al final, el acumulado del que está en curso), su total. */
export function tablaCheque(cuentas: CuentaCheque[], cierre: number, ultimo: string, desde?: string | null): FilaCheque[] {
  const conDato = cuentas.flatMap((c) => [...c.meses.keys()]).filter((m) => m <= ultimo && (!desde || m >= desde)).sort();
  if (!conDato.length) return [];
  const meses = mesesEntre(desde ?? ejercicioDe(conDato[0], cierre).desde, ultimo);
  const filas: FilaCheque[] = [];
  let delEjercicio: FilaCheque[] = [];
  for (const mes of meses) {
    const porCuenta = cuentas.map((c) => {
      const d = c.meses.get(mes);
      const cel = (v: number | undefined): Celda => ({ valor: v == null ? null : redondo(v), incompleto: false });
      return { cobros: cel(d?.cobros), pagos: cel(d?.pagos), total: cel(d && d.cobros + d.pagos) };
    });
    const fila: FilaCheque = { tipo: "mes", titulo: mesVisible(mes), cuentas: porCuenta, total: sumar(porCuenta.map((c) => c.total)),
      falta: cuentas.filter((c) => !c.meses.has(mes)).map((c) => c.nombre) };
    filas.push(fila);
    delEjercicio.push(fila);
    const e = ejercicioDe(mes, cierre);
    if (mes === e.hasta || mes === ultimo) {
      const del = delEjercicio;
      filas.push({
        tipo: "ejercicio",
        titulo: mes === e.hasta ? `Total ejercicio ${e.nombre}` : `Acumulado ejercicio ${e.nombre} (a ${mesVisible(mes)})`,
        cuentas: cuentas.map((_, i) => ({ cobros: sumar(del.map((f) => f.cuentas[i].cobros)), pagos: sumar(del.map((f) => f.cuentas[i].pagos)), total: sumar(del.map((f) => f.cuentas[i].total)) })),
        total: sumar(del.map((f) => f.total)),
        falta: cuentas.filter((c) => del.length && mesesEntre(desde && desde > e.desde ? desde : e.desde, mes).some((m) => !c.meses.has(m))).map((c) => c.nombre),
      });
      delEjercicio = [];
    }
  }
  return filas;
}
