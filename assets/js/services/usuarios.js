/* =========================================================
   USUARIOS (perfiles) y METAS — Supabase
   - Leer perfiles: cada rol ve lo que la base de datos le permite.
   - Crear usuarios y cambiar contraseñas: Edge Function
     "admin-usuarios" (usa la llave secreta en el servidor).
   ========================================================= */
import { supabase } from './supabase.js';
import { mensajeError } from './prospecciones.js';

const ok = ({ data, error }) => {
  if (error) throw new Error(mensajeError(error));
  return data;
};

/* ---------- Perfiles ---------- */
export async function listarPerfiles() {
  return ok(await supabase.from('perfiles')
    .select('id, dni, nombre, rol, zona, ve_todas_zonas, activo, creado_en')
    .order('rol').order('nombre'));
}

/** Supervisores activos (para el desplegable del admin al registrar) */
export async function listarSupervisores() {
  return ok(await supabase.from('perfiles').select('id, nombre, zona')
    .eq('rol', 'supervisor').eq('activo', true).order('nombre'));
}

export async function actualizarPerfil(id, cambios) {
  const filas = ok(await supabase.from('perfiles').update(cambios).eq('id', id).select('id'));
  if (!filas.length) throw new Error('No se pudo actualizar el usuario.');
}

/** Llama a la Edge Function admin-usuarios */
async function funcionUsuarios(body) {
  const { data, error } = await supabase.functions.invoke('admin-usuarios', { body });
  if (error) {
    let mensaje = error.message;
    try {
      const detalle = await error.context.json();
      if (detalle?.error) mensaje = detalle.error;
    } catch { /* sin detalle */ }
    if (/Failed to send|not found|404/i.test(mensaje)) {
      mensaje = 'No se pudo conectar con la función "admin-usuarios". Revisa en Supabase → Edge Functions que esté publicada '
        + 'con ese nombre exacto y con "Verify JWT" desactivado (ver GUIA-SUPABASE.md, paso 4).';
    }
    throw new Error(mensaje);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export const crearUsuario = ({ dni, password, nombre, rol, zona, ve_todas_zonas }) =>
  funcionUsuarios({
    accion: 'crear',
    dni: String(dni).trim(),
    password,
    nombre: String(nombre).trim().toUpperCase(),
    rol,
    zona: ['jefe', 'supervisor'].includes(rol) ? zona : null,
    ve_todas_zonas: rol === 'jefe' ? !!ve_todas_zonas : false,
  });

export const cambiarPassword = (id, password) => funcionUsuarios({ accion: 'password', id, password });

/* ---------- Metas (por mes) ---------- */
export async function listarMetas(aaaamm) {
  const filas = ok(await supabase.from('metas').select('usuario_id, monto').eq('periodo', `${aaaamm}-01`));
  return Object.fromEntries(filas.map((m) => [m.usuario_id, Number(m.monto)]));
}

export async function guardarMeta(aaaamm, usuarioId, monto) {
  if (!(monto > 0)) {
    ok(await supabase.from('metas').delete().eq('periodo', `${aaaamm}-01`).eq('usuario_id', usuarioId));
    return;
  }
  ok(await supabase.from('metas').upsert(
    { periodo: `${aaaamm}-01`, usuario_id: usuarioId, monto: Math.round(monto * 100) / 100 },
    { onConflict: 'periodo,usuario_id' },
  ));
}
