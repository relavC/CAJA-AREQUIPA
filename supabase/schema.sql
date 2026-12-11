-- =====================================================================
--  SEJ PARTNERS — Base de datos de PROSPECCIONES (Supabase / PostgreSQL)
--
--  Cómo usarlo:
--    Supabase → SQL Editor → New query → pega TODO este archivo → Run.
--    Se puede ejecutar más de una vez sin romper nada.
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
-- 4. PROSPECCIONES (lo que se registra en la página "Registros")
-- ---------------------------------------------------------------------
create table if not exists public.prospecciones (
  id                 uuid primary key default gen_random_uuid(),
  supervisor_id      uuid not null references public.perfiles (id),
  supervisor_nombre  text not null,
  zona               text references public.zonas (nombre) on update cascade,
  dni_asesor         text not null check (dni_asesor ~ '^[0-9]{8}$'),
  tipo_doc_cliente   text not null check (tipo_doc_cliente in ('DNI', 'RUC', 'CE')),
  doc_cliente        text not null,
  monto              numeric(14, 2) not null check (monto > 0),
  agencia            text not null check (length(trim(agencia)) > 0),
  analista           text not null check (length(trim(analista)) > 0),
  comentario         text not null check (length(trim(comentario)) > 0),
  estado_credito     text not null default 'REFERIDO'
                     check (estado_credito in ('REFERIDO', 'PENDIENTE', 'DESEMBOLSADO', 'PERDIDO', 'PROXIMO')),
  estado_en          timestamptz,            -- último cambio de status
  fecha_desembolso   timestamptz,            -- se llena sola al pasar a DESEMBOLSADO
  registrado_en      timestamptz not null default now(),
  editado_en         timestamptz,
  creado_por         uuid default auth.uid(),
  constraint doc_cliente_valido check (
       (tipo_doc_cliente = 'DNI' and doc_cliente ~ '^[0-9]{8}$')
    or (tipo_doc_cliente = 'RUC' and doc_cliente ~ '^[0-9]{11}$')
    or (tipo_doc_cliente = 'CE'  and doc_cliente ~ '^[A-Z0-9]{9,12}$')
  ),
  constraint desembolso_coherente check ((estado_credito = 'DESEMBOLSADO') = (fecha_desembolso is not null))
);

create index if not exists prospecciones_supervisor_idx on public.prospecciones (supervisor_id);
create index if not exists prospecciones_zona_idx       on public.prospecciones (zona);
create index if not exists prospecciones_registro_idx   on public.prospecciones (registrado_en desc);
create index if not exists prospecciones_desembolso_idx on public.prospecciones (fecha_desembolso) where fecha_desembolso is not null;

