-- =====================================================================
--  MIGRACIÓN 07 — El SDV solo puede elegir los status de "operaciones sin reacción"
--
--  Status que se pueden elegir desde ahora:
--    Analista se contactó · Se completó documentación ·
--    Continúa en evaluación · No procedió crédito  (o dejarlo vacío)
--
--  Ya NO se pueden elegir: Referido, Pendiente, Desembolsado, Perdido, Próximo.
--  Los registros que ya tenían uno de esos lo conservan (se ve como
--  "(anterior)") hasta que el SDV lo cambie. No se borra nada.
--
--  Cómo usarlo: Supabase → SQL Editor → pega todo → Run.
--  Requiere las migraciones 05 y 06. Se puede ejecutar más de una vez.
--  (Ya está incluido también en supabase/schema.sql.)
-- =====================================================================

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
