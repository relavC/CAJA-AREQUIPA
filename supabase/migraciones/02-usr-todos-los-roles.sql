-- =====================================================================
--  MIGRACIÓN 02 — USR para todos los roles
--
--  Antes solo los supervisores podían tener USR. Ahora también el
--  jefe zonal, el gerente y el admin (opcional para ellos; para el
--  supervisor sigue siendo obligatorio al menos 1, lo controla la página
--  y la función admin-usuarios).
--  Además, al cambiar el rol de alguien ya NO se borran sus USR.
--
--  Cómo usarlo: Supabase → SQL Editor → pega todo → Run.
--  Requiere haber ejecutado antes la migración 01. No borra datos.
--  (Ya está incluido también en supabase/schema.sql.)
-- =====================================================================

-- 1. Normaliza el USR (MAYÚSCULAS, sin espacios); ya no exige que sea supervisor
create or replace function public.usuarios_sistema_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.usr := upper(regexp_replace(coalesce(new.usr, ''), '\s', '', 'g'));
  return new;
end;
$$;

-- 2. Al cambiar de rol se conservan los USR
drop trigger if exists perfiles_despues_rol on public.perfiles;
drop function if exists public.perfiles_despues_rol();

-- 3. Quién ve qué USR: cada uno los suyos · jefe además los de supervisores
--    de su zona · gerente y admin todos. Solo el admin los modifica.
drop policy if exists usuarios_sistema_ver on public.usuarios_sistema;
create policy usuarios_sistema_ver on public.usuarios_sistema for select to authenticated using (
  public.es_rol('admin', 'gerente')
  or (perfil_id = auth.uid() and public.mi_rol() is not null)
  or exists (select 1 from public.perfiles p
             where p.id = usuarios_sistema.perfil_id and p.rol = 'supervisor' and public.jefe_ve_zona(p.zona))
);
