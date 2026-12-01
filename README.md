# SEJ Partners — Portal interno + Dashboard de créditos

> **Estado actual: conectado a Supabase, con roles**
> - Página principal: solo el slider. Menú: Inicio · Registros · Dashboard.
> - Todos ingresan con **DNI + contraseña** (los crea el admin). Roles: supervisor, jefe zonal, gerente, admin — ver `docs/ROLES-Y-ACCESOS.md`.
> - **Registros** (`pages/registros.html`): formulario de prospecciones. Supervisor registra a su nombre; admin elige el supervisor; jefe y gerente solo visualizan.
> - **Dashboard**: Resumen (todos), Prospecciones (todos; editar solo supervisor y admin), Metas (jefe, gerente, admin), Usuarios (admin).
> - Base de datos y permisos: `supabase/schema.sql` (RLS). Puesta en marcha: `GUIA-SUPABASE.md`.


## Primeros pasos

1. Configura Supabase siguiendo [`GUIA-SUPABASE.md`](GUIA-SUPABASE.md) (tablas, ajustes de login, primer admin y función `admin-usuarios`).
2. Abre el sitio con un servidor local (por ejemplo **Live Server** en VS Code): los módulos de JavaScript no cargan con doble clic.

## Estructura

```
index.html                 Inicio (slider)
pages/registros.html       Formulario de prospecciones
pages/login.html           Ingreso con DNI
pages/dashboard.html       Dashboard por rol
assets/js/
  config.js                URL y clave pública de Supabase
  services/                supabase.js, auth.js (login y permisos), prospecciones.js, usuarios.js (perfiles y metas)
  dashboard/               app.js (menú por rol) y views/ (resumen, prospecciones, metas, usuarios)
  pages/                   login.js, registros.js
  data/prospecciones.js    Agencias y zonas
  utils/documento.js       Reglas DNI / RUC / carnet de extranjería
supabase/
  schema.sql               Tablas, reglas automáticas y permisos (RLS)
  crear-admin.sql          Primer administrador
  functions/admin-usuarios Crear usuarios y restablecer contraseñas
docs/ROLES-Y-ACCESOS.md    Qué puede ver y hacer cada rol
```

## Agregar una pantalla al dashboard

1. Crea `assets/js/dashboard/views/mi-vista.js` con `export async function render(el, { perfil, toast, vigente }) { ... }`.
2. Impórtala en `assets/js/dashboard/app.js` y agrégala a `RUTAS` con los roles que pueden verla.
3. Si lee o escribe datos nuevos, agrega la tabla y sus permisos (RLS) en `supabase/schema.sql`.
