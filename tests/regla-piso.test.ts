// Piso por margen de la regla de precio (lib/seguimiento/regla-calculo.ts, Fer 1/12): el precio más bajo de la Clásica que,
// pagado lo de Mercado Libre, deja el costo en dólares al dólar del día más el margen.
//
//   npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { pisoPorMargen, netoDe, pisoDe, techoDe, simular, type BasePiso } from "@/lib/seguimiento/regla-calculo";

// Grillas como las de ML hoy: cargo fijo 1.330 hasta 15.000, 2.740 hasta 25.000, 3.320 hasta 33.000; desde 33.000 sin cargo
// fijo y con envío gratis de 6.190.
const base = (costoUsd: number, tc = 1630): BasePiso => ({
  costoUsd, tc, comisionPct: 15,
  cargoFijo: [[0, 1330], [15000, 2740], [25000, 3320], [33000, 0]],
  envio: [[33000, 6190]],
});

test("piso: lo neto del piso alcanza el costo + margen y un peso menos no", () => {
  const b = base(3.02);
  const p = pisoPorMargen(b, 15);
  const meta = 3.02 * 1630 * 1.15;
  assert.ok(netoDe(b, p) >= meta);
  assert.ok(netoDe(b, p - 1) < meta);
  // (p − 15 % − 1.330) ≥ 5.661: p ≈ 8.225.
  assert.equal(p, Math.ceil((meta + 1330) / 0.85));
});

test("piso: sigue al dólar", () => {
  assert.ok(pisoPorMargen(base(3.02, 1700), 15) > pisoPorMargen(base(3.02, 1630), 15));
});

test("piso: en el salto del envío gratis no queda en un precio que, un poco más arriba, ya no alcanza", () => {
  // Un costo que deja el piso justo debajo de 33.000: arriba de 33.000 se paga envío y lo neto baja.
  // Meta 23.000: a $ 30.965 ya alcanza (con cargo fijo), pero a $ 33.000 se paga el envío y deja 21.860: el piso es $ 34.341.
  const costo = 23000 / 1.15 / 1630;
  const b = base(costo);
  const p = pisoPorMargen(b, 15);
  const meta = costo * 1630 * 1.15;
  assert.equal(p, Math.ceil((meta + 6190) / 0.85));
  for (const x of [p, p + 1, 32999, 33000, 34000, 50000].filter((x) => x >= p)) assert.ok(netoDe(b, x) >= meta, `a ${x} no alcanza`);
  assert.ok(netoDe(b, p - 1) < meta || p === 1);
});

test("pisoDe: con margen usa el costo; sin costo no hay piso; sin margen, el fijo", () => {
  assert.equal(pisoDe({ piso: 5000, pisoMargen: 15 }, null), null);
  assert.equal(pisoDe({ piso: 5000, pisoMargen: null }, base(1)), 5000);
  assert.equal(pisoDe({ piso: null, pisoMargen: 15 }, base(1)), pisoPorMargen(base(1), 15));
});

test("techo: nunca por debajo del piso", () => {
  assert.equal(techoDe(8000, 9000), 9000);
  assert.equal(techoDe(10000, 9000), 10000);
  assert.equal(techoDe(null, 9000), null);
});

test("simular con piso por margen: no baja del piso de cada variación", () => {
  const b = base(3.02);
  const piso = pisoPorMargen(b, 15);
  const s = simular([{ sku: "A", ars: 15000, base: b }], [{ id: 1, nombre: "X", precio: 5000, estado: "activa", moneda: "ARS", excluido: false, internacional: false }],
    { contra: "mas_barato", seguimientoId: null, como: "pct", diferencia: 1, piso: null, pisoMargen: 15, subir: false, techo: null });
  assert.equal(s.filas[0].nuevo, piso);
});

// ── Techo sin competencia y avisos (Fer, 1/12) ──
import { decidirVariacion, pisoPorMargen as ppm, type Parametros } from "@/lib/seguimiento/regla-calculo";
const P: Parametros = { contra: "mas_barato", seguimientoId: null, como: "pct", diferencia: 1, piso: null, pisoMargen: 15, subir: true, techo: null, techoMargen: 100 };

test("sin competencia: la Clásica sube al techo (nunca baja) y avisa", () => {
  const b = base(3.02);
  const techo = ppm(b, 100);
  assert.equal(decidirVariacion(9000, null, P, b).nuevo, techo);
  // El techo nunca baja el precio (Fer, 2/12).
  assert.equal(decidirVariacion(50000, null, P, b).nuevo, null);
  assert.deepEqual(decidirVariacion(9000, null, P, b).avisos, ["sin_competencia"]);
  // Sin techo cargado, no cambia nada.
  assert.equal(decidirVariacion(9000, null, { ...P, techoMargen: null }, b).nuevo, null);
});

