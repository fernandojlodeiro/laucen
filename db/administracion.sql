-- Administración (sesión 5/10): costos, compras e importaciones, cuentas
-- corrientes, tesorería (caja, bancos, Mercado Pago) y contabilidad.
--
-- Cómo se encadena: los documentos (factura de compra, despacho, recibo,
-- orden de pago, gasto, comprobante de venta) mueven stock, cuenta corriente
-- y fondos con sus funciones de lib/administracion/; la contabilidad NO se
-- carga a mano: "contabilizar" recorre los documentos que todavía no tienen
-- asiento y lo genera (uno por documento, idempotente).

-- ── Costos ────────────────────────────────────────────────
-- Último costo y costo promedio ponderado de cada variación (en pesos y en
-- dólares, congelados al registrar cada compra). Los mueve sólo
-- registrarCosto() al entrar mercadería comprada.
alter table variacion add column if not exists costo_ultimo_ars numeric(16, 2);
alter table variacion add column if not exists costo_ultimo_usd numeric(16, 4);
alter table variacion add column if not exists costo_promedio_ars numeric(16, 2);
alter table variacion add column if not exists costo_promedio_usd numeric(16, 4);
alter table variacion add column if not exists costo_actualizado_ts timestamptz;

-- ── Compras ───────────────────────────────────────────────
create table if not exists factura_compra (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  proveedor_id     bigint not null references proveedor(id),
  -- A, B, C, M, E (exterior), X (remito/otro sin IVA discriminado)
  letra            text not null default 'A' check (letra in ('A', 'B', 'C', 'M', 'E', 'X')),
  es_nota_credito  boolean not null default false,
  punto_venta      int,
  numero           bigint,
  fecha            date not null default current_date,
  vencimiento      date,
  moneda           text not null default 'ARS' check (moneda in ('ARS', 'USD')),
  cotizacion       numeric(14, 4) not null default 1,
  neto             numeric(16, 2) not null default 0,
  iva              numeric(16, 2) not null default 0,
  iva_detalle      jsonb not null default '[]',
  percepcion_iva   numeric(16, 2) not null default 0,
  percepcion_iibb  numeric(16, 2) not null default 0,
  otros_impuestos  numeric(16, 2) not null default 0,
  no_gravado       numeric(16, 2) not null default 0,
  total            numeric(16, 2) not null default 0,
  total_ars        numeric(16, 2) not null default 0,
  total_usd        numeric(16, 2) not null default 0,
  -- Si mueve stock, a qué depósito (si la mercadería ya entró por una
  -- recepción, se vincula y no se vuelve a ingresar).
  deposito_id      bigint references deposito(id),
  recepcion_id     bigint references recepcion(id) on delete set null,
  -- Si es un gasto (servicios, fletes…) y no mercadería: la cuenta contable.
  cuenta_gasto_id  bigint,
  estado           text not null default 'borrador' check (estado in ('borrador', 'registrada', 'anulada')),
  notas            text,
  usuario_id       text,
  registrada_ts    timestamptz,
  creado_ts        timestamptz not null default now()
);
create index if not exists factura_compra_org on factura_compra (organizacion_id, fecha desc);
-- Nota de débito (3/10, importación de ARCA): suma como una factura, pero
-- lleva su propia numeración, así que entra en el índice único.
alter table factura_compra add column if not exists es_nota_debito boolean not null default false;
drop index if exists factura_compra_numero;
create unique index if not exists factura_compra_numero_tipo on factura_compra (organizacion_id, proveedor_id, letra, es_nota_credito, es_nota_debito, punto_venta, numero)
  where numero is not null and estado <> 'anulada';
-- De dónde vino (null = a mano; 'arca_mc' = "Mis Comprobantes" de ARCA) y su CAE.
alter table factura_compra add column if not exists origen text;
alter table factura_compra add column if not exists cae text;
-- El código de comprobante de ARCA (Fer, 22/10), cuando no sale de la letra: liquidaciones de servicios
-- públicos (17, 18) y de los bancos (63, 64). Lo usa el Libro IVA; null = el de la letra (factura / NC / ND).
alter table factura_compra add column if not exists tipo_cbte smallint;
-- El PDF de la factura, subido desde Laucen (Fer, 23/10; bucket "importaciones"), para verlo o bajarlo.
alter table factura_compra add column if not exists archivo text;
-- Cuándo la importación de ARCA (Mis Comprobantes) la encontró igual: validada dos veces (el comprobante y ARCA).
alter table factura_compra add column if not exists validada_arca_ts timestamptz;
-- Vinculada a una recepción (3/10): por producto, lo facturado contra lo
-- recibido y la diferencia valorizada al costo de la factura, como quedó al
-- registrarla ([{variacion_id, facturado, recibido, diferencia,
-- costo_unit_ars, importe}]; [] = sin diferencias; null = sin recepción o
-- registrada antes de esto). La asienta "Diferencias en recepciones de stock".
alter table factura_compra add column if not exists diferencia_recepcion jsonb;
alter table factura_compra enable row level security;
select erp_politica_org('factura_compra');

