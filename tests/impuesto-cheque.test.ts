import { test } from "node:test";
import assert from "node:assert/strict";
import { leerCsvMp } from "@/lib/mercadopago/normalizar";
import { movimientosCheque, sumarPorMes, tablaCheque, ejercicioDe, traeImpuestos, type MesCuenta } from "@/lib/mercadopago/cheque-calculo";

const CAB = "EXTERNAL_REFERENCE,SOURCE_ID,TRANSACTION_TYPE,SETTLEMENT_NET_AMOUNT,SETTLEMENT_DATE,METADATA,TAXES_AMOUNT,TAXES_DISAGGREGATED,DESCRIPTION";
const des = (l: [string, string, string][]) => `"[${l.map(([e, a, d]) => `{"financial_entity":"${e}","amount":"${a}","detail":"${d}"}`).join(",")}]"`;
const fila = (id: string, fecha: string, total: string, d: string, tipo = "SETTLEMENT") => `"r",${id},${tipo},-100.00,${fecha},"[{}]",${total},${d},x`;

test("cobros netos por el desglose; pagos por TAXES_AMOUNT; sin Ingresos Brutos; sin repetir entre archivos", () => {
  const csv = [CAB,
    fila("1", "2025-07-10T10:00:00.000-03:00", "-9.00", des([["debitos_creditos", "-6.00", "tax_withholding_collector"], ["cordoba", "-3.00", "tax_withholding_sirtac"]])),
    fila("2", "2025-07-11T10:00:00.000-03:00", "2.00", des([["debitos_creditos", "2.00", "tax_withholding_collector"]]), "REFUND"),
    fila("3", "2025-07-31T23:59:00.000-04:00", "-864.72", des([["tax_withholding_payer", "-800.00", "tax_withholding_payer"]])), // ya es agosto en hora argentina
    fila("4", "2025-07-12T10:00:00.000-03:00", "-60.00", des([["tax_withholding_payout", "-60.00", "tax_withholding_payout"]])),
  ].join("\n");
  const t = leerCsvMp(csv);
  assert.ok(traeImpuestos(t.cab));
  const m = sumarPorMes([...movimientosCheque(t, "a"), ...movimientosCheque(t, "b")]);
  assert.deepEqual(m.get("2025-07"), { filas: 3, cobros: 4, pagos: 60 });
  assert.deepEqual(m.get("2025-08"), { filas: 1, cobros: 0, pagos: 864.72 });
});

test("también con punto y coma", () => {
  const csv = [CAB.replaceAll(",", ";"), `"r";1;SETTLEMENT;-1,00;2025-09-01T10:00:00-03:00;"[{}]";-6,00;${des([["tax_withholding_payer", "-6.00", "tax_withholding_payer"]])};x`].join("\n");
  assert.equal(sumarPorMes(movimientosCheque(leerCsvMp(csv), "a")).get("2025-09")!.pagos, 6);
});

test("ejercicios y marcas de incompleto", () => {
  assert.deepEqual(ejercicioDe("2025-07", 6), { desde: "2025-07", hasta: "2026-06", nombre: "2025/26" });
  assert.deepEqual(ejercicioDe("2025-07", 12), { desde: "2025-01", hasta: "2025-12", nombre: "2025" });
  const mes = (c: number): MesCuenta => ({ filas: 1, cobros: c, pagos: 1 });
  const filas = tablaCheque([{ nombre: "a", meses: new Map([["2026-06", mes(10)], ["2026-07", mes(20)]]) }, { nombre: "b", meses: new Map() }], 6, "2026-07");
  const junio = filas.find((f) => f.titulo === "06/2026")!;
  assert.deepEqual(junio.total, { valor: 11, incompleto: true });
  assert.deepEqual(junio.cuentas[1].total, { valor: null, incompleto: false });
  const total = filas.find((f) => f.titulo === "Total ejercicio 2025/26")!;
  assert.deepEqual(total.cuentas[0].total, { valor: 11, incompleto: true }); // faltan 11 meses
  const acumulado = filas.at(-1)!;
  assert.equal(acumulado.titulo, "Acumulado ejercicio 2026/27 (a 07/2026)");
  assert.deepEqual(acumulado.cuentas[0].total, { valor: 21, incompleto: false });
  // Con mes de arranque no sale nada anterior, y el ejercicio se controla desde ahí.
  const desde = tablaCheque([{ nombre: "a", meses: new Map([["2025-12", mes(5)], ["2026-01", mes(7)]]) }], 12, "2026-01", "2026-01");
  assert.deepEqual(desde.map((f) => f.titulo), ["01/2026", "Acumulado ejercicio 2026 (a 01/2026)"]);
  assert.deepEqual(desde[1].cuentas[0].total, { valor: 8, incompleto: false });
});