-- Reglas automáticas: dueño del registro, zona, fechas y fecha_desembolso
create or replace function public.prospecciones_antes()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  sup public.perfiles;
begin
  if tg_op = 'INSERT' then
    new.registrado_en := now();
    new.creado_por    := auth.uid();
    new.editado_en    := null;
    -- El supervisor siempre registra a su propio nombre
    if public.mi_rol() = 'supervisor' then
      new.supervisor_id := auth.uid();
    end if;
  else
    -- Campos que nunca cambian
    new.id            := old.id;
    new.registrado_en := old.registrado_en;
    new.creado_por    := old.creado_por;
    -- Solo el admin puede reasignar el registro a otro supervisor
    if new.supervisor_id is distinct from old.supervisor_id and coalesce(public.mi_rol(), '') <> 'admin' then
      new.supervisor_id := old.supervisor_id;
    end if;
    -- "Editado" solo si cambian los datos (no el status)
    if (new.supervisor_id, new.dni_asesor, new.tipo_doc_cliente, new.doc_cliente, new.monto,
        new.agencia, new.analista, new.comentario)
       is distinct from
       (old.supervisor_id, old.dni_asesor, old.tipo_doc_cliente, old.doc_cliente, old.monto,
        old.agencia, old.analista, old.comentario) then
      new.editado_en := now();
    else
      new.editado_en := old.editado_en;
    end if;
  end if;

  -- Nombre y zona del supervisor (se fijan al crear o al reasignar)
  if tg_op = 'INSERT' or new.supervisor_id is distinct from old.supervisor_id then
    select * into sup from public.perfiles where id = new.supervisor_id;
    if sup.id is null or sup.rol <> 'supervisor' then
      raise exception 'El registro debe pertenecer a un supervisor válido.';
    end if;
    new.supervisor_nombre := sup.nombre;
    new.zona              := sup.zona;
  else
    new.supervisor_nombre := old.supervisor_nombre;
    new.zona              := old.zona;
  end if;

  -- Limpieza de textos
  new.doc_cliente := upper(trim(new.doc_cliente));
  new.agencia     := trim(new.agencia);
  new.analista    := trim(new.analista);
  new.comentario  := trim(new.comentario);

  -- Status del crédito y fecha_desembolso
  if tg_op = 'INSERT' or new.estado_credito is distinct from old.estado_credito then
    new.estado_en := case when tg_op = 'INSERT' then null else now() end;
    new.fecha_desembolso := case when new.estado_credito = 'DESEMBOLSADO' then now() else null end;
  else
    new.estado_en        := old.estado_en;
    new.fecha_desembolso := old.fecha_desembolso;
  end if;

  return new;
end;
$$;

drop trigger if exists prospecciones_antes on public.prospecciones;
create trigger prospecciones_antes
  before insert or update on public.prospecciones
  for each row execute function public.prospecciones_antes();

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
alter table public.prospecciones enable row level security;
alter table public.metas         enable row level security;

-- Nadie sin sesión ve nada
revoke all on public.zonas, public.perfiles, public.prospecciones, public.metas from anon;
grant select, insert, update, delete on public.zonas, public.perfiles, public.prospecciones, public.metas to authenticated;
-- El servidor (Edge Function admin-usuarios) usa el rol service_role.
-- Los proyectos nuevos de Supabase no dan estos permisos por defecto.
grant usage on schema public to service_role;
grant all on public.zonas, public.perfiles, public.prospecciones, public.metas to service_role;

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

-- PROSPECCIONES
drop policy if exists prospecciones_ver on public.prospecciones;
create policy prospecciones_ver on public.prospecciones for select to authenticated using (
  public.es_rol('admin', 'gerente')
  or (public.es_rol('supervisor') and supervisor_id = auth.uid())
  or public.jefe_ve_zona(zona)
);
drop policy if exists prospecciones_crear on public.prospecciones;
create policy prospecciones_crear on public.prospecciones for insert to authenticated with check (
  public.es_rol('admin')
  or (public.es_rol('supervisor') and supervisor_id = auth.uid())
);
drop policy if exists prospecciones_editar on public.prospecciones;
create policy prospecciones_editar on public.prospecciones for update to authenticated
  using (public.es_rol('admin') or (public.es_rol('supervisor') and supervisor_id = auth.uid()))
  with check (public.es_rol('admin') or (public.es_rol('supervisor') and supervisor_id = auth.uid()));
drop policy if exists prospecciones_eliminar on public.prospecciones;
create policy prospecciones_eliminar on public.prospecciones for delete to authenticated
  using (public.es_rol('admin') or (public.es_rol('supervisor') and supervisor_id = auth.uid()));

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
-- 7. TOP 3 ASESORES DEL MES
--    Supervisor: entre sus propios registros. Jefe, gerente y admin: global.
--    (Los meses se cuentan en hora de Lima.)
-- ---------------------------------------------------------------------
create or replace function public.top_asesores(p_periodo date)
returns table (dni_asesor text, monto numeric, creditos int)
language sql stable security definer set search_path = public as $$
  select p.dni_asesor, sum(p.monto) as monto, count(*)::int as creditos
  from public.prospecciones p
  where public.mi_rol() is not null
    and p.estado_credito = 'DESEMBOLSADO'
    and (p.fecha_desembolso at time zone 'America/Lima') >= date_trunc('month', p_periodo::timestamp)
    and (p.fecha_desembolso at time zone 'America/Lima') <  date_trunc('month', p_periodo::timestamp) + interval '1 month'
    and (public.mi_rol() <> 'supervisor' or p.supervisor_id = auth.uid())
  group by p.dni_asesor
  order by monto desc, creditos desc
  limit 3;