create table if not exists factura_compra_linea (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  factura_id       bigint not null references factura_compra(id) on delete cascade,
  variacion_id     bigint references variacion(id),
  descripcion      text not null,
  cantidad         numeric(12, 3) not null check (cantidad > 0),
  costo_unit       numeric(16, 4) not null,           -- neto (sin IVA), en la moneda de la factura
  iva_pct          numeric(5, 2) not null default 21,
  neto             numeric(16, 2) not null,
  iva              numeric(16, 2) not null,
  orden            int not null default 0
);
create index if not exists factura_compra_linea_f on factura_compra_linea (factura_id, orden);
alter table factura_compra_linea enable row level security;
select erp_politica_org('factura_compra_linea');

-- Despacho de importación: la mercadería importada con todos sus costos
-- (FOB, flete, seguro, derechos, tasas, despachante…). Al registrarlo se
-- prorratean los costos sobre las líneas por su valor FOB y queda el costo
-- unitario "puesto en depósito" de cada variación. El IVA y las
-- percepciones del despacho son crédito fiscal, no costo.
create table if not exists despacho_importacion (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  numero           text,                             -- nº de despacho (ej. 26001IC04012345X)
  proveedor_id     bigint references proveedor(id),   -- el proveedor del exterior
  fecha            date not null default current_date,
  cotizacion       numeric(14, 4) not null,           -- dólar del despacho
  fob_usd          numeric(16, 2) not null default 0,
  flete_usd        numeric(16, 2) not null default 0,
  seguro_usd       numeric(16, 2) not null default 0,
  -- Costos que se suman al costo (en pesos): derechos, tasa estadística,
  -- despachante, depósito fiscal, flete interno, etc. [{concepto, importe_ars}]
  gastos           jsonb not null default '[]',
  -- Impuestos que NO son costo (crédito fiscal), en pesos: IVA, IVA adicional,
  -- ganancias, IIBB. [{concepto, importe_ars}]
  impuestos        jsonb not null default '[]',
  deposito_id      bigint references deposito(id),
  estado           text not null default 'borrador' check (estado in ('borrador', 'registrado', 'anulado')),
  notas            text,
  usuario_id       text,
  registrado_ts    timestamptz,
  creado_ts        timestamptz not null default now()
);
alter table despacho_importacion enable row level security;
select erp_politica_org('despacho_importacion');

create table if not exists despacho_linea (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  despacho_id      bigint not null references despacho_importacion(id) on delete cascade,
  variacion_id     bigint references variacion(id),
  descripcion      text not null,
  ncm              text,
  cantidad         int not null check (cantidad > 0),
  fob_unit_usd     numeric(16, 4) not null,
  -- Lo calcula el registro: costo unitario puesto en depósito.
  costo_unit_ars   numeric(16, 2),
  costo_unit_usd   numeric(16, 4),
  orden            int not null default 0
);
create index if not exists despacho_linea_d on despacho_linea (despacho_id, orden);
alter table despacho_linea enable row level security;
select erp_politica_org('despacho_linea');
-- Leer el PDF del despacho con la IA (Fer, 23/10): el archivo (bucket "importaciones") y lo que leyó.
alter table despacho_importacion add column if not exists archivo text;
alter table despacho_importacion add column if not exists lectura jsonb;
-- La mercadería sale de los invoices del proveedor, asignados al despacho (o a mano, o de lo leído en el despacho).
alter table despacho_linea add column if not exists invoice_linea_id bigint;
alter table compra_invoice add column if not exists despacho_id bigint references despacho_importacion(id) on delete set null;

-- ── Cuentas corrientes ────────────────────────────────────
-- Un renglón por documento que genera deuda o la cancela. `importe` > 0
-- aumenta la deuda del tercero con nosotros (cliente) o la nuestra con él
-- (proveedor); < 0 la baja. Saldo = suma. `pendiente` = lo que falta imputar
-- de ese renglón (para vencimientos y aplicación de pagos).
create table if not exists cc_movimiento (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  tercero_tipo     text not null check (tercero_tipo in ('cliente', 'proveedor')),
  tercero_id       bigint not null,
  fecha            date not null,
  vencimiento      date,
  tipo             text not null check (tipo in ('factura', 'nota_credito', 'nota_debito', 'cobro', 'pago', 'ajuste', 'saldo_inicial')),
  moneda           text not null default 'ARS' check (moneda in ('ARS', 'USD')),
  importe          numeric(16, 2) not null,
  importe_ars      numeric(16, 2) not null,
  importe_usd      numeric(16, 2) not null,
  pendiente        numeric(16, 2) not null,
  descripcion      text not null,
  referencia_tipo  text,
  referencia_id    bigint,
  creado_ts        timestamptz not null default now()
);
create index if not exists cc_tercero on cc_movimiento (organizacion_id, tercero_tipo, tercero_id, fecha);
create unique index if not exists cc_referencia on cc_movimiento (organizacion_id, referencia_tipo, referencia_id, tercero_tipo) where referencia_tipo is not null;
alter table cc_movimiento enable row level security;
select erp_politica_org('cc_movimiento');
-- Renglón de un comprobante interno («Pedido FC / NC»): sólo lo ve quien tiene «Ver todo».
alter table cc_movimiento add column if not exists interno boolean not null default false;

