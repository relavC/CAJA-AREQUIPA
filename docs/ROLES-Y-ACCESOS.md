# Roles y accesos — definición acordada

> Se implementa cuando se conecte la base de datos (Supabase). Hasta entonces el dashboard usa un acceso temporal `admin / admin`.

## Roles

Todos inician sesión con **DNI + contraseña**. Solo el **Admin** crea usuarios y restablece contraseñas (las contraseñas se guardan cifradas: nadie, ni el Admin, puede verlas).

| Acción | Supervisor | Jefe zonal | Gerente | Admin |
|---|---|---|---|---|
| Cargar el Excel diario de prospecciones | ❌ | ❌ | ❌ | ✅ |
| Ver prospecciones | Las de sus USR | Las de los supervisores de sus zonas | Todas | Todas (incluye USR no encontrado) |
| Editar Status crédito, Analista y Comentario | ✅ las suyas | ❌ | ❌ | ✅ |
| Eliminar prospecciones | ❌ | ❌ | ❌ | ✅ |
| Descargar CSV | Lo suyo | ✅ todo lo que ve | ✅ todo | ✅ todo |
| Resumen | Lo suyo | Sus zonas + su meta propia | Global + avance por jefe zonal | Global + avance por jefe zonal |
| Top 3 analistas | De sus registros | Global | Global | Global |
| Asignar meta a supervisores | ❌ | ✅ de sus zonas | ✅ | ✅ |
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
| Monto desembolsado | Suma de MONDES (sistema) con FECDES en el mes |
| Meta del mes | Supervisor: la suya · Jefe: su meta propia · Gerente/Admin: global |
| % de avance | Desembolsado ÷ Meta |
| Créditos prospectados | Registrados en el mes, sin contar *Perdido* |
| Desembolsos por mes | Últimos 6 meses |
| Top 3 analistas | Analista con más monto desembolsado (sistema) en el mes y su total |

## Base de datos

**Supabase (plan gratuito):** 500 MB de base de datos (≈ 400–500 mil registros), autenticación y permisos por rol (RLS) incluidos, PostgreSQL estándar (migrable). Pausa tras 1 semana sin uso y sin respaldos automáticos en el plan gratis → exportar CSV semanal. Escala al plan Pro cuando haga falta.

## Prospecciones desde el Excel diario (migración 03)

- **Carga (solo admin):** Prospecciones → **Cargar Excel** (`SeguimientoClientes`, .xls/.xlsx/.csv). Vista previa con nuevas, existentes, cambios y USR no encontrado; luego se confirma.
- **Clave de cada registro:** DNI + FECREG + HORREG. Un registro que ya existe **no se duplica**.
- **Registros existentes:** se actualizan solo las columnas del sistema (última respuesta, desembolso, etc.). **Status crédito, Analista y Comentario del supervisor nunca se modifican.**
- **🔔 cambió:** si en una carga cambia la *Última respuesta (sistema)*, el registro se marca hasta que el supervisor lo revise (cambie status, analista o comentario).
- **Dueño:** cada registro es de quien tenga su USR (USUREG) hoy. Si nadie lo tiene: *USR no encontrado* (solo admin y gerente). Al asignar el USR en Usuarios, los registros pasan a su dueño.
- **Analista:** el Excel no lo trae; al cargar queda **en blanco** y lo completa el supervisor (SDV).
- **Status crédito (SDV):** al cargar queda **vacío (—)** hasta que el supervisor lo elija. Recargar el Excel nunca lo cambia (tampoco Analista ni Comentario).
  Opciones (*Operaciones sin reacción*): **Analista se contactó, Se completó documentación, Continúa en evaluación, No procedió crédito** (o vacío). Referido, Pendiente, Desembolsado, Perdido y Próximo ya no se pueden elegir; si un registro ya tenía uno, se muestra como *(anterior)* hasta que el SDV lo cambie. *No procedió crédito* (y *Perdido* anterior) no cuentan como prospectados en el Resumen.
- **Tabla:** USUREG, FECREG, DNI, NOMCLI, TELCLI, ULTRES, FEULRE, MONEVA, ACTECO, FECDES, MONDES, REGASI, AGEASI + Status crédito, Analista y Comentario. **Detalle:** todas las columnas del Excel.
- **Alerta roja (⏱):** la fila se sombrea en rojo suave cuando ULTRES es **C- REFERIDO**, pasaron **más de 24 h desde FECREG + HORREG**, no tiene **FECDES** y el Status crédito (SDV) no es **DESEMBOLSADO**. Se recalcula sola cada minuto y se quita apenas llega FECDES, cambia ULTRES en la carga o el SDV marca DESEMBOLSADO. Filtro: *Mostrar → Referidos +24 h sin desembolso*.
- **Montos de Resumen y Metas:** salen del sistema (FECDES / MONDES).
- **Jefe zonal:** tiene varias zonas (Usuarios → Editar → casillas). Cada zona tiene un solo jefe. Ve las prospecciones de los supervisores de sus zonas (zona del supervisor dueño del USR).
