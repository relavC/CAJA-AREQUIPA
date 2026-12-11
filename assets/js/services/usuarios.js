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

/* ---------- USR (usuarios del otro sistema de registro) ---------- */
/** Formato: letras, números, _ . - (3 a 30), sin espacios. Se guarda en MAYÚSCULAS. */
export const FORMATO_USR = /^[A-Z0-9_.-]{3,30}$/;
export const normalizarUsr = (v) => String(v ?? '').replace(/\s+/g, '').toUpperCase();

/** USR visibles para el usuario conectado: [{ usr, perfil_id }] */
export async function listarUsrs() {
  return ok(await supabase.from('usuarios_sistema').select('usr, perfil_id').order('usr'));
}

/**
 * Deja a la persona exactamente con esta lista de USR (solo admin).
 * - Agrega los nuevos y quita los que ya no están.
 * - Si un USR pertenece a otra persona, solo se pasa si "reasignar" lo incluye;
 *   si no, se avisa quién es el dueño actual.
 */
export async function guardarUsrs(perfilId, lista, { actuales = [], dueños = {}, reasignar = [] } = {}) {
  const nuevos = lista.filter((u) => !actuales.includes(u));
  const quitados = actuales.filter((u) => !lista.includes(u));
  for (const usr of nuevos) {
    if (dueños[usr] && dueños[usr] !== perfilId) {
      if (!reasignar.includes(usr)) throw new Error(`El USR ${usr} ya pertenece a otra persona.`);
      ok(await supabase.from('usuarios_sistema').update({ perfil_id: perfilId }).eq('usr', usr));
    } else {
      ok(await supabase.from('usuarios_sistema').insert({ usr, perfil_id: perfilId }));
    }
  }
  if (quitados.length) ok(await supabase.from('usuarios_sistema').delete().eq('perfil_id', perfilId).in('usr', quitados));
}

/* ---------- Perfiles ---------- */
/** Perfiles visibles, cada uno con su lista de USR (usrs: []) */
export async function listarPerfiles() {
  const [perfiles, usrs] = await Promise.all([
    supabase.from('perfiles').select('id, dni, nombre, rol, zona, ve_todas_zonas, activo, creado_en')
      .order('rol').order('nombre').then(ok),
    listarUsrs(),
  ]);
  return perfiles.map((p) => ({ ...p, usrs: usrs.filter((u) => u.perfil_id === p.id).map((u) => u.usr) }));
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

export const crearUsuario = ({ dni, password, nombre, rol, zona, ve_todas_zonas, usrs = [], reasignar = [] }) =>
  funcionUsuarios({
    accion: 'crear',
    dni: String(dni).trim(),
    password,
    nombre: String(nombre).trim().toUpperCase(),
    rol,
    zona: ['jefe', 'supervisor'].includes(rol) ? zona : null,
    ve_todas_zonas: rol === 'jefe' ? !!ve_todas_zonas : false,
    usrs: rol === 'supervisor' ? usrs.map(normalizarUsr) : [],
    reasignar: rol === 'supervisor' ? reasignar.map(normalizarUsr) : [],
  });

export const cambiarPassword = (id, password) => funcionUsuarios({ accion: 'password', id, password });

/** Elimina definitivamente al usuario (solo si no tiene prospecciones) */
export const eliminarUsuario = (id) => funcionUsuarios({ accion: 'eliminar', id });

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