create table if not exists cc_imputacion (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  debito_id        bigint not null references cc_movimiento(id) on delete cascade,
  credito_id       bigint not null references cc_movimiento(id) on delete cascade,
  importe          numeric(16, 2) not null check (importe > 0),
  creado_ts        timestamptz not null default now()
);
alter table cc_imputacion enable row level security;
select erp_politica_org('cc_imputacion');
-- Débito y crédito pueden estar en monedas distintas (una factura en dólares
-- cancelada con una orden de pago en pesos): `importe` es lo que bajó el
-- pendiente del débito (en su moneda), `importe_credito` lo que bajó el del
-- crédito (en la suya) y `cotizacion` el tipo de cambio usado (null si eran de
-- la misma moneda). Las imputaciones viejas sin importe_credito eran de igual
-- importe de los dos lados.
alter table cc_imputacion add column if not exists importe_credito numeric(16, 2);
alter table cc_imputacion add column if not exists cotizacion numeric(14, 4);

-- ── Tesorería ─────────────────────────────────────────────
create table if not exists cuenta_fondos (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  nombre           text not null,
  tipo             text not null check (tipo in ('caja', 'banco', 'mercadopago', 'otro')),
  moneda           text not null default 'ARS' check (moneda in ('ARS', 'USD')),
  banco            text,
  cbu              text,
  alias            text,
  saldo_inicial    numeric(16, 2) not null default 0,
  saldo_inicial_fecha date,
  cuenta_contable_id bigint,
  activa           boolean not null default true,
  creado_ts        timestamptz not null default now(),
  unique (organizacion_id, nombre)
);
alter table cuenta_fondos enable row level security;
select erp_politica_org('cuenta_fondos');

create table if not exists movimiento_fondos (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  cuenta_id        bigint not null references cuenta_fondos(id),
  fecha            date not null,
  -- > 0 entra, < 0 sale (en la moneda de la cuenta).
  importe          numeric(16, 2) not null,
  importe_ars      numeric(16, 2) not null,
  importe_usd      numeric(16, 2) not null,
  concepto         text not null,
  -- recibo, transferencia o manual (un gasto, un ingreso, una liquidación de
  -- Mercado Pago, comisiones del banco: la contrapartida es cuenta_contable_id).
  referencia_tipo  text,
  referencia_id    bigint,
  cuenta_contable_id bigint,
  conciliado_ts    timestamptz,
  extracto_linea_id bigint,
  usuario_id       text,
  creado_ts        timestamptz not null default now()
);
create index if not exists movimiento_fondos_cuenta on movimiento_fondos (cuenta_id, fecha);
alter table movimiento_fondos enable row level security;
select erp_politica_org('movimiento_fondos');

-- Recibo (cobranza a un cliente) y orden de pago (a un proveedor): cabecera
-- y sus medios (de qué cuenta de fondos sale/entra cada parte, y retenciones).
create table if not exists recibo (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  tipo             text not null check (tipo in ('cobro', 'pago')),
  numero           bigint not null,
  tercero_tipo     text not null check (tercero_tipo in ('cliente', 'proveedor')),
  tercero_id       bigint not null,
  fecha            date not null default current_date,
  moneda           text not null default 'ARS' check (moneda in ('ARS', 'USD')),
  total            numeric(16, 2) not null,
  total_ars        numeric(16, 2) not null,
  total_usd        numeric(16, 2) not null,
  -- [{cuenta_id, importe}] y [{concepto, importe}] (retenciones sufridas o practicadas)
  medios           jsonb not null default '[]',
  retenciones      jsonb not null default '[]',
  estado           text not null default 'emitido' check (estado in ('emitido', 'anulado')),
  notas            text,
  usuario_id       text,
  creado_ts        timestamptz not null default now(),
  unique (organizacion_id, tipo, numero)
);
alter table recibo enable row level security;
select erp_politica_org('recibo');

-- Extractos bancarios (o de Mercado Pago) importados para conciliar.
create table if not exists extracto_linea (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  cuenta_id        bigint not null references cuenta_fondos(id) on delete cascade,
  fecha            date not null,
  descripcion      text,
  importe          numeric(16, 2) not null,
  referencia       text,
  movimiento_id    bigint references movimiento_fondos(id) on delete set null,
  importado_ts     timestamptz not null default now()
);
create index if not exists extracto_cuenta on extracto_linea (cuenta_id, fecha);
alter table extracto_linea enable row level security;
select erp_politica_org('extracto_linea');

-- ── Contabilidad ──────────────────────────────────────────
create table if not exists plan_cuenta (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  codigo           text not null,                     -- "1.1.01.01"
  nombre           text not null,
  tipo             text not null check (tipo in ('activo', 'pasivo', 'patrimonio', 'ingreso', 'egreso')),
  imputable        boolean not null default true,
  activa           boolean not null default true,
  -- Para qué la usan los asientos automáticos (ventas, iva_debito, deudores…).
  rol              text,
  unique (organizacion_id, codigo)
);
create unique index if not exists plan_cuenta_rol on plan_cuenta (organizacion_id, rol) where rol is not null;
alter table plan_cuenta enable row level security;
select erp_politica_org('plan_cuenta');

