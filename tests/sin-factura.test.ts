// Comprobantes internos («Pedido FC / NC», orden #1235): este test FALLA si uno entra a lo fiscal (ARCA, libro de
// IVA, Mercado Libre, la comparación con ARCA) o si lo ve quien no tiene «Ver todo».
//
//   TEST_DATABASE_URL=postgresql://… npm test

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.log("TEST_DATABASE_URL no está cargada: no corren los tests de la base.");
  process.exit(0);
}
process.env.DATABASE_URL = url;

type Mods = {
  db: typeof import("@/db");
  esquema: typeof import("@/lib/erp/esquema");
  arca: typeof import("@/lib/arca/facturar");
  iva: typeof import("@/lib/administracion/libro-iva-base");
  ml: typeof import("@/lib/mercadolibre/facturas");
  cc: typeof import("@/lib/administracion/cc");
  ver: typeof import("@/lib/ver-todo");
};
let m: Mods;

before(async () => {
  m = {
    db: await import("@/db"),
    esquema: await import("@/lib/erp/esquema"),
    arca: await import("@/lib/arca/facturar"),
    iva: await import("@/lib/administracion/libro-iva-base"),
    ml: await import("@/lib/mercadolibre/facturas"),
    cc: await import("@/lib/administracion/cc"),
    ver: await import("@/lib/ver-todo"),
  };
  await m.esquema.asegurarEsquemaErp();
});

after(async () => {
  await m.db.pool.end();
});

const q = async <T = Record<string, unknown>>(sql: string, v: unknown[] = []) => (await m.db.pool.query(sql, v)).rows as T[];
const id = async (sql: string, v: unknown[] = []) => Number((await q<{ id: string }>(sql, v))[0].id);

async function escenario() {
  const org = `test-${randomUUID()}`;
  await q("insert into organizaciones (id, nombre) values ($1, $2)", [org, `Test ${org}`]);
  await q("insert into emisor (organizacion_id, cuit, razon_social, punto_venta) values ($1, '20111111112', 'Prueba SA', 3)", [org]);
  const canal = async (tipo: string) => id("insert into canal (organizacion_id, nombre, tipo) values ($1, $2, $3) returning id", [org, `C ${tipo}`, tipo]);
  const web = await canal("web_minorista"), ml = await canal("mercadolibre");
  const cliente = await id("insert into cliente (organizacion_id, nombre, cuenta_corriente, no_facturar) values ($1, 'Familia', true, true) returning id", [org]);
  const pedido = async (enCanal: number) => {
    const p = await id(`insert into pedido (organizacion_id, canal_id, cliente_id, id_externo, estado, total_ars)
                        values ($1, $2, $3, $4, 'pagado', 1210) returning id`, [org, enCanal, cliente, String(Math.floor(Math.random() * 1e9))]);
    await q(`insert into pedido_linea (organizacion_id, pedido_id, sku, titulo, cantidad, precio_unit_ars, precio_unit_usd)
             values ($1, $2, 'X', 'Producto de prueba', 1, 1210, 1)`, [org, p]);
    return p;
  };
  return { org, web, ml, cliente, pedido };
}

const hoy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

test("«No facturarle» → el pedido nace sin factura, salvo en Mercado Libre", async () => {
  const e = await escenario();
  const [w] = await q<{ sin_factura: boolean }>("select sin_factura from pedido where id = $1", [await e.pedido(e.web)]);
  const [l] = await q<{ sin_factura: boolean }>("select sin_factura from pedido where id = $1", [await e.pedido(e.ml)]);
  assert.equal(w.sin_factura, true);
  assert.equal(l.sin_factura, false);
});

