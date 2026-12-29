-- =====================================================================
--  SEJ PARTNERS — Base de datos de PROSPECCIONES (Supabase / PostgreSQL)
--
--  Cómo usarlo:
--    Supabase → SQL Editor → New query → pega TODO este archivo → Run.
--    Se puede ejecutar más de una vez sin romper nada.
--
--  Incluye las migraciones 01, 02 y 03 (supabase/migraciones/).
--
--  Roles (ver docs/ROLES-Y-ACCESOS.md):
--    supervisor · jefe (zonal) · gerente · admin
--  La seguridad la aplica la base de datos (RLS): aunque alguien
--  manipule la página, solo puede ver o cambiar lo que su rol permite.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. ZONAS
-- ---------------------------------------------------------------------
create table if not exists public.zonas (
  nombre text primary key,
  orden  int  not null default 0
);

insert into public.zonas (nombre, orden) values
  ('AREQUIPA I', 1), ('AREQUIPA II', 2), ('AYACUCHO', 3), ('CENTRO', 4),
  ('ORIENTE', 5), ('CAJAMARCA', 6), ('CUSCO', 7), ('PUERTO MALDONADO', 8),
  ('ICA', 9), ('JULIACA', 10), ('TACNA', 11), ('LIMA', 12)
on conflict (nombre) do nothing;

-- ---------------------------------------------------------------------
-- 2. PERFILES (un perfil por usuario de Supabase Auth)
--    El usuario inicia sesión con su DNI (internamente DNI@sejpartners.pe).
--    Las contraseñas las guarda Supabase Auth cifradas: no están aquí.
-- ---------------------------------------------------------------------
create table if not exists public.perfiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  dni             text not null unique check (dni ~ '^[0-9]{8}$'),
  nombre          text not null check (length(trim(nombre)) > 0),
  rol             text not null check (rol in ('admin', 'gerente', 'jefe', 'supervisor')),
  zona            text references public.zonas (nombre) on update cascade,
  ve_todas_zonas  boolean not null default false,   -- solo aplica al jefe
  activo          boolean not null default true,    -- se desactiva, no se borra
  creado_en       timestamptz not null default now(),
  constraint zona_obligatoria check (rol not in ('jefe', 'supervisor') or zona is not null)
);

-- ---------------------------------------------------------------------
-- 3. FUNCIONES DE APOYO PARA LOS PERMISOS
--    (security definer: leen el perfil sin depender de RLS)
-- ---------------------------------------------------------------------
create or replace function public.mi_rol()
returns text language sql stable security definer set search_path = public as $$
  select rol from public.perfiles where id = auth.uid() and activo;
$$;

create or replace function public.es_rol(variadic roles text[])
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.mi_rol() = any (roles), false);
$$;

-- ¿El usuario conectado es un jefe activo que puede ver esta zona?
create or replace function public.jefe_ve_zona(z text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.perfiles
    where id = auth.uid() and activo and rol = 'jefe' and (ve_todas_zonas or zona = z)
  );
$$;

-- ---------------------------------------------------------------------
-- 5. METAS (por mes; a supervisores y a jefes)
-- ---------------------------------------------------------------------
create table if not exists public.metas (
  id              uuid primary key default gen_random_uuid(),
  periodo         date not null check (extract(day from periodo) = 1),  -- primer día del mes
  usuario_id      uuid not null references public.perfiles (id) on delete cascade,
  monto           numeric(14, 2) not null check (monto >= 0),
  asignado_por    uuid default auth.uid(),
  actualizado_en  timestamptz not null default now(),
  unique (periodo, usuario_id)
);