create table if not exists asiento (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  numero           bigint not null,
  fecha            date not null,
  concepto         text not null,
  -- venta, nota_credito_venta, compra, despacho, cobro, pago, gasto, cmv, manual, apertura
  origen           text not null,
  referencia_id    bigint,
  estado           text not null default 'vigente' check (estado in ('vigente', 'anulado')),
  usuario_id       text,
  creado_ts        timestamptz not null default now(),
  unique (organizacion_id, numero)
);
create unique index if not exists asiento_origen on asiento (organizacion_id, origen, referencia_id) where referencia_id is not null and estado = 'vigente';
create index if not exists asiento_fecha on asiento (organizacion_id, fecha);
alter table asiento enable row level security;
select erp_politica_org('asiento');
-- Asiento de una venta sin factura (venta, costo y cobro): sólo lo ve quien tiene «Ver todo».
alter table asiento add column if not exists interno boolean not null default false;

create table if not exists asiento_linea (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  asiento_id       bigint not null references asiento(id) on delete cascade,
  cuenta_id        bigint not null references plan_cuenta(id),
  debe             numeric(16, 2) not null default 0 check (debe >= 0),
  haber            numeric(16, 2) not null default 0 check (haber >= 0),
  detalle          text,
  orden            int not null default 0
);
create index if not exists asiento_linea_cuenta on asiento_linea (cuenta_id);
create index if not exists asiento_linea_asiento on asiento_linea (asiento_id, orden);
alter table asiento_linea enable row level security;
select erp_politica_org('asiento_linea');

-- ── Importar "Mis Comprobantes – Recibidos" de ARCA (3/10) ─────────────
-- La cuenta de gasto que se recuerda por proveedor (la propone la
-- importación y la usa el asiento de sus facturas sin líneas de mercadería).
alter table proveedor add column if not exists cuenta_gasto_id bigint references plan_cuenta(id) on delete set null;

-- Cada archivo subido: los comprobantes leídos (vista previa) y, al
-- confirmar, el resultado. El estado de cada comprobante (nueva / ya cargada
-- / distinta) se calcula al mirar, contra lo que haya en ese momento.
create table if not exists arca_mc_lote (
  id               bigint generated always as identity primary key,
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  archivo          text not null,
  version          text,
  comprobantes     jsonb not null default '[]',
  errores          jsonb not null default '[]',
  estado           text not null default 'vista_previa' check (estado in ('vista_previa', 'importado')),
  resultado        jsonb,
  usuario_id       text,
  creado_ts        timestamptz not null default now(),
  importado_ts     timestamptz
);
create index if not exists arca_mc_lote_org on arca_mc_lote (organizacion_id, creado_ts desc);
alter table arca_mc_lote enable row level security;
select erp_politica_org('arca_mc_lote');

-- ── Cuentas propias de cada canal y de cada Mercado Pago (pedido de Fer, 3/10) ──
-- Cada canal tiene su cuenta de ingresos "Ventas — <canal>" (el neto de sus
-- facturas va ahí en vez de a la Ventas general) y cada cuenta de Mercado
-- Libre colgada de un canal, su cuenta de fondos "Mercado Pago — <apodo>" con
-- su cuenta contable propia (lo cobrado de sus pedidos va ahí en vez de a
-- "Cobros de canales a liquidar"). Las crea asegurarCuentasDeCanales()
-- (lib/administracion/contabilidad.ts) al crear el canal, al conectar la
-- cuenta de ML y, para las que ya estaban, en la primera vuelta de los asientos.
alter table canal add column if not exists cuenta_ventas_id bigint references plan_cuenta(id) on delete set null;
-- De qué cuenta de ML es la cuenta de fondos (el usuario de ML, que no cambia
-- aunque la cuenta se pase a otro canal) y de qué canal cobra.
alter table cuenta_fondos add column if not exists meli_user_id bigint;
alter table cuenta_fondos add column if not exists canal_id bigint references canal(id) on delete set null;
create unique index if not exists cuenta_fondos_meli on cuenta_fondos (organizacion_id, meli_user_id) where meli_user_id is not null;

-- Ya no hay una "Mercado Pago" genérica en el plan: la que sembraba el plan
-- por defecto (rol 'mercadopago') se borra si nunca se usó. Si se usó, queda
-- (con su historia) y sigue siendo el respaldo de una cuenta de fondos de
-- Mercado Pago sin cuenta contable propia.
delete from plan_cuenta p where p.rol = 'mercadopago'
   and not exists (select 1 from asiento_linea l where l.cuenta_id = p.id)
   and not exists (select 1 from cuenta_fondos f where f.cuenta_contable_id = p.id)
   and not exists (select 1 from movimiento_fondos m where m.cuenta_contable_id = p.id)
   and not exists (select 1 from factura_compra fc where fc.cuenta_gasto_id = p.id)
   and not exists (select 1 from proveedor pr where pr.cuenta_gasto_id = p.id);

