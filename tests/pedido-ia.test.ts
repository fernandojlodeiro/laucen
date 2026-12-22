import { test } from "node:test";
import assert from "node:assert/strict";
import { formaPermitida } from "../lib/mensajes/pedido-ia";

test("Estela carga pedidos sólo con transferencia, o efectivo retirando en el local", () => {
  assert.equal(formaPermitida("transferencia", "retiro"), null);
  assert.equal(formaPermitida("transferencia", "andreani"), null);
  assert.equal(formaPermitida("transferencia", "andreani_sucursal"), null);
  assert.equal(formaPermitida("efectivo", "retiro"), null);
  assert.match(formaPermitida("efectivo", "andreani") ?? "", /transferencia/);
  for (const m of ["payway", "payway_debito", "mercadopago", "cuenta_corriente", "tarjeta"]) assert.match(formaPermitida(m, "retiro") ?? "", /link del producto/);
});
