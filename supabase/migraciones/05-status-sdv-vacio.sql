-- =====================================================================
--  MIGRACIÓN 05 — Status crédito (SDV) vacío hasta que el supervisor lo elija
--
--  1. "Status crédito" ya no tiene valor por defecto: los registros nuevos
--     del Excel entran con el status VACÍO.
--  2. Limpieza única: los registros cuyo status NUNCA cambió un supervisor
--     (estaban en "Referido" solo por defecto) quedan vacíos.
--     Los que un supervisor ya eligió se conservan tal cual.
--  3. La recarga diaria del Excel sigue sin tocar Status crédito, Analista
--     ni Comentario (eso no cambia).
--
--  Cómo usarlo: Supabase → SQL Editor → pega todo → Run.
--  Requiere la migración 03. Se puede ejecutar más de una vez.
--  (Ya está incluido también en supabase/schema.sql.)
-- =====================================================================

alter table public.prospecciones alter column estado_credito drop not null;
alter table public.prospecciones alter column estado_credito drop default;

-- El supervisor puede dejarlo en blanco otra vez si se equivocó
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
    if e is distinct from old.estado_credito then new.estado_en := now(); end if;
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

-- Limpieza: "Referido" puesto por defecto, nunca elegido por un supervisor
update public.prospecciones
set estado_credito = null
where estado_en is null
  and estado_credito = 'REFERIDO';