-- ¿Puede el usuario conectado asignar meta a este usuario?
--   admin y gerente: a supervisores y jefes · jefe: a supervisores de su zona
create or replace function public.puede_asignar_meta(p_usuario uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when public.es_rol('admin', 'gerente') then
      exists (select 1 from public.perfiles t where t.id = p_usuario and t.rol in ('supervisor', 'jefe'))
    when public.es_rol('jefe') then
      exists (select 1 from public.perfiles t join public.perfiles j on j.id = auth.uid()
              where t.id = p_usuario and t.rol = 'supervisor' and t.zona = j.zona)
    else false
  end;
$$;

-- ¿Puede ver la meta de este usuario?
create or replace function public.puede_ver_meta(p_usuario uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when public.es_rol('admin', 'gerente') then true
    when public.es_rol('jefe') then
      p_usuario = auth.uid()
      or exists (select 1 from public.perfiles t
                 where t.id = p_usuario and t.rol = 'supervisor' and public.jefe_ve_zona(t.zona))
    when public.es_rol('supervisor') then p_usuario = auth.uid()
    else false
  end;
$$;

create or replace function public.metas_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.asignado_por   := auth.uid();
  new.actualizado_en := now();
  new.periodo        := date_trunc('month', new.periodo)::date;
  return new;
end;
$$;

drop trigger if exists metas_antes on public.metas;
create trigger metas_antes
  before insert or update on public.metas
  for each row execute function public.metas_antes();

-- ---------------------------------------------------------------------
-- 6. PERMISOS (Row Level Security)
-- ---------------------------------------------------------------------
alter table public.zonas         enable row level security;
alter table public.perfiles      enable row level security;
alter table public.metas         enable row level security;

-- Nadie sin sesión ve nada
revoke all on public.zonas, public.perfiles, public.metas from anon;
grant select, insert, update, delete on public.zonas, public.perfiles, public.metas to authenticated;
-- El servidor (Edge Function admin-usuarios) usa el rol service_role.
-- Los proyectos nuevos de Supabase no dan estos permisos por defecto.
grant usage on schema public to service_role;
grant all on public.zonas, public.perfiles, public.metas to service_role;

-- ZONAS: todos los usuarios las ven; solo el admin las cambia
drop policy if exists zonas_ver on public.zonas;
create policy zonas_ver on public.zonas for select to authenticated using (public.mi_rol() is not null);
drop policy if exists zonas_admin on public.zonas;
create policy zonas_admin on public.zonas for all to authenticated
  using (public.es_rol('admin')) with check (public.es_rol('admin'));

-- PERFILES: cada uno ve el suyo; admin y gerente ven todos;
--           el jefe ve a los supervisores de su zona. Solo el admin modifica.
drop policy if exists perfiles_ver on public.perfiles;
create policy perfiles_ver on public.perfiles for select to authenticated using (
  id = auth.uid()
  or public.es_rol('admin', 'gerente')
  or (rol = 'supervisor' and public.jefe_ve_zona(zona))
);
drop policy if exists perfiles_admin on public.perfiles;
create policy perfiles_admin on public.perfiles for all to authenticated
  using (public.es_rol('admin')) with check (public.es_rol('admin'));

-- METAS
drop policy if exists metas_ver on public.metas;
create policy metas_ver on public.metas for select to authenticated using (public.puede_ver_meta(usuario_id));
drop policy if exists metas_crear on public.metas;
create policy metas_crear on public.metas for insert to authenticated with check (public.puede_asignar_meta(usuario_id));
drop policy if exists metas_editar on public.metas;
create policy metas_editar on public.metas for update to authenticated
  using (public.puede_asignar_meta(usuario_id)) with check (public.puede_asignar_meta(usuario_id));
drop policy if exists metas_eliminar on public.metas;
create policy metas_eliminar on public.metas for delete to authenticated using (public.puede_asignar_meta(usuario_id));

-- ---------------------------------------------------------------------
-- 8. USR — usuarios del otro sistema de registro (migraciones 01 y 02)
--    Cada persona puede tener varios USR; cada USR tiene un solo dueño.
-- ---------------------------------------------------------------------
create table if not exists public.usuarios_sistema (
  usr        text primary key check (usr ~ '^[A-Z0-9_.-]{3,30}$'),
  perfil_id  uuid not null references public.perfiles (id) on delete cascade,
  creado_en  timestamptz not null default now()
);

create index if not exists usuarios_sistema_perfil_idx on public.usuarios_sistema (perfil_id);

-- Normaliza el USR (MAYÚSCULAS, sin espacios). Todos los roles pueden tener USR
-- (obligatorio al menos 1 para supervisores: lo controlan la página y admin-usuarios).
create or replace function public.usuarios_sistema_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.usr := upper(regexp_replace(coalesce(new.usr, ''), '\s', '', 'g'));
  return new;
end;
$$;

drop trigger if exists usuarios_sistema_antes on public.usuarios_sistema;
create trigger usuarios_sistema_antes
  before insert or update on public.usuarios_sistema
  for each row execute function public.usuarios_sistema_antes();

-- Al cambiar de rol se conservan los USR (migración 02)
drop trigger if exists perfiles_despues_rol on public.perfiles;
drop function if exists public.perfiles_despues_rol();

-- Permisos: cada uno ve los suyos · jefe además los de supervisores de su zona · gerente y admin todos
-- Solo el admin agrega, cambia de dueño o quita USR.
alter table public.usuarios_sistema enable row level security;
revoke all on public.usuarios_sistema from anon;
grant select, insert, update, delete on public.usuarios_sistema to authenticated;
grant all on public.usuarios_sistema to service_role;

drop policy if exists usuarios_sistema_ver on public.usuarios_sistema;
create policy usuarios_sistema_ver on public.usuarios_sistema for select to authenticated using (
  public.es_rol('admin', 'gerente')
  or (perfil_id = auth.uid() and public.mi_rol() is not null)
  or exists (select 1 from public.perfiles p
             where p.id = usuarios_sistema.perfil_id and p.rol = 'supervisor' and public.jefe_ve_zona(p.zona))
);
drop policy if exists usuarios_sistema_admin on public.usuarios_sistema;
create policy usuarios_sistema_admin on public.usuarios_sistema for all to authenticated
  using (public.es_rol('admin')) with check (public.es_rol('admin'));

-- ---------------------------------------------------------------------
-- 9. JEFES ZONALES CON VARIAS ZONAS (migración 03)
-- ---------------------------------------------------------------------
create table if not exists public.jefe_zonas (
  zona     text primary key references public.zonas (nombre) on update cascade on delete cascade,  -- un solo jefe por zona
  jefe_id  uuid not null references public.perfiles (id) on delete cascade
);
create index if not exists jefe_zonas_jefe_idx on public.jefe_zonas (jefe_id);

create or replace function public.jefe_zonas_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.perfiles where id = new.jefe_id and rol = 'jefe') then
    raise exception 'Solo los jefes zonales pueden tener zonas asignadas.';
  end if;
  return new;
end;
$$;
drop trigger if exists jefe_zonas_antes on public.jefe_zonas;
create trigger jefe_zonas_antes before insert or update on public.jefe_zonas
  for each row execute function public.jefe_zonas_antes();

-- Si un jefe deja de serlo, pierde sus zonas
create or replace function public.perfiles_despues_rol_jefe()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.rol = 'jefe' and new.rol <> 'jefe' then
    delete from public.jefe_zonas where jefe_id = new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists perfiles_despues_rol_jefe on public.perfiles;
create trigger perfiles_despues_rol_jefe after update of rol on public.perfiles
  for each row execute function public.perfiles_despues_rol_jefe();

-- La zona única (perfiles.zona) ahora solo es obligatoria para supervisores
alter table public.perfiles drop constraint if exists zona_obligatoria;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'zona_supervisor') then
    alter table public.perfiles add constraint zona_supervisor check (rol <> 'supervisor' or zona is not null);
  end if;