-- ── Cobros de pedidos en Caja y bancos (pedido de Fer, 3/10, «opción a») ──
-- Cada cobro de pedido que se asienta en una cuenta de Mercado Pago deja
-- también su movimiento en esa cuenta de fondos (referencia_tipo 'pedido',
-- referencia_id = el pedido), así el saldo de Caja y bancos da igual que el
-- mayor. Es la pata de fondos del mismo asiento "Cobro de pedido" (como los
-- movimientos de un recibo): no genera otro asiento. Uno por pedido.
create unique index if not exists movimiento_fondos_pedido on movimiento_fondos (organizacion_id, referencia_id) where referencia_tipo = 'pedido';
-- La cuenta de Mercado Pago de la tienda web: la cuenta de fondos que cobra
-- lo que entra por el medio de pago Mercado Pago del checkout (la crea sola
-- asegurarCuentasDeCanales cuando el medio tiene su access token cargado).
alter table cuenta_fondos add column if not exists medio_pago_id bigint references medio_pago(id) on delete set null;
create unique index if not exists cuenta_fondos_medio_pago on cuenta_fondos (organizacion_id, medio_pago_id) where medio_pago_id is not null;

-- ── Varias razones sociales en una organización (4/10) ────────────────
-- Stock, catálogo, clientes, proveedores y plan de cuentas se comparten. Cada
-- documento y cada cuenta lleva la razón social (emisor) a la que pertenece:
-- compras y despachos (a nombre de quién), cuentas corrientes, cuentas de
-- fondos (el banco o la Mercado Pago es de un CUIT), recibos, asientos
-- (de ahí salen los libros por razón social) y lotes de Mis Comprobantes.
-- Una fila que nace sin razón social toma la principal (disparador).
select emisor_columna('factura_compra');
select emisor_columna('despacho_importacion');
select emisor_columna('cc_movimiento');
select emisor_columna('cuenta_fondos');
select emisor_columna('recibo');
select emisor_columna('asiento');
select emisor_columna('arca_mc_lote');

-- ── CUIT y CBU: sólo números (Fer, 6/10) ──────────────────
-- El operador los carga como quiera (con guiones, puntos o espacios); la base
-- guarda sólo los números y las pantallas los muestran formateados
-- (lib/numeros-doc.ts). Así el buscador los encuentra escritos de cualquier forma.
create or replace function erp_solo_digitos() returns trigger language plpgsql as $$
declare c text; v text;
begin
  foreach c in array TG_ARGV loop
    v := to_jsonb(new) ->> c;
    if v is not null and v ~ '[^0-9]' then
      new := jsonb_populate_record(new, jsonb_build_object(c, nullif(regexp_replace(v, '[^0-9]', '', 'g'), '')));
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists cliente_solo_digitos on cliente;
create trigger cliente_solo_digitos before insert or update of cuit on cliente for each row execute function erp_solo_digitos('cuit');
drop trigger if exists proveedor_solo_digitos on proveedor;
create trigger proveedor_solo_digitos before insert or update of cuit on proveedor for each row execute function erp_solo_digitos('cuit');
drop trigger if exists emisor_solo_digitos on emisor;
create trigger emisor_solo_digitos before insert or update of cuit on emisor for each row execute function erp_solo_digitos('cuit');
drop trigger if exists cuenta_fondos_solo_digitos on cuenta_fondos;
create trigger cuenta_fondos_solo_digitos before insert or update of cbu on cuenta_fondos for each row execute function erp_solo_digitos('cbu');
-- Lo cargado antes, también (no hace nada si ya está limpio).
update cliente set cuit = cuit where cuit ~ '[^0-9]';
update proveedor set cuit = cuit where cuit ~ '[^0-9]';
update emisor set cuit = cuit where cuit ~ '[^0-9]';
update cuenta_fondos set cbu = cbu where cbu ~ '[^0-9]';

-- ── Teléfonos de clientes y proveedores: el número sólo con números y, aparte, el
-- interno o la aclaración (Fer, 6/10). Lo que se cargue como "(011) 4613-0698 INT 32"
-- queda número "01146130698" y aclaración "INT 32": lo que empieza en la primera
-- letra o "/" pasa a la aclaración (si la aclaración ya tiene algo, no se pisa).
alter table cliente add column if not exists telefono_aclaracion text;
alter table cliente add column if not exists telefono_movil_aclaracion text;

-- Buscar clientes rápido (Fer, 7/10: son más de 100.000; va acá porque usa las aclaraciones de los teléfonos): todos los datos que mira el buscador
-- (camposCliente) en un solo texto en minúsculas, con documento, CUIT y teléfonos también sólo
-- en números, y un índice de trigramas. prefiltroCliente() (app/ventas/clientes/lista.tsx) lo usa.
create extension if not exists pg_trgm with schema extensions;
-- El WhatsApp entra al texto de búsqueda (Fer, 22/10: el celular pasó a ser el WhatsApp): si la columna es la vieja, se rearma.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cliente' and column_name = 'busqueda'
                and generation_expression not like '%whatsapp%') then
    alter table cliente drop column busqueda;
  end if;
