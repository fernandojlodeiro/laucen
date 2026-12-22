-- Superadministrador y dueño de cada organización (pedido de Fer, 3/10).
-- Idempotente: lo corre lib/erp/esquema.ts al primer uso tras cada arranque.
--
--   · membresias.superadmin: tiene todos los permisos siempre, sin importar
--     el rol. Sólo otro superadministrador lo nombra o se lo saca.
--   · organizaciones.dueno_usuario_id: el que creó la organización. Es
--     superadministrador y nadie se lo saca ni lo suspende; así la
--     organización nunca queda sin superadministrador.

alter table membresias add column if not exists superadmin boolean not null default false;
alter table organizaciones add column if not exists dueno_usuario_id text references usuarios(id);

-- «Ver todo» (orden #1235): permiso de la persona, no del rol. Sin él no se ven las marcas «Sin factura»,
-- los comprobantes internos ni sus renglones. El superadministrador lo tiene siempre (lib/ver-todo.ts).
alter table membresias add column if not exists ver_todo boolean not null default false;

-- Las organizaciones que ya existían: el dueño es la primera persona activa
-- con el rol de fábrica (Admin), o si no la primera activa.
update organizaciones o set dueno_usuario_id = (
  select m.usuario_id from membresias m left join roles r on r.id = m.rol_id
   where m.organizacion_id = o.id and m.estado = 'ACTIVO'
   order by (r.protegido is true) desc, m.creada_el limit 1)
 where o.dueno_usuario_id is null;

-- El dueño siempre es superadministrador.
update membresias m set superadmin = true
  from organizaciones o
 where o.id = m.organizacion_id and o.dueno_usuario_id = m.usuario_id and not m.superadmin;

-- Permisos nuevos (3/10): el rol de fábrica (Admin, "acceso total") los
-- recibe una sola vez; los demás roles nacen sin ellos. Si después alguien
-- se los saca, la clave queda en false y esto no la vuelve a prender.
update roles set permisos = permisos || '{"roles_administrar": true, "asistente_config": true, "asistente_historial_ver": true}'::jsonb
 where protegido and not (permisos ? 'roles_administrar');

-- «Pedirle al asistente que haga cosas» (3/10): también va una vez al Admin de fábrica.
update roles set permisos = permisos || '{"asistente_acciones": true}'::jsonb
 where protegido and not (permisos ? 'asistente_acciones');

-- «Preparar sin escanear» (3/10, provisorio mientras no todo tiene etiqueta): una vez al Admin de fábrica.
update roles set permisos = permisos || '{"picking_sin_escanear": true}'::jsonb
 where protegido and not (permisos ? 'picking_sin_escanear');

-- «Configurar dominios de la tienda» (3/10, bitácora #281): no es un botón del
-- menú; una vez al Admin de fábrica (el superadministrador lo tiene siempre).
update roles set permisos = permisos || '{"tienda_dominios": true}'::jsonb
 where protegido and not (permisos ? 'tienda_dominios');

-- «Configurar los mensajes» (3/10, carpeta de mensajes + IA de la tienda): una vez al Admin de fábrica.
update roles set permisos = permisos || '{"mensajes_config": true}'::jsonb
 where protegido and not (permisos ? 'mensajes_config');

-- «Configurar Market Pro» (5/11): cargar la llave y elegir categorías; una vez al Admin de fábrica.
update roles set permisos = permisos || '{"market_pro_config": true}'::jsonb
 where protegido and not (permisos ? 'market_pro_config');

-- «Asignar cuenta corriente y límite» (7/10): no es un botón del menú; una vez al Admin de fábrica.
update roles set permisos = permisos || '{"cc_asignar": true}'::jsonb
 where protegido and not (permisos ? 'cc_asignar');

-- «Ver todo» para lo que se consulta con la sesión de la persona (asistente, API de datos): función y políticas
-- restrictivas, que se suman a las de la organización.
create or replace function public.ve_todo(org text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from membresias m join usuarios u on u.id = m.usuario_id
                  where u.auth_id = auth.uid()::text and m.organizacion_id = org and m.estado <> 'SUSPENDIDO' and (m.superadmin or m.ver_todo))
$$;
drop policy if exists comprobante_ver_todo on comprobante;
create policy comprobante_ver_todo on comprobante as restrictive for all to authenticated using (not interno or ve_todo(organizacion_id));
drop policy if exists comprobante_linea_ver_todo on comprobante_linea;
create policy comprobante_linea_ver_todo on comprobante_linea as restrictive for all to authenticated
  using (ve_todo(organizacion_id) or not exists (select 1 from comprobante cb where cb.id = comprobante_id and cb.interno));
drop policy if exists pedido_ver_todo on pedido;
create policy pedido_ver_todo on pedido as restrictive for all to authenticated using (not sin_factura or ve_todo(organizacion_id));
drop policy if exists cc_movimiento_ver_todo on cc_movimiento;
create policy cc_movimiento_ver_todo on cc_movimiento as restrictive for all to authenticated using (not interno or ve_todo(organizacion_id));
drop policy if exists asiento_ver_todo on asiento;
create policy asiento_ver_todo on asiento as restrictive for all to authenticated using (not interno or ve_todo(organizacion_id));
drop policy if exists asiento_linea_ver_todo on asiento_linea;
create policy asiento_linea_ver_todo on asiento_linea as restrictive for all to authenticated
  using (ve_todo(organizacion_id) or not exists (select 1 from asiento a where a.id = asiento_id and a.interno));