end $$;

-- Pasar la zona que ya tenían los jefes a la tabla nueva (si la zona está libre)
insert into public.jefe_zonas (zona, jefe_id)
select zona, id from public.perfiles where rol = 'jefe' and zona is not null
on conflict (zona) do nothing;

-- ¿El usuario conectado es un jefe activo con esta zona asignada?
create or replace function public.jefe_ve_zona(z text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.jefe_zonas jz join public.perfiles p on p.id = jz.jefe_id
    where jz.jefe_id = auth.uid() and jz.zona = z and p.activo and p.rol = 'jefe'
  );
$$;

-- Metas: el jefe asigna a los supervisores de cualquiera de sus zonas
create or replace function public.puede_asignar_meta(p_usuario uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when public.es_rol('admin', 'gerente') then
      exists (select 1 from public.perfiles t where t.id = p_usuario and t.rol in ('supervisor', 'jefe'))
    when public.es_rol('jefe') then
      exists (select 1 from public.perfiles t where t.id = p_usuario and t.rol = 'supervisor' and public.jefe_ve_zona(t.zona))
    else false
  end;
$$;

alter table public.jefe_zonas enable row level security;
revoke all on public.jefe_zonas from anon;
grant select, insert, update, delete on public.jefe_zonas to authenticated;
grant all on public.jefe_zonas to service_role;
drop policy if exists jefe_zonas_ver on public.jefe_zonas;
create policy jefe_zonas_ver on public.jefe_zonas for select to authenticated
  using (public.mi_rol() is not null);
drop policy if exists jefe_zonas_admin on public.jefe_zonas;
create policy jefe_zonas_admin on public.jefe_zonas for all to authenticated
  using (public.es_rol('admin')) with check (public.es_rol('admin'));

-- ---------------------------------------------------------------------
-- 10. PROSPECCIONES (desde el Excel del otro sistema, migración 03)
-- ---------------------------------------------------------------------
-- Borra la tabla anterior SOLO si tiene el formato manual antiguo (dni_asesor)
do $$ begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'prospecciones' and column_name = 'dni_asesor') then
    drop table public.prospecciones cascade;
  end if;