end $$;
alter table cliente add column if not exists busqueda text generated always as (lower(
  id::text || ' ' || coalesce(nombre, '') || ' ' || coalesce(razon_social, '') || ' ' || coalesce(nombre_pila, '') || ' ' || coalesce(apellido, '') || ' ' ||
  coalesce(email, '') || ' ' || coalesce(apodo_ml, '') || ' ' || coalesce(documento_tipo, '') || ' ' || coalesce(documento_numero, '') || ' ' || coalesce(cuit, '') || ' ' ||
  coalesce(telefono, '') || ' ' || coalesce(telefono_aclaracion, '') || ' ' || coalesce(whatsapp, '') || ' ' ||
  coalesce(notas, '') || ' ' ||
  regexp_replace(coalesce(documento_numero, ''), '[^0-9]', '', 'g') || ' ' || regexp_replace(coalesce(cuit, ''), '[^0-9]', '', 'g') || ' ' ||
  regexp_replace(coalesce(telefono, ''), '[^0-9]', '', 'g') || ' ' || regexp_replace(coalesce(whatsapp, ''), '^549', '', 'g'))) stored;
create index if not exists cliente_busqueda_trgm on cliente using gin (busqueda extensions.gin_trgm_ops);
-- Lo mismo con las direcciones (la pantalla Clientes busca también en ellas).
alter table cliente_direccion add column if not exists busqueda text generated always as (lower(
  coalesce(etiqueta, '') || ' ' || coalesce(calle, '') || ' ' || coalesce(numero, '') || ' ' || coalesce(piso_depto, '') || ' ' || coalesce(localidad, '') || ' ' ||
  coalesce(provincia, '') || ' ' || coalesce(codigo_postal, '') || ' ' || coalesce(pais, '') || ' ' || coalesce(receptor, '') || ' ' ||
  coalesce(receptor_telefono, '') || ' ' || coalesce(referencia, '') || ' ' || regexp_replace(coalesce(receptor_telefono, ''), '[^0-9]', '', 'g'))) stored;
create index if not exists cliente_direccion_busqueda_trgm on cliente_direccion using gin (busqueda extensions.gin_trgm_ops);
alter table proveedor add column if not exists telefono_aclaracion text;
alter table proveedor add column if not exists telefono_movil_aclaracion text;
create or replace function erp_telefono() returns trigger language plpgsql as $$
declare i int := 1; c text; ca text; v text; m text[]; acl text;
begin
  while i < coalesce(array_length(TG_ARGV, 1), 0) loop
    c := TG_ARGV[i - 1]; ca := TG_ARGV[i]; i := i + 2;
    v := to_jsonb(new) ->> c;
    if v is not null and v ~ '[^0-9]' then
      m := regexp_match(v, '^([^A-Za-z/]*)(.*)$', 's');
      acl := nullif(btrim(regexp_replace(m[2], '^[\s/,;:>-]+', '')), '');
      new := jsonb_populate_record(new, jsonb_build_object(
        c, nullif(regexp_replace(m[1], '[^0-9]', '', 'g'), ''),
        ca, coalesce(nullif(btrim(to_jsonb(new) ->> ca), ''), acl)));
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists cliente_telefono on cliente;
create trigger cliente_telefono before insert or update of telefono, telefono_movil on cliente for each row
  execute function erp_telefono('telefono', 'telefono_aclaracion', 'telefono_movil', 'telefono_movil_aclaracion');
drop trigger if exists proveedor_telefono on proveedor;
create trigger proveedor_telefono before insert or update of telefono, telefono_movil on proveedor for each row
  execute function erp_telefono('telefono', 'telefono_aclaracion', 'telefono_movil', 'telefono_movil_aclaracion');
update cliente set telefono = telefono where telefono ~ '[^0-9]';
update cliente set telefono_movil = telefono_movil where telefono_movil ~ '[^0-9]';
update proveedor set telefono = telefono where telefono ~ '[^0-9]';
update proveedor set telefono_movil = telefono_movil where telefono_movil ~ '[^0-9]';

-- ── Ficha del cliente (Fer, 22/10): el celular es el WhatsApp, y el CUIT va una sola vez. ──
-- Un número cualquiera al formato de WhatsApp (5493511234567): sin 0 ni 15, con 549 adelante.
-- null si no parece un celular argentino ni un número internacional (con +).
create or replace function whatsapp_normal(v text) returns text language sql immutable as $$
  select case
    when d ~ '^549[0-9]{10}$' then d
    when d ~ '^54[0-9]{10}$' then '549' || substr(d, 3)
    when l ~ '^[0-9]{10}$' then '549' || l
    when v ~ '^\s*\+' and d ~ '^[1-9][0-9]{10,14}$' then d
  end
  from (select regexp_replace(coalesce(v, ''), '[^0-9]', '', 'g') d) a,
       lateral (select regexp_replace(regexp_replace(a.d, '^0', ''), '^([0-9]{2,4})15([0-9]{6,8})$', '\1\2') l) b
