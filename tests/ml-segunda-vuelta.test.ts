// Cuándo deriva la IA de posventa de Mercado Libre después de buscar en internet (lib/mercadolibre/mensajes.ts), sin base ni red.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { estadoSegundaVuelta } from "@/lib/mercadolibre/mensajes";

describe("estado después de buscar en internet", () => {
  it("no era un dato del producto (una factura A): vale lo que decidió la IA", () => {
    assert.equal(estadoSegundaVuelta("no_aplica", "ok"), "ok");
    assert.equal(estadoSegundaVuelta("no_aplica", "derivar"), "derivar");
  });
  it("no se encontró o no coincide: deriva aunque la IA diga ok", () => {
    assert.equal(estadoSegundaVuelta("no_encontrado", "ok"), "derivar");
    assert.equal(estadoSegundaVuelta("contradice", "ok"), "derivar");
  });
  it("encontrado: ok, salvo que la IA derive, pida una persona o siga sin el dato", () => {
    assert.equal(estadoSegundaVuelta("seguro", "ok"), "ok");
    assert.equal(estadoSegundaVuelta("duda", "ok"), "ok");
    assert.equal(estadoSegundaVuelta("seguro", "persona"), "derivar");
    assert.equal(estadoSegundaVuelta("seguro", "falta_dato"), "derivar");
  });
});