$$;

-- Las funciones solo las usan usuarios con sesión
revoke execute on function public.mi_rol(), public.es_rol(text[]), public.jefe_ve_zona(text),
  public.puede_asignar_meta(uuid), public.puede_ver_meta(uuid), public.top_asesores(date)
  from public, anon;
grant execute on function public.mi_rol(), public.es_rol(text[]), public.jefe_ve_zona(text),
  public.puede_asignar_meta(uuid), public.puede_ver_meta(uuid), public.top_asesores(date)
  to authenticated;

-- ---------------------------------------------------------------------
-- 8. USR — usuarios del otro sistema de registro (migración 01)
--    Un supervisor puede tener varios USR; cada USR tiene un solo dueño.
-- ---------------------------------------------------------------------
create table if not exists public.usuarios_sistema (
  usr        text primary key check (usr ~ '^[A-Z0-9_.-]{3,30}$'),
  perfil_id  uuid not null references public.perfiles (id) on delete cascade,
  creado_en  timestamptz not null default now()
);

create index if not exists usuarios_sistema_perfil_idx on public.usuarios_sistema (perfil_id);

-- Normaliza (MAYÚSCULAS, sin espacios) y exige que el dueño sea un supervisor
create or replace function public.usuarios_sistema_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.usr := upper(regexp_replace(coalesce(new.usr, ''), '\s', '', 'g'));
  if not exists (select 1 from public.perfiles where id = new.perfil_id and rol = 'supervisor') then
    raise exception 'Solo los supervisores pueden tener USR.';
  end if;
  return new;
end;
$$;

drop trigger if exists usuarios_sistema_antes on public.usuarios_sistema;
create trigger usuarios_sistema_antes
  before insert or update on public.usuarios_sistema
  for each row execute function public.usuarios_sistema_antes();

-- Si un supervisor cambia a otro rol, se le quitan sus USR
create or replace function public.perfiles_despues_rol()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.rol <> 'supervisor' and old.rol = 'supervisor' then
    delete from public.usuarios_sistema where perfil_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists perfiles_despues_rol on public.perfiles;
create trigger perfiles_despues_rol
  after update of rol on public.perfiles
  for each row execute function public.perfiles_despues_rol();

-- Permisos: supervisor ve los suyos · jefe los de su zona · gerente y admin todos
-- Solo el admin agrega, cambia de dueño o quita USR.
alter table public.usuarios_sistema enable row level security;
revoke all on public.usuarios_sistema from anon;
grant select, insert, update, delete on public.usuarios_sistema to authenticated;
grant all on public.usuarios_sistema to service_role;

drop policy if exists usuarios_sistema_ver on public.usuarios_sistema;
create policy usuarios_sistema_ver on public.usuarios_sistema for select to authenticated using (
  public.es_rol('admin', 'gerente')
  or (public.es_rol('supervisor') and perfil_id = auth.uid())
  or exists (select 1 from public.perfiles p
             where p.id = usuarios_sistema.perfil_id and p.rol = 'supervisor' and public.jefe_ve_zona(p.zona))
);
drop policy if exists usuarios_sistema_admin on public.usuarios_sistema;
create policy usuarios_sistema_admin on public.usuarios_sistema for all to authenticated
  using (public.es_rol('admin')) with check (public.es_rol('admin'));
