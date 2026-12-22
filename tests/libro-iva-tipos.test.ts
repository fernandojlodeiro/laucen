import { test } from "node:test";
import assert from "node:assert/strict";
import { comoEnDespacho } from "@/lib/administracion/libro-iva-base";
import { lineaCompraCbte, lineasCompraAlicuotas, type CbteIva } from "@/lib/administracion/libro-iva";

const cbte = (tipo: number): CbteIva => ({
  origen: "compra", id: 1, fecha: "2026-11-27", tipo, puntoVenta: 280, numero: "1726220", docTipo: 80, docNro: "30580111315", nombre: "DHL",
  condicionIva: null, moneda: "DOL", cotizacion: 1601.5, nc: false, alicuotas: [{ pct: 10.5, base: 3095.33, iva: 325.01 }, { pct: 21, base: 15, iva: 3.15 }],
  noGravado: -3095.33, exento: 0, sinDiscriminar: 0, percepcionIva: 0, percepcionNacionales: 0, percepcionIibb: 0.15, percepcionMunicipal: 0,
  impuestosInternos: 0, otros: 0, total: 343.31, enlace: "", tc: null,
});

test("TXT de compras: nota de venta al contado A (DHL) y tique factura A informan su IVA y el no gravado negativo", () => {
  for (const tipo of [5, 81, 201]) {
    assert.equal(lineasCompraAlicuotas(cbte(tipo)).length, 2, `tipo ${tipo}`);
    const l = lineaCompraCbte(cbte(tipo));
    assert.equal(l.length, 325);
    assert.ok(l.includes("-00000000309533"));
    assert.ok(l.includes("000000000032816")); // crédito fiscal
  }
});

test("courier: en el libro va como un despacho, con la base dentro del total y sin negativo", () => {
  assert.deepEqual(comoEnDespacho(-3095.33, 343.31), { noGravado: 0, total: 3438.64 });
  assert.deepEqual(comoEnDespacho(10, 131), { noGravado: 10, total: 131 });
});
