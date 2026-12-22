-- Reporte del impuesto a los débitos y créditos («impuesto al cheque») que retiene Mercado Pago (Fer, 22/12;
-- lib/mercadopago/cheque.ts). Los movimientos salen de mp_export_archivo; acá sólo va la configuración y cómo fue
-- la última vuelta.

-- Dónde se deja el Excel en el Drive y el estado de la última vuelta.
create table if not exists mp_cheque_config (
  organizacion_id  text primary key references organizaciones(id) on delete cascade,
  carpeta_id       text not null,
  archivo_id       text,
  huella           text,
  subido_ts        timestamptz,
  vuelta_ts        timestamptz,
  resultado        text,
  problemas        jsonb not null default '[]'::jsonb
);
alter table mp_cheque_config enable row level security;

-- Una pestaña por empresa, con el mes en que cierra su ejercicio.
create table if not exists mp_cheque_empresa (
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  emisor_id        bigint not null references emisor(id) on delete cascade,
  pestana          text not null,
  cierre_mes       int not null check (cierre_mes between 1 and 12),
  primary key (organizacion_id, emisor_id)
);
alter table mp_cheque_empresa enable row level security;
-- Desde qué mes se informa cada empresa ("AAAA-MM"): lo anterior no sale en su pestaña ni se pide.
alter table mp_cheque_empresa add column if not exists desde_mes text;

-- Lo que se sabe de cada cuenta de Mercado Pago, por su mail: el CVU (es con lo que el contador informa a ARCA) y, para
-- las que todavía no se conectaron, de qué empresa son. Una cuenta de acá que no está conectada sale como «sin dato» y
-- deja marcados como incompletos los totales de su empresa (sin empresa = de las dos).
create table if not exists mp_cheque_cuenta (
  organizacion_id  text not null references organizaciones(id) on delete cascade,
  email            text not null,
  emisor_id        bigint references emisor(id) on delete cascade,
  cvu              text,
  primary key (organizacion_id, email)
);
alter table mp_cheque_cuenta enable row level security;
