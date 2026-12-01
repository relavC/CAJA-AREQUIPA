# Guía de Supabase — SEJ Partners

Proyecto: **CAJA-AREQUIPA** · `https://ruhxdlmkpjjnecsgewzr.supabase.co` (São Paulo, plan gratuito).
Roles y permisos acordados: [`docs/ROLES-Y-ACCESOS.md`](docs/ROLES-Y-ACCESOS.md).

## 1. Crear las tablas y permisos (una vez)

1. **SQL Editor → New query** → pega todo [`supabase/schema.sql`](supabase/schema.sql) → **Run**.
   Si pregunta por *destructive operation*, confirma: solo reemplaza reglas.
2. En **Table Editor** deben aparecer: `zonas`, `perfiles`, `prospecciones`, `metas`.

El archivo se puede volver a ejecutar sin perder datos (por ejemplo, tras una actualización).

## 2. Ajustes de inicio de sesión

**Authentication → Sign In / Providers**
- Desactiva **Confirm email** (los usuarios entran con DNI, no con correo real).
- Desactiva **Allow new users to sign up** (solo el admin crea usuarios).

## 3. Primer administrador (una vez)

1. **Authentication → Users → Add user → Create new user**
   - Email: `TU_DNI@sejpartners.pe` · Password: tu contraseña · ✔ **Auto Confirm User**.
2. **SQL Editor** → pega [`supabase/crear-admin.sql`](supabase/crear-admin.sql), cambia `TU_DNI` y `TU NOMBRE COMPLETO` → **Run**.
3. Entra a la página → **Dashboard** → DNI y contraseña.

## 4. Función para crear usuarios: `admin-usuarios`

Necesaria para que el admin cree usuarios y restablezca contraseñas desde **Dashboard → Usuarios**.

1. **Edge Functions → Deploy a new function → Via Editor**.
2. Nombre: **`admin-usuarios`** (exacto).
3. Borra el ejemplo y pega todo [`supabase/functions/admin-usuarios/index.ts`](supabase/functions/admin-usuarios/index.ts) → **Deploy**.
4. En la configuración de la función, **desactiva "Verify JWT"** (*Enforce JWT verification*): la función ya comprueba por sí misma que quien llama es un admin activo.

La función usa la llave secreta que Supabase le da en el servidor: **nunca** hay que pegarla en la página.

## 5. Claves

| Clave | Dónde va | ¿Es secreta? |
|---|---|---|
| Publishable (`sb_publishable_…`) | `assets/js/config.js` | No: es pública por diseño. La seguridad la dan las reglas RLS. |
| Secret (`sb_secret_…`) | En ningún archivo ni chat | **Sí.** Si se expone: **API Keys → New secret key** y elimina la anterior. |
| Contraseña de la base de datos | En ningún archivo ni chat | **Sí.** |

## 6. Cuidados del plan gratuito

- El proyecto se **pausa tras 1 semana sin uso**; se reactiva desde el panel.
- No hay respaldos automáticos: descarga el **CSV** de Prospecciones cada semana.
- Límite de 500 MB (≈ 400–500 mil prospecciones). Revisa **Usage** de vez en cuando.
