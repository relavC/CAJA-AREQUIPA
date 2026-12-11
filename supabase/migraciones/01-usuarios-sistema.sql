-- =====================================================================
--  MIGRACIÓN 01 — USR: usuarios del otro sistema de registro
--
--  Un supervisor puede tener varios USR (ej. KCESPEDESV y SJ_LSAAVED).
--  Cada USR pertenece a una sola persona. Los registros que se carguen
--  con un USR serán de quien lo tenga asignado en ese momento.
--
--  Cómo usarlo: Supabase → SQL Editor → pega todo → Run.
--  Solo AGREGA: no borra ni cambia datos existentes. Se puede ejecutar
--  más de una vez. (Ya está incluido también en supabase/schema.sql.)
-- =====================================================================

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
