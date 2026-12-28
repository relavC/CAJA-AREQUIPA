-- =====================================================================
--  MIGRACIÓN 06 — Nuevos Status crédito (SDV): operaciones sin reacción
--
--  Agrega a la lista de status que puede elegir el supervisor:
--    CONTACTADO     → Analista se contactó
--    DOCUMENTACION  → Se completó documentación
--    EN_EVALUACION  → Continúa en evaluación
--    NO_PROCEDIO    → No procedió crédito
--  Los status anteriores (Referido, Pendiente, Desembolsado, Perdido,
--  Próximo) siguen igual. No modifica ningún registro.
--
--  Cómo usarlo: Supabase → SQL Editor → pega todo → Run.
--  Requiere la migración 05. Se puede ejecutar más de una vez.
--  (Ya está incluido también en supabase/schema.sql.)
-- =====================================================================

alter table public.prospecciones drop constraint if exists prospecciones_estado_credito_check;
alter table public.prospecciones add constraint prospecciones_estado_credito_check
  check (estado_credito in ('REFERIDO', 'PENDIENTE', 'DESEMBOLSADO', 'PERDIDO', 'PROXIMO', 'CONTACTADO', 'DOCUMENTACION', 'EN_EVALUACION', 'NO_PROCEDIO'));