$$;
-- El celular pasa al WhatsApp (si no tenía uno; si tenía otro, al teléfono o a las notas) y su
-- aclaración, a la del teléfono. Después no se escribe más: la columna queda vacía.
update cliente set
  whatsapp = coalesce(whatsapp, whatsapp_normal(telefono_movil)),
  telefono = case when telefono is null and telefono_movil is not null and whatsapp_normal(telefono_movil) is distinct from coalesce(whatsapp, whatsapp_normal(telefono_movil))
                  then telefono_movil else telefono end,
  notas = case when telefono is not null and telefono_movil is not null and telefono_movil <> telefono and whatsapp_normal(telefono_movil) is distinct from coalesce(whatsapp, whatsapp_normal(telefono_movil))
               then concat_ws(E'\n', notas, 'Celular: ' || telefono_movil) else notas end,
  telefono_aclaracion = case when telefono_aclaracion is null then telefono_movil_aclaracion
                             when telefono_movil_aclaracion is null then telefono_aclaracion
                             else telefono_aclaracion || ' · ' || telefono_movil_aclaracion end,
  telefono_movil = null, telefono_movil_aclaracion = null
 where telefono_movil is not null or telefono_movil_aclaracion is not null;
-- Un documento de 11 números es un CUIT/CUIL: va al CUIT (si no tenía otro) y deja de figurar como documento.
update cliente set cuit = coalesce(cuit, regexp_replace(documento_numero, '[^0-9]', '', 'g')), documento_tipo = null, documento_numero = null
 where length(regexp_replace(coalesce(documento_numero, ''), '[^0-9]', '', 'g')) = 11
   and (cuit is null or cuit = regexp_replace(documento_numero, '[^0-9]', '', 'g'));

-- Provincias escritas siempre igual (Fer, 22/10): las 24 de lib/provincias.ts. Lo que llega de otra forma
-- ("CORDOBA", "CABA", "Ciudad Autónoma de Buenos Aires") se pasa al nombre de la lista; lo que no es
-- ninguna (otro país) queda como vino.
create or replace function provincia_normal(v text) returns text language sql immutable as $$
  with t as (select btrim(regexp_replace(translate(lower(coalesce(v, '')), 'áéíóúü', 'aeiouu'), '\s+', ' ', 'g')) k)
  select coalesce(
    (select p from unnest(array['Buenos Aires', 'Capital Federal', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos',
       'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis',
       'Santa Cruz', 'Santa Fe', 'Santiago del Estero', 'Tierra del Fuego', 'Tucumán']) p, t
      where translate(lower(p), 'áéíóúü', 'aeiouu') = t.k),
    (select case when t.k in ('caba', 'c.a.b.a.', 'capital', 'ciudad de buenos aires', 'ciudad autonoma de buenos aires', 'ciudad autonoma buenos aires') then 'Capital Federal'
                 when t.k in ('provincia de buenos aires', 'bs as', 'bs. as.', 'pba') then 'Buenos Aires'
                 when t.k like 'tierra del fuego%' then 'Tierra del Fuego' end from t),
    nullif(btrim(v), ''))
$$;
create or replace function cliente_direccion_provincia() returns trigger language plpgsql as $$
begin
  new.provincia := provincia_normal(new.provincia);
  return new;
end $$;
drop trigger if exists cliente_direccion_provincia on cliente_direccion;
create trigger cliente_direccion_provincia before insert or update of provincia on cliente_direccion for each row execute function cliente_direccion_provincia();
update cliente_direccion set provincia = provincia where provincia is distinct from provincia_normal(provincia);

-- Cuenta corriente con límite de crédito (Fer, 7/10). Un pedido a cuenta
-- corriente (estado_pago 'a_convenir') entra a preparar sólo si el cliente
-- tiene la cuenta corriente habilitada, un límite cargado (en pesos) y el
-- saldo de su cuenta más sus pedidos a cuenta todavía sin facturar no pasa el
-- límite. Los pedidos más viejos tienen prioridad (se suman los de número
-- menor o igual, más los que ya pasaron a preparación). Devuelve el motivo
-- del freno, o null si puede prepararse (o si no es un pedido a cuenta).
alter table cliente add column if not exists limite_cc numeric(14,2) check (limite_cc is null or limite_cc >= 0);
comment on column cliente.limite_cc is 'Límite de crédito en pesos de la cuenta corriente; null = sin cargar (no se preparan pedidos a cuenta)';
create or replace function public.cc_motivo_freno(p_pedido bigint) returns text language plpgsql stable as $$
declare p record; cl record; saldo numeric; pedidos numeric;
begin
  select q.id, q.organizacion_id, q.cliente_id, q.estado, q.estado_pago into p from pedido q where q.id = p_pedido;
  if not found or p.estado_pago <> 'a_convenir' or p.estado not in ('nuevo', 'pagado') then return null; end if;
  if p.cliente_id is null then return 'la cuenta corriente necesita un cliente'; end if;
  select c.cuenta_corriente, c.limite_cc into cl from cliente c where c.id = p.cliente_id;
  if not coalesce(cl.cuenta_corriente, false) then return 'el cliente no tiene la cuenta corriente habilitada'; end if;
  if cl.limite_cc is null then return 'el cliente no tiene límite de crédito cargado'; end if;
  saldo := coalesce((select sum(m.importe_ars) from cc_movimiento m
                      where m.organizacion_id = p.organizacion_id and m.tercero_tipo = 'cliente' and m.tercero_id = p.cliente_id), 0);
  -- Los pedidos a cuenta que todavía no están en la cuenta (sin factura pasada a la cuenta corriente).
  pedidos := coalesce((select sum(q.total_ars) from pedido q
                        where q.organizacion_id = p.organizacion_id and q.cliente_id = p.cliente_id and q.estado_pago = 'a_convenir'
                          and q.estado not in ('cancelado', 'devuelto', 'presupuesto')
                          and (q.id <= p.id or q.estado not in ('nuevo', 'pagado'))
                          and not exists (select 1 from comprobante cb join cc_movimiento m on m.referencia_tipo = 'comprobante' and m.referencia_id = cb.id
                                           where cb.pedido_id = q.id and cb.estado = 'autorizado')), 0);
  if saldo + pedidos > cl.limite_cc then
    return format('el saldo de la cuenta ($ %s) más los pedidos a cuenta sin facturar ($ %s) pasan el límite de $ %s',
      replace(to_char(round(saldo), 'FM999,999,999,990'), ',', '.'), replace(to_char(round(pedidos), 'FM999,999,999,990'), ',', '.'),
      replace(to_char(round(cl.limite_cc), 'FM999,999,999,990'), ',', '.'));
  end if;
  return null;
