# SEJ Partners — Portal interno + Dashboard de créditos

> **Estado actual (sin base de datos todavía)**
> - Página principal: solo el slider. Menú: Inicio · Registros · Dashboard.
> - **Registros** (`pages/registros.html`): formulario de prospecciones (SDV, DNI_Asesor, documento del cliente DNI/RUC/CE, monto S/, agencia, analista, comentario; fecha y hora automática). Listas en `assets/js/data/prospecciones.js` (supervisores, agencias, zonas).
> - Dashboard (acceso temporal **admin / admin**):
>   - **Resumen**: monto desembolsado, meta del mes, % de avance, créditos prospectados, desembolsos por mes y top 3 asesores (datos reales).
>   - **Prospecciones**: tabla con status por horas, status de crédito editable, fecha_desembolso automática, búsqueda, filtros, nuevo/editar/eliminar y CSV.
> - Datos en `assets/js/services/prospecciones.js` (hoy en el navegador; ahí se conectará la base de datos).
> - Roles y accesos acordados: `docs/ROLES-Y-ACCESOS.md`. La versión anterior con Supabase quedó en `assets/js/dashboard/app.supabase.js`.


Portal interno (landing) para supervisores y jefatura, con login y dashboard conectado a **Supabase**.

## Primeros pasos

1. Sigue **GUIA-SUPABASE.md** (crear proyecto, tablas, usuario admin, función de usuarios).
2. Coloca tu URL y anon key en `assets/js/config.js`.
3. En VS Code: clic derecho en `index.html` → **Open with Live Server** (los módulos JS necesitan un servidor).

## Estructura

```
crm-web/
├── index.html                    # Portal (landing)
├── pages/
│   ├── login.html                # Inicio de sesión
│   └── dashboard.html            # Dashboard (menú según rol)
├── supabase/
│   ├── schema.sql                # Tablas, seguridad por rol (RLS), carga del Excel, datos iniciales
│   └── functions/admin-usuarios/ # Edge Function: crear/editar/eliminar usuarios
├── GUIA-SUPABASE.md
└── assets/
    ├── img/                      # Logos
    ├── css/                      # base/, layout/, components/, pages/ (main.css los importa)
    └── js/
        ├── config.js             # URL y llave de Supabase
        ├── main.js               # Módulos del portal
        ├── services/             # supabase.js, auth.js, api.js (todas las consultas)
        ├── core/                 # excel.js (lee hoja SEJ / descarga reporte), calculos.js (Resumen 1 y 2)
        ├── dashboard/            # app.js (rutas y menú), ui.js, views/ (una pantalla por archivo)
        ├── pages/login.js
        ├── modules/              # header, slider, tabs, simulador... (portal)
        ├── data/products.js      # Productos Caja Arequipa
        └── utils/helpers.js
```

## Pantallas del dashboard

| Pantalla | Roles | Qué hace |
|---|---|---|
| Resumen | Todos | Admin/Jefe: avance por región (Resumen 2), por supervisor y por región/agencia (Resumen 1). Supervisor: su avance vs meta. Descarga Excel. |
| Detalle de créditos | Todos | Tabla con búsqueda y filtros; exporta a Excel. |
| Cargar Excel | Admin | Lee la hoja SEJ y reemplaza la data del mes. |
| Metas del mes | Admin | Cuota por región y meta por supervisor. |
| Agencias y regiones | Admin | Agencia → región del cuadro y orden de regiones. |
| Feriados | Admin | Días que no cuentan como útiles. |
| Usuarios | Admin | Crear usuarios, rol, código asesor, contraseña. |

## Agregar una pantalla nueva (ej. gráficos)

1. Crea `assets/js/dashboard/views/graficos.js` con `export async function render(ctx) { ... }`.
2. Impórtala en `assets/js/dashboard/app.js` y agrégala a `RUTAS` con los roles que pueden verla.
3. Usa `await ctx.datos.mes()` para obtener `{ creditos, config }` del mes elegido.
