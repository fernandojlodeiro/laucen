import { test } from "node:test";
import assert from "node:assert/strict";
import { inicioPeriodo } from "../lib/seguimiento";

test("el mes de gasto arranca el día de corte, en hora UTC, como Apify", () => {
  const ini = (d: string, dia: number) => inicioPeriodo(new Date(d), dia).toISOString().slice(0, 10);
  assert.equal(ini("2026-12-21T14:00:00Z", 17), "2026-12-17");
  assert.equal(ini("2026-12-17T00:00:00Z", 17), "2026-12-17");
  assert.equal(ini("2026-12-16T23:59:00Z", 17), "2026-11-17");
  assert.equal(ini("2027-01-05T10:00:00Z", 17), "2026-12-17");
  assert.equal(ini("2027-01-17T01:00:00Z", 17), "2027-01-17");
  assert.equal(ini("2026-12-21T14:00:00Z", 1), "2026-12-01");
});
