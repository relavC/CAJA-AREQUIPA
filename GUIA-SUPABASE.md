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

1. Copia todo el contenido de [`supabase/functions/admin-usuarios/index.ts`](supabase/functions/admin-usuarios/index.ts) (Ctrl + A, Ctrl + C).
2. Supabase → **Edge Functions** → botón **Deploy a new function** → **Via Editor**.
3. En el editor, borra el código de ejemplo y pega el copiado.
4. En el campo **Function name** (junto al editor) borra el nombre de ejemplo y escribe exactamente **`admin-usuarios`** (minúsculas, con guion).
5. Clic en **Deploy function** y espera la confirmación.
6. Entra a la función → pestaña **Details / Settings** → **desactiva "Verify JWT"** (*Enforce JWT verification*) → guarda.
   Es seguro: la función ya comprueba por sí misma que quien llama es un admin activo. Si queda activado, la página muestra
   *"No se pudo conectar con la función admin-usuarios"*.
7. En el Dashboard recarga (F5) y crea el usuario.

La función usa la llave secreta que Supabase le da en el servidor: **nunca** hay que pegarla en la página.

## 4b. Actualizaciones de la base de datos

Cuando haya un cambio nuevo, se agrega un archivo en [`supabase/migraciones/`](supabase/migraciones/). Ejecútalo en **SQL Editor → New query → Run** (solo agrega, no borra datos).

| Archivo | Qué agrega |
|---|---|
| `01-usuarios-sistema.sql` | Tabla de **USR** (usuarios del otro sistema) por supervisor. Después, vuelve a publicar `admin-usuarios` (paso 4). |
| `02-usr-todos-los-roles.sql` | USR también para jefe zonal, gerente y admin (opcional); al cambiar de rol se conservan. Después, vuelve a publicar `admin-usuarios`. |
| `03-carga-excel-y-jefes.sql` | **Prospecciones desde el Excel diario** (carga del admin) y **jefes zonales con varias zonas**. ⚠ Borra las prospecciones de prueba del formato anterior. Después, vuelve a publicar `admin-usuarios`. |
| `04-analista-en-blanco.sql` | **Analista en blanco al cargar**: la carga del Excel ya no llena el analista (lo completa el supervisor). Deja en blanco el analista que se copió de USUACT en cargas anteriores, sin tocar lo que editaron los supervisores. |
| `05-status-sdv-vacio.sql` | **Status crédito (SDV) vacío** hasta que el supervisor lo elija. Deja vacíos los que estaban en "Referido" solo por defecto; conserva los que ya eligió un supervisor. |
| `06-status-sin-reaccion.sql` | **Nuevos Status crédito** (operaciones sin reacción): Analista se contactó, Se completó documentación, Continúa en evaluación y No procedió crédito. No modifica registros. |
| `07-solo-status-sin-reaccion.sql` | El SDV **solo** puede elegir los 4 status de operaciones sin reacción (o dejarlo vacío). Referido, Pendiente, Desembolsado, Perdido y Próximo ya no se pueden elegir; los registros que ya los tenían los conservan como *(anterior)*. No borra nada. |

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
