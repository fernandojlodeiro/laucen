// Compras por courier (lib/compras/courier.ts): el % courier va sólo sobre el FOB, el flete por kilo se suma aparte.
//
//   npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { costoUnitario } from "@/lib/compras/courier";

test("costo courier: FOB × (1 + %) + kilos × flete, el % no toca el flete", () => {
  // FOB US$ 10, 500 g, US$ 13 por kilo, 8 %: 10 × 1,08 + 0,5 × 13 = 10,8 + 6,5.
  assert.equal(Math.round(costoUnitario(10, 500, 13, 8) * 1e6) / 1e6, 17.3);
  // Sin peso, sólo el FOB con su %.
  assert.equal(Math.round(costoUnitario(2, null, 13, 8) * 1e6) / 1e6, 2.16);
});
