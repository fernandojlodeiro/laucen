// La lectura de lo que contesta Andreani y el cuerpo del alta (lib/andreani/api.ts), sin red;
// y las cuentas de lib/andreani/envios.ts que no tocan la base.

import { test } from "node:test";
import assert from "node:assert/strict";
import { leerCuenta, leerTarifas, leerSucursales, leerEnvios, cuerpoAlta, soloCp, claveModo, estadoLaucen, motivoHttp } from "@/lib/andreani/api";
import { tarifaDe, dniDe, contratoDe } from "@/lib/andreani/envios";

test("leerCuenta separa la llave de sesión y lee los contratos", () => {
  const r = leerCuenta({ message: "ok", response: { accessToken: "T0K", cliente: "CL1", contratos: [
    { id: 7, numeroDeContrato: "400025139", modoDeEntregaNombre: "estándar", tipoDeEnvioNombre: "paquetes" },
    { id: 8, numeroDeContrato: "400025140", modoDeEntregaNombre: "sucursal", tipoDeEnvioNombre: "paquetes" },
  ] } });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.datos.token, "T0K");
  assert.equal(r.datos.contratos.length, 2);
  assert.deepEqual(r.datos.contratos[0], { id: "7", numero: "400025139", modo: "estándar", tipo: "paquetes" });
  assert.equal("accessToken" in r.datos.resto, false);
  assert.equal(r.datos.resto.cliente, "CL1");
  assert.equal(leerCuenta({ response: {} }).ok, false);
});

test("tarifas y la del modo elegido", () => {
  const t = leerTarifas({ response: { rates: [{ code: "estándar", name: "A domicilio", total: 8450.5 }, { code: "sucursal", total: "6100" }, { code: "bigger", total: 30000 }] } });
  assert.equal(t.length, 3);
  assert.equal(tarifaDe(t, "domicilio", false)?.total, 8450.5);
  assert.equal(tarifaDe(t, "sucursal", false)?.total, 6100);
  assert.equal(tarifaDe(t, "domicilio", true)?.total, 30000);
  assert.equal(tarifaDe(t, "sucursal", true), null);
});

test("contrato por modo, sin acentos", () => {
  const l = [{ id: "1", numero: "a", modo: "Estándar", tipo: "" }, { id: "2", numero: "b", modo: "llega hoy", tipo: "" }];
  assert.equal(contratoDe(l, "estandar")?.id, "1");
  assert.equal(contratoDe(l, "Llega Hoy")?.id, "2");
  assert.equal(contratoDe(l, "sucursal"), null);
  assert.equal(claveModo("Estándar "), "estandar");
});

test("sucursales y envíos", () => {
  const s = leerSucursales({ response: { data: [{ Codigo: "CBA01", Descripcion: "Córdoba Centro", Direccion: { Calle: "Colón", Numero: "100", Localidad: "Córdoba", Provincia: "Córdoba", CodigoPostal: "5000" } }, { Descripcion: "sin código" }] } });
  assert.deepEqual(s.map((x) => [x.id, x.direccion, x.cp]), [["CBA01", "Colón 100", "5000"]]);
  const e = leerEnvios({ message: "", response: [{ salesOrderNumber: "42", pedidoId: "P9", trackingNumber: "360000123", trackingStatus: "En camino", priceShipment: 5000 }] });
  assert.equal(e[0].remito, "42");
  assert.equal(e[0].tracking, "360000123");
  assert.equal(e[0].precio, 5000);
});

test("estado de Laucen según Andreani", () => {
  assert.equal(estadoLaucen(null, null), "ready_to_ship");
  assert.equal(estadoLaucen("Listo para enviar", "1"), "ready_to_ship");
  assert.equal(estadoLaucen("En camino", "1"), "shipped");
  assert.equal(estadoLaucen("Listo para retirar", "1"), "shipped");
  assert.equal(estadoLaucen("Entregado", "1"), "delivered");
});

test("cuerpo del alta y código postal", () => {
  assert.equal(soloCp("X5013ABC"), "5013");
  assert.equal(soloCp("5013"), "5013");
  const c = cuerpoAlta({
    contratoId: "8", precio: 0, cpOrigen: "X5013ABC", sucursalOrigen: null,
    destino: { calle: "Colón", numero: "100", piso: "2 B", cp: "5000", localidad: "Córdoba", sucursal: "CBA01" },
    destinatario: { nombre: "Ana", apellido: "Pérez", telefono: "3511234567", dni: "30111222", email: "a@b.com" },
    bultos: [{ cantidad: 1, valor: 10000, anchoCm: 15, altoCm: 10, largoCm: 20, pesoG: 500 }], grande: false, emailComercio: "x@y.com", remito: "42",
  }) as Record<string, any>;
  assert.deepEqual(c.contract, { id_contract: "8" });
  assert.deepEqual(c.origin, { postal_code: "5013" });
  assert.equal(c.destination.code_branch, "CBA01");
  assert.equal(c.products[0].kgrams, 0.5);
  assert.equal(c.remito, "42");
});

test("DNI desde el documento o el CUIT de una persona", () => {
  assert.equal(dniDe("30.111.222", null), "30111222");
  assert.equal(dniDe(null, "20301112229"), "30111222");
  assert.equal(dniDe(null, "30714306339"), "30714306339");
});

test("errores en criollo", () => {
  assert.match(motivoHttp(401, ""), /credencial/);
  assert.match(motivoHttp(400, JSON.stringify({ message: "CP inválido" })), /CP inválido/);
});