end $$;
drop function if exists public.prospecciones_antes() cascade;
drop function if exists public.top_asesores(date);

create table if not exists public.cargas (
  id            uuid primary key default gen_random_uuid(),
  archivo       text,
  filas         int not null default 0,
  nuevos        int not null default 0,
  actualizados  int not null default 0,
  cambios       int not null default 0,
  sin_dueno     int not null default 0,
  cargado_por   uuid default auth.uid(),
  cargado_en    timestamptz not null default now()
);

create table if not exists public.prospecciones (
  id                       uuid primary key default gen_random_uuid(),
  clave                    text not null unique,        -- DNI|FECREG|HORREG: identifica el registro entre cargas
  -- Columnas del sistema (vienen del Excel; solo la carga las cambia)
  usr                      text not null,               -- USUREG
  registrado_en            timestamptz not null,        -- FECREG + HORREG (hora de Lima)
  doc_cliente              text not null,               -- DNI
  tipo_doc_cliente         text not null,               -- DNI / RUC / CE (según el largo)
  nombre_cliente           text,                        -- NOMCLI
  telefono                 text,                        -- TELCLI
  tipo_cliente             text,                        -- TIPCLI
  usuario_actual           text,                        -- USUACT
  ultima_respuesta         text,                        -- ULTRES
  fecha_ultima_respuesta   date,                        -- FEULRE
  observacion              text,                        -- OBSERV
  monto_evaluado           numeric(14, 2),              -- MONEVA
  actividad                text,                        -- ACTECO
  tipo_cliente_desembolso  text,                        -- TICLDE
  fecha_desembolso         date,                        -- FECDES
  monto_desembolsado       numeric(14, 2),              -- MONDES
  producto                 text,                        -- PRODUC
  region                   text,                        -- REGASI
  agencia                  text,                        -- AGEASI
  usuario_mod              text,                        -- USUMOD
  modificado_sistema       timestamptz,                 -- FECMOD + HORMOD
  -- Lo que edita el supervisor (la carga NUNCA lo cambia)
  estado_credito           text                         -- vacío hasta que el supervisor lo elige
                           check (estado_credito in ('REFERIDO', 'PENDIENTE', 'DESEMBOLSADO', 'PERDIDO', 'PROXIMO', 'CONTACTADO', 'DOCUMENTACION', 'EN_EVALUACION', 'NO_PROCEDIO')),
  estado_en                timestamptz,
  analista                 text,
  comentario               text,
  editado_en               timestamptz,
  editado_por              uuid,
  -- Aviso de cambios del sistema
  cambio_pendiente         boolean not null default false,
  cambio_sistema_en        timestamptz,
  respuesta_anterior       text,
  -- Control de carga
  carga_id                 uuid references public.cargas (id) on delete set null,
  cargado_en               timestamptz not null default now(),
  actualizado_en           timestamptz
);

