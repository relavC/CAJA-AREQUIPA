-- =====================================================================
--  MIGRACIÓN 04 — Analista en blanco al cargar el Excel
--
--  El Excel no trae el analista: lo completa el supervisor (SDV).
--  1. La carga diaria ya no llena "Analista" (antes copiaba USUACT).
--  2. Limpieza única: se deja en blanco el analista que se copió de USUACT
--     en cargas anteriores, SOLO si el supervisor nunca lo editó.
--     Lo que escribieron los supervisores se conserva.
--
--  Cómo usarlo: Supabase → SQL Editor → pega todo → Run.
--  Requiere la migración 03. Se puede ejecutar más de una vez.
--  (Ya está incluido también en supabase/schema.sql.)
-- =====================================================================

create or replace function public.cargar_prospecciones(p_filas jsonb, p_archivo text default null, p_simular boolean default false)
returns jsonb language plpgsql security definer set search_path = public set client_min_messages = warning as $$
declare
  v_carga uuid;
  r jsonb;
begin
  if not public.es_rol('admin') then
    raise exception 'Solo el administrador puede cargar prospecciones.';
  end if;

  drop table if exists entrada;
  create temporary table entrada on commit drop as
  select distinct on (clave) *
  from (
    select public.normalizar_doc(x.dni) || '|' || x.fecreg || '|' || x.horreg as clave,
           upper(regexp_replace(trim(x.usr), '\s', '', 'g')) as usr,
           ((x.fecreg || ' ' || x.horreg)::timestamp at time zone 'America/Lima') as registrado_en,
           public.normalizar_doc(x.dni) as doc_cliente,
           case when public.normalizar_doc(x.dni) ~ '^\d{8}$' then 'DNI' when public.normalizar_doc(x.dni) ~ '^\d{11}$' then 'RUC' else 'CE' end as tipo_doc_cliente,
           nullif(trim(x.nomcli), '') as nombre_cliente, nullif(trim(x.telcli), '') as telefono,
           nullif(trim(x.tipcli), '') as tipo_cliente, nullif(upper(trim(x.usuact)), '') as usuario_actual,
           nullif(regexp_replace(trim(x.ultres), '\s+', ' ', 'g'), '') as ultima_respuesta,
           nullif(x.feulre, '')::date as fecha_ultima_respuesta, nullif(trim(x.observ), '') as observacion,
           x.moneva as monto_evaluado, nullif(trim(x.acteco), '') as actividad,
           nullif(trim(x.ticlde), '') as tipo_cliente_desembolso, nullif(x.fecdes, '')::date as fecha_desembolso,
           x.mondes as monto_desembolsado, nullif(trim(x.produc), '') as producto,
           nullif(trim(x.regasi), '') as region, nullif(trim(x.ageasi), '') as agencia,
           nullif(trim(x.usumod), '') as usuario_mod,
           case when nullif(x.fecmod, '') is null then null
                else ((x.fecmod || ' ' || coalesce(nullif(x.hormod, ''), '00:00:00'))::timestamp at time zone 'America/Lima') end as modificado_sistema
    from jsonb_to_recordset(p_filas) as x(
      usr text, fecreg text, horreg text, dni text, nomcli text, telcli text, tipcli text, usuact text,
      ultres text, feulre text, observ text, moneva numeric, acteco text, ticlde text, fecdes text,
      mondes numeric, produc text, regasi text, ageasi text, usumod text, fecmod text, hormod text)
    where nullif(trim(x.dni), '') is not null and nullif(trim(x.usr), '') is not null
      and nullif(x.fecreg, '') is not null and nullif(x.horreg, '') is not null
  ) t
  order by clave;

  select jsonb_build_object(
    'filas',        (select count(*) from entrada),
    'nuevos',       (select count(*) from entrada e where not exists (select 1 from public.prospecciones p where p.clave = e.clave)),
    'actualizados', (select count(*) from entrada e where exists (select 1 from public.prospecciones p where p.clave = e.clave)),
    'cambios',      (select count(*) from entrada e join public.prospecciones p on p.clave = e.clave
                     where p.ultima_respuesta is distinct from e.ultima_respuesta),
    'sin_dueno',    (select count(*) from entrada e where not exists (select 1 from public.usuarios_sistema u where u.usr = e.usr)),
    'usr_sin_dueno',(select coalesce(jsonb_agg(distinct e.usr), '[]'::jsonb) from entrada e
                     where not exists (select 1 from public.usuarios_sistema u where u.usr = e.usr))
  ) into r;

  if p_simular then
    return r;
  end if;

  insert into public.cargas (archivo, filas, nuevos, actualizados, cambios, sin_dueno, cargado_por)
  values (p_archivo, (r->>'filas')::int, (r->>'nuevos')::int, (r->>'actualizados')::int,
          (r->>'cambios')::int, (r->>'sin_dueno')::int, auth.uid())
  returning id into v_carga;

  insert into public.prospecciones as p (
    clave, usr, registrado_en, doc_cliente, tipo_doc_cliente, nombre_cliente, telefono, tipo_cliente,
    usuario_actual, ultima_respuesta, fecha_ultima_respuesta, observacion, monto_evaluado, actividad,
    tipo_cliente_desembolso, fecha_desembolso, monto_desembolsado, producto, region, agencia,
    usuario_mod, modificado_sistema, carga_id)
  select clave, usr, registrado_en, doc_cliente, tipo_doc_cliente, nombre_cliente, telefono, tipo_cliente,
         usuario_actual, ultima_respuesta, fecha_ultima_respuesta, observacion, monto_evaluado, actividad,
         tipo_cliente_desembolso, fecha_desembolso, monto_desembolsado, producto, region, agencia,
         usuario_mod, modificado_sistema, v_carga
  from entrada
  on conflict (clave) do update set
    -- Solo columnas del sistema. Status crédito, analista y comentario NO se tocan.
    usr                     = excluded.usr,
    nombre_cliente          = excluded.nombre_cliente,
    telefono                = excluded.telefono,
    tipo_cliente            = excluded.tipo_cliente,
    usuario_actual          = excluded.usuario_actual,
    ultima_respuesta        = excluded.ultima_respuesta,
    fecha_ultima_respuesta  = excluded.fecha_ultima_respuesta,
    observacion             = excluded.observacion,
    monto_evaluado          = excluded.monto_evaluado,
    actividad               = excluded.actividad,
    tipo_cliente_desembolso = excluded.tipo_cliente_desembolso,
    fecha_desembolso        = excluded.fecha_desembolso,
    monto_desembolsado      = excluded.monto_desembolsado,
    producto                = excluded.producto,
    region                  = excluded.region,
    agencia                 = excluded.agencia,
    usuario_mod             = excluded.usuario_mod,
    modificado_sistema      = excluded.modificado_sistema,
    actualizado_en          = now(),
    carga_id                = v_carga,
    -- 🔔 Aviso si el sistema cambió la última respuesta
    respuesta_anterior      = case when p.ultima_respuesta is distinct from excluded.ultima_respuesta
                                   then p.ultima_respuesta else p.respuesta_anterior end,
    cambio_sistema_en       = case when p.ultima_respuesta is distinct from excluded.ultima_respuesta
                                   then now() else p.cambio_sistema_en end,
    cambio_pendiente        = case when p.ultima_respuesta is distinct from excluded.ultima_respuesta
                                   then true else p.cambio_pendiente end;

  return r || jsonb_build_object('carga_id', v_carga);
end;
$$;

-- Limpieza: analista copiado de USUACT que ningún supervisor editó
update public.prospecciones
set analista = null
where editado_en is null
  and analista is not null
  and analista = upper(coalesce(usuario_actual, ''));