test("con competencia: sube sin tope (lo pone la competencia), nunca baja del piso", () => {
  const b = base(3.02);
  const piso = ppm(b, 15);
  assert.equal(decidirVariacion(9000, 40000, P, b).nuevo, Math.floor(40000 * 0.99));
  const d = decidirVariacion(12000, piso - 500, P, b);
  assert.equal(d.nuevo, piso);
  assert.ok(d.avisos.includes("piso"));
});

test("referencia rara: menos del 40 % de la Clásica", () => {
  const b = base(0.2);
  assert.ok(decidirVariacion(4780, 170, P, b).avisos.includes("rara"));
  assert.ok(!decidirVariacion(4780, 4500, P, b).avisos.includes("rara"));
});

// ── % de ganancia sobre el costo de un precio (Fer, 2/12) ──
import { margenSobreCosto, textoMargen } from "@/lib/seguimiento/regla-calculo";

test("margen sobre el costo: el piso del 15 % da 15 % (o apenas más, por redondear el precio)", () => {
  const b = base(3.02);
  const m = margenSobreCosto(b, ppm(b, 15));
  assert.ok(m >= 15 && m < 15.1, String(m));
  assert.ok(margenSobreCosto(b, ppm(b, 100)) >= 100);
  assert.equal(textoMargen(null, 1000), "");
  assert.match(textoMargen(b, ppm(b, 15)), /^ \(15,\d % s\/costo · \d+,\d % s\/venta\)$/);
});

test("el piso manda siempre (Fer, 10/12): la Clásica debajo del piso sube al piso, aunque el objetivo quede más abajo", () => {
  const b = base(245);
  const piso = ppm(b, 15);
  const d = decidirVariacion(428999, 438000, P, b);
  assert.ok(piso > 438000);
  assert.equal(d.nuevo, piso);
  assert.ok(d.avisos.includes("piso"));
  // Con la Clásica arriba del piso, baja sola hasta el piso (nunca más abajo).
  assert.equal(decidirVariacion(piso + 50000, 438000, P, b).nuevo, piso);
  // Debajo del piso con el objetivo más arriba: sube al objetivo (también sube) o sólo al piso (no sube).
  assert.equal(decidirVariacion(piso - 1000, piso + 20000, P, b).nuevo, Math.floor((piso + 20000) * 0.99));
  assert.equal(decidirVariacion(piso - 1000, piso + 20000, { ...P, subir: false }, b).nuevo, piso);
  // Sin competencia y sin techo: igual sube al piso.
  assert.equal(decidirVariacion(piso - 1000, null, { ...P, techoMargen: null }, b).nuevo, piso);
});

test("SKU03434 (10/12): $ 42.139 con el piso en $ 51.226 y la competencia a $ 50.920 → sube al piso", () => {
  const b: BasePiso = { costoUsd: 19.0061, tc: 1650, comisionPct: 16.34224, cargoFijo: [[0, 1330], [15000, 2740], [25000, 3320], [33000, 0]],
    envio: [[33000, 6190], [50000, 6790]] };
  const piso = ppm(b, 15);
  assert.equal(piso, 51226);
  assert.equal(decidirVariacion(42139, 50920, P, b).nuevo, 51226);
  assert.equal(decidirVariacion(50410, 50920, P, b).nuevo, 51226);
});

// ── Sólo cuenta lo leído hace poco (Fer, 2/12) ──
import { referenciaEntre, simular as sim2, vigente } from "@/lib/seguimiento/regla-calculo";

test("una seguida sin leer o leída hace más de 3 días no cuenta, y sin otra la regla no toca el precio", () => {
  const hoy = new Date(), viejo = new Date(Date.now() - 5 * 86_400_000);
  const c = (id: number, precio: number, leidoTs: Date | null, estado = "activa") => ({ id, nombre: String(id), precio, estado, moneda: "ARS", excluido: false, internacional: false, confirmada: true, leidoTs });
  assert.ok(vigente(hoy) && !vigente(viejo) && !vigente(null));
  assert.equal(referenciaEntre([c(1, 3200, null, "sin_dato"), c(2, 4500, hoy)], { contra: "mas_barato", seguimientoId: null })?.id, 2);
  assert.equal(referenciaEntre([c(1, 3200, viejo), c(2, 4500, hoy)], { contra: "mas_barato", seguimientoId: null })?.id, 2);
  // Todas viejas: no va al techo, no cambia.
  const s = sim2([{ sku: "A", ars: 9000, base: base(1) }], [c(1, 3200, viejo)], P);
  assert.equal(s.filas[0].nuevo, null);
  assert.match(s.filas[0].motivo, /no se leyeron/);
});