-- Instalaciones anteriores: el status ya no tiene valor por defecto (empieza vacío)
alter table public.prospecciones alter column estado_credito drop not null;
alter table public.prospecciones alter column estado_credito drop default;
-- Lista de status permitidos (incluye los de operaciones sin reacción)
alter table public.prospecciones drop constraint if exists prospecciones_estado_credito_check;
alter table public.prospecciones add constraint prospecciones_estado_credito_check
  check (estado_credito in ('REFERIDO', 'PENDIENTE', 'DESEMBOLSADO', 'PERDIDO', 'PROXIMO', 'CONTACTADO', 'DOCUMENTACION', 'EN_EVALUACION', 'NO_PROCEDIO'));

create index if not exists prospecciones_usr_idx        on public.prospecciones (usr);
create index if not exists prospecciones_registro_idx   on public.prospecciones (registrado_en desc);
create index if not exists prospecciones_desembolso_idx on public.prospecciones (fecha_desembolso) where fecha_desembolso is not null;

-- Desde la página solo se pueden cambiar: status crédito, analista y comentario.
-- (La carga diaria corre como dueño de la función y no pasa por esta regla.)
create or replace function public.prospecciones_editar()
returns trigger language plpgsql set search_path = public as $$
declare
  e text := nullif(upper(trim(coalesce(new.estado_credito, ''))), '');
  a text := nullif(trim(coalesce(new.analista, '')), '');
  c text := nullif(trim(coalesce(new.comentario, '')), '');
begin
  if current_user = 'authenticated' then
    new := old;
    new.estado_credito := e;
    new.analista := upper(a);
    new.comentario := c;
    if e is distinct from old.estado_credito then
      -- Solo se pueden elegir los status de "operaciones sin reacción" (o dejarlo vacío)
      if e is not null and e not in ('CONTACTADO', 'DOCUMENTACION', 'EN_EVALUACION', 'NO_PROCEDIO') then
        raise exception 'Status no permitido: elige Analista se contactó, Se completó documentación, Continúa en evaluación o No procedió crédito.';
      end if;
      new.estado_en := now();
    end if;
    if (new.analista, new.comentario) is distinct from (old.analista, old.comentario) then
      new.editado_en := now();
      new.editado_por := auth.uid();
    end if;
    -- El supervisor revisó el registro: se quita el aviso 🔔
    if (new.estado_credito, new.analista, new.comentario) is distinct from (old.estado_credito, old.analista, old.comentario) then
      new.cambio_pendiente := false;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists prospecciones_editar on public.prospecciones;
create trigger prospecciones_editar before update on public.prospecciones
  for each row execute function public.prospecciones_editar();