end $$;

-- ── Costo de los kits (Fer, 4/12) ─────────────────────────
-- Un kit no se compra: su costo (último y promedio, en dólares y en pesos) es
-- la suma del de sus componentes por su cantidad, menos la pieza que sobra al
-- armarlo (vuelve al stock). Lo mantiene la base sola: cambia el costo de un
-- componente o la lista de componentes → se recalcula. Si a un componente le
-- falta el costo, el kit queda sin costo (la regla de precio lo avisa).
create or replace function kit_recalcular_costo(p_kits bigint[]) returns void
language sql as $$
  update variacion vk set costo_ultimo_usd = s.ult_usd, costo_ultimo_ars = s.ult_ars,
                          costo_promedio_usd = s.prom_usd, costo_promedio_ars = s.prom_ars
    from (select k.variacion_kit_id kit,
                 case when bool_and(c.costo_ultimo_usd is not null) then sum(k.f * c.costo_ultimo_usd) end ult_usd,
                 case when bool_and(c.costo_ultimo_ars is not null) then sum(k.f * c.costo_ultimo_ars) end ult_ars,
                 case when bool_and(coalesce(c.costo_promedio_usd, c.costo_ultimo_usd) is not null)
                      then sum(k.f * coalesce(c.costo_promedio_usd, c.costo_ultimo_usd)) end prom_usd,
                 case when bool_and(coalesce(c.costo_promedio_ars, c.costo_ultimo_ars) is not null)
                      then sum(k.f * coalesce(c.costo_promedio_ars, c.costo_ultimo_ars)) end prom_ars
            from (select variacion_kit_id, variacion_componente_id, case when sobrante then -cantidad else cantidad end f
                    from kit_componente where variacion_kit_id = any(p_kits)) k
            join variacion c on c.id = k.variacion_componente_id
           group by k.variacion_kit_id
          union all
          -- Un kit que se quedó sin componentes, sin costo.
          select x, null, null, null, null from unnest(p_kits) x
           where not exists (select 1 from kit_componente where variacion_kit_id = x)
             and exists (select 1 from variacion v join producto p on p.id = v.producto_id where v.id = x and p.tipo = 'kit')) s
   where vk.id = s.kit
     and (vk.costo_ultimo_usd, vk.costo_ultimo_ars, vk.costo_promedio_usd, vk.costo_promedio_ars)
         is distinct from (s.ult_usd, s.ult_ars, s.prom_usd, s.prom_ars);
$$;

create or replace function kit_costo_por_componente() returns trigger
language plpgsql as $$
begin
  if pg_trigger_depth() > 6 then return null; end if;
  perform kit_recalcular_costo(array(select distinct variacion_kit_id from kit_componente where variacion_componente_id = new.id));
  return null;
end $$;
drop trigger if exists kit_costo_por_componente on variacion;
create trigger kit_costo_por_componente after update of costo_ultimo_usd, costo_ultimo_ars, costo_promedio_usd, costo_promedio_ars on variacion
  for each row when ((old.costo_ultimo_usd, old.costo_ultimo_ars, old.costo_promedio_usd, old.costo_promedio_ars)
                     is distinct from (new.costo_ultimo_usd, new.costo_ultimo_ars, new.costo_promedio_usd, new.costo_promedio_ars))
  execute function kit_costo_por_componente();

create or replace function kit_costo_por_lista() returns trigger
language plpgsql as $$
begin
  perform kit_recalcular_costo(array_remove(array[case when tg_op <> 'INSERT' then old.variacion_kit_id end,
                                                  case when tg_op <> 'DELETE' then new.variacion_kit_id end], null));
  return null;
end $$;
drop trigger if exists kit_costo_por_lista on kit_componente;
create trigger kit_costo_por_lista after insert or update or delete on kit_componente
  for each row execute function kit_costo_por_lista();

-- Los kits de antes (y los que se hayan desfasado): sólo toca los que cambian.
select kit_recalcular_costo(array(select distinct variacion_kit_id from kit_componente));
