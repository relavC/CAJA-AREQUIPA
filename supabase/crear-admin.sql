-- =====================================================================
--  CREAR EL PRIMER ADMINISTRADOR (se hace una sola vez)
--
--  Antes: Supabase → Authentication → Users → Add user → Create new user
--    Email:    TU_DNI@sejpartners.pe      (ej. 12345678@sejpartners.pe)
--    Password: la contraseña que usarás para entrar
--    ✔ Auto Confirm User
--
--  Luego: SQL Editor → pega esto → cambia TU_DNI y TU NOMBRE → Run.
--  Los demás usuarios los creará el admin desde el dashboard.
-- =====================================================================
insert into public.perfiles (id, dni, nombre, rol)
select id, 'TU_DNI', 'TU NOMBRE COMPLETO', 'admin'
from auth.users
where email = 'TU_DNI@sejpartners.pe'
on conflict (id) do update set rol = 'admin', activo = true, nombre = excluded.nombre;

-- Comprobación: debe mostrar una fila con tu DNI y rol admin
select dni, nombre, rol, activo from public.perfiles where rol = 'admin';