-- ¿Puede el usuario conectado ver los registros de este USR?
--   admin y gerente: todo (incluye USR no encontrado)
--   dueño del USR (cualquier rol): sí
--   jefe: USR de supervisores de sus zonas
create or replace function public.puede_ver_usr(p_usr text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when public.mi_rol() is null then false
    when public.es_rol('admin', 'gerente') then true
    else exists (
      select 1 from public.usuarios_sistema u join public.perfiles p on p.id = u.perfil_id
      where u.usr = p_usr
        and (u.perfil_id = auth.uid() or (p.rol = 'supervisor' and public.jefe_ve_zona(p.zona)))
    )
  end;
$$;

-- ¿Puede editar (status, analista, comentario)? Supervisor dueño del USR, o admin
create or replace function public.puede_editar_usr(p_usr text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_rol('admin')
      or (public.es_rol('supervisor') and exists (
            select 1 from public.usuarios_sistema u where u.usr = p_usr and u.perfil_id = auth.uid()));
$$;

alter table public.prospecciones enable row level security;
alter table public.cargas enable row level security;
revoke all on public.prospecciones, public.cargas from anon;
grant select, update, delete on public.prospecciones to authenticated;
grant select on public.cargas to authenticated;
grant all on public.prospecciones, public.cargas to service_role;

drop policy if exists prospecciones_ver on public.prospecciones;
create policy prospecciones_ver on public.prospecciones for select to authenticated using (public.puede_ver_usr(usr));
drop policy if exists prospecciones_editar on public.prospecciones;
create policy prospecciones_editar on public.prospecciones for update to authenticated
  using (public.puede_editar_usr(usr)) with check (public.puede_editar_usr(usr));
drop policy if exists prospecciones_eliminar on public.prospecciones;
create policy prospecciones_eliminar on public.prospecciones for delete to authenticated using (public.es_rol('admin'));
drop policy if exists cargas_ver on public.cargas;
create policy cargas_ver on public.cargas for select to authenticated using (public.es_rol('admin', 'gerente'));

-- Vista para leer: cada registro con su dueño actual (por USR) y la zona del dueño
create or replace view public.prospecciones_v with (security_invoker = true) as
  select p.*,
         u.perfil_id  as dueno_id,
         pf.nombre    as dueno_nombre,
         pf.rol       as dueno_rol,
         pf.zona      as zona
  from public.prospecciones p
  left join public.usuarios_sistema u on u.usr = p.usr
  left join public.perfiles pf on pf.id = u.perfil_id;
grant select on public.prospecciones_v to authenticated;

-- ---------------------------------------------------------------------
-- 11. CARGA DIARIA DEL EXCEL (solo admin)
--    p_filas: [{ usr, fecreg:'AAAA-MM-DD', horreg:'HH:MM:SS', dni, nomcli, telcli, tipcli, usuact,
--               ultres, feulre, observ, moneva, acteco, ticlde, fecdes, mondes, produc, regasi,
--               ageasi, usumod, fecmod, hormod }]
--    p_simular = true: solo cuenta (no guarda nada) para la vista previa.
-- ---------------------------------------------------------------------
-- Documento del cliente: sin espacios, en mayúsculas y con los ceros a la izquierda
-- que Excel pierde cuando guarda el DNI como número (2417834 -> 02417834).
create or replace function public.normalizar_doc(d text)
returns text language sql immutable as $$
  select case when regexp_replace(coalesce(d, ''), '\s', '', 'g') ~ '^\d{1,7}$'
              then lpad(regexp_replace(d, '\s', '', 'g'), 8, '0')
              else upper(regexp_replace(coalesce(d, ''), '\s', '', 'g')) end;
$$;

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

-- ---------------------------------------------------------------------
-- 12. TOP 3 ANALISTAS DEL MES (monto desembolsado del sistema)
--    Supervisor: entre sus registros · jefe, gerente y admin: global
-- ---------------------------------------------------------------------
create or replace function public.top_asesores(p_periodo date)
returns table (asesor text, monto numeric, creditos int)
language sql stable security definer set search_path = public as $$
  select upper(trim(p.analista)) as asesor, sum(p.monto_desembolsado) as monto, count(*)::int as creditos
  from public.prospecciones p
  where public.mi_rol() is not null
    and p.fecha_desembolso >= date_trunc('month', p_periodo)::date
    and p.fecha_desembolso <  (date_trunc('month', p_periodo) + interval '1 month')::date
    and coalesce(p.monto_desembolsado, 0) > 0
    and nullif(trim(p.analista), '') is not null
    and (public.mi_rol() <> 'supervisor' or exists (
          select 1 from public.usuarios_sistema u where u.usr = p.usr and u.perfil_id = auth.uid()))
  group by upper(trim(p.analista))
  order by monto desc, creditos desc
  limit 3;
$$;

revoke execute on function public.cargar_prospecciones(jsonb, text, boolean), public.top_asesores(date),
  public.puede_ver_usr(text), public.puede_editar_usr(text) from public, anon;
grant execute on function public.cargar_prospecciones(jsonb, text, boolean), public.top_asesores(date),
  public.puede_ver_usr(text), public.puede_editar_usr(text) to authenticated;
