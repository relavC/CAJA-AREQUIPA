# Roles y accesos — definición acordada

> Se implementa cuando se conecte la base de datos (Supabase). Hasta entonces el dashboard usa un acceso temporal `admin / admin`.

## Roles

Todos inician sesión con **DNI + contraseña**. Solo el **Admin** crea usuarios y restablece contraseñas (las contraseñas se guardan cifradas: nadie, ni el Admin, puede verlas).

| Acción | Supervisor | Jefe zonal | Gerente | Admin |
|---|---|---|---|---|
| Registrar prospección (**Prospecciones → Nuevo registro**) | ✅ a su nombre | ❌ | ❌ | ✅ |
| Ver prospecciones | Solo las suyas | Su zona (o todas si el Admin lo permite) | Todas | Todas |
| Editar / eliminar prospecciones | ✅ las suyas | ❌ | ❌ | ✅ |
| Cambiar status de crédito | ✅ las suyas | ❌ | ❌ | ✅ |
| Descargar CSV | Lo suyo | ✅ todo lo que ve | ✅ todo | ✅ todo |
| Resumen | Lo suyo | Su zona + su meta propia | Global | Global |
| Top 3 asesores | De sus propios registros | Global | Global | Global |
| Asignar meta a supervisores | ❌ | ✅ de su zona | ✅ | ✅ |
| Asignar meta a jefes | ❌ | ❌ | ✅ | ✅ |
| Vista **Usuarios** | ❌ | ❌ | ❌ | ✅ |
| Zonas, agencias, permisos | ❌ | ❌ | ❌ | ✅ |

## Reglas

- **Usuarios (Admin):** DNI, nombre, rol, zona, activo/inactivo. Jefe: casilla *“Puede ver todas las zonas”*. Los usuarios se **desactivan**, no se borran.
- **Supervisor:** al registrar, su nombre se llena solo con su usuario (no lo elige).
- **USR (usuarios del otro sistema de registro):** todos los roles pueden tener uno o varios USR (ej. KCESPEDESV y SJ_LSAAVED); para el **supervisor es obligatorio al menos 1**, para jefe, gerente y admin es opcional. Al cambiar el rol de alguien conserva sus USR. Cada USR pertenece a una sola persona. Los registros cargados con un USR son de **quien tenga ese USR en ese momento**: si el admin lo pasa a otra persona, ella ve todo su historial. Formato: letras, números, `_ . -`, 3 a 30 caracteres, sin espacios, en MAYÚSCULAS. Lo asigna solo el admin; cada uno ve los suyos, el jefe además los de los supervisores de su zona; gerente y admin ven todos.
- **Zonas:** las administra el admin en **Dashboard → Zonas** (agregar y eliminar). Una zona con usuarios o prospecciones no se puede eliminar. Iniciales: AREQUIPA I, AREQUIPA II, AYACUCHO, CENTRO, ORIENTE, CAJAMARCA, CUSCO, PUERTO MALDONADO, ICA, JULIACA, TACNA, LIMA.
- **Metas (por mes):** del supervisor → jefe de su zona, gerente o admin. Del jefe → meta propia, la asigna gerente o admin.
- **fecha_desembolso:** se guarda sola al pasar a *Desembolsado*; si el status se revierte, se borra. Define el mes del desembolso.

## Resumen

| Indicador | Cálculo |
|---|---|
| Monto desembolsado | Suma de montos *Desembolsado* con fecha_desembolso en el mes |
| Meta del mes | Supervisor: la suya · Jefe: su meta propia · Gerente/Admin: global |
| % de avance | Desembolsado ÷ Meta |
| Créditos prospectados | Registrados en el mes, sin contar *Perdido* |
| Desembolsos por mes | Últimos 6 meses |
| Top 3 asesores | DNI_Asesor con más monto desembolsado en el mes y su total |

## Base de datos

**Supabase (plan gratuito):** 500 MB de base de datos (≈ 400–500 mil registros), autenticación y permisos por rol (RLS) incluidos, PostgreSQL estándar (migrable). Pausa tras 1 semana sin uso y sin respaldos automáticos en el plan gratis → exportar CSV semanal. Escala al plan Pro cuando haga falta.