test("el comprobante interno sale sin ARCA y no entra a nada fiscal", async () => {
  const e = await escenario();
  const p = await e.pedido(e.web);
  const c = await m.arca.prepararFactura(e.org, p, null);
  // Sin credenciales de ARCA cargadas: si intentara mandarlo, no quedaría autorizado.
  const r = await m.arca.emitir(e.org, c);
  assert.equal(r.estado, "autorizado");
  assert.match(r.mensaje, new RegExp(`Pedido FC ${p}`));
  const [x] = await q<{ interno: boolean; ambiente: string; cae: string | null; pedido_a_arca: unknown }>("select interno, ambiente, cae, pedido_a_arca from comprobante where id = $1", [c]);
  assert.deepEqual([x.interno, x.ambiente, x.cae, x.pedido_a_arca], [true, "interno", null, null]);
  // La base no deja ponerle nada de ARCA.
  await assert.rejects(q("update comprobante set cae = '75123456789012' where id = $1", [c]), /comprobante_interno_sin_arca/);
  await assert.rejects(q("update comprobante set ambiente = 'produccion' where id = $1", [c]), /comprobante_interno_sin_arca/);
  // Libro de IVA: ni el comprobante ni un aviso por él.
  assert.equal((await m.iva.ventasDelPeriodo(e.org, hoy(), hoy())).length, 0);
  const libro = await m.iva.libroIvaPeriodo(e.org, hoy(), hoy());
  assert.ok(!libro.avisos.some((a) => /comprobante\(s\) de venta/.test(a.texto)), "el libro de IVA avisa por un comprobante interno");

  // La nota de crédito es interna y se numera por pedido.
  const nc = await m.arca.prepararNotaCredito(e.org, c, null);
  assert.equal((await m.arca.emitir(e.org, nc)).estado, "autorizado");
  const [n] = await q<{ interno: boolean; tipo_cbte: number; numero: string }>("select interno, tipo_cbte, numero from comprobante where id = $1", [nc]);
  assert.deepEqual([n.interno, n.tipo_cbte, Number(n.numero)], [true, 13, 1]);
});

test("un comprobante interno nunca se sube a Mercado Libre", async () => {
  const e = await escenario();
  await q(`insert into meli_cuenta (organizacion_id, canal_id, meli_user_id, nickname, access_token, refresh_token, expira_el)
           values ($1, $2, $3, 'prueba', 'x', 'x', now() + interval '1 day')`, [e.org, e.ml, Math.floor(Math.random() * 1e9)]);
  await q("update canal set config = '{\"subir_facturas\": true}' where id = $1", [e.ml]);
  const p = await e.pedido(e.ml);
  // Forzado a mano (la app no deja): aun así no sale.
  const c = await id(`insert into comprobante (organizacion_id, pedido_id, ambiente, interno, tipo_cbte, punto_venta, numero, doc_tipo, doc_nro, importe_total, importe_neto, estado)
                      values ($1, $2, 'interno', true, 11, 0, 1, 99, '0', 1210, 1210, 'autorizado') returning id`, [e.org, p]);
  assert.equal(await m.ml.alAutorizarComprobante(e.org, c), 0);
  await assert.rejects(m.ml.subirFacturaConBoton(e.org, c, null));
  await assert.rejects(m.ml.subirFacturaDelPedidoConBoton(e.org, p, null));
  await assert.rejects(m.ml.prepararLoteFacturasFaltantes(e.org, null));
});

test("cuenta corriente: el renglón dice «Pedido FC» y sin «Ver todo» no está", async () => {
  const e = await escenario();
  const p = await e.pedido(e.web);
  await m.arca.emitir(e.org, await m.arca.prepararFactura(e.org, p, null));
  await m.cc.sincronizarVentasCc(e.org);
  const con = await q<{ descripcion: string; interno: boolean }>(`select descripcion, interno from ${m.ver.sqlCcVisible(true)} m where organizacion_id = $1`, [e.org]);
  assert.equal(con.length, 1);
  assert.equal(con[0].interno, true);
  assert.match(con[0].descripcion, new RegExp(`Pedido FC ${p}`));
  assert.equal((await q(`select 1 from ${m.ver.sqlCcVisible(false)} m where organizacion_id = $1`, [e.org])).length, 0);
  assert.equal((await q(`select 1 from comprobante cb where organizacion_id = $1 and ${m.ver.sqlComprobanteVisible(false)}`, [e.org])).length, 0);
});
