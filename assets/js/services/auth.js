/* =========================================================
   AUTENTICACIÓN: login con DNI, logout y perfil del usuario
   ========================================================= */
import { supabase } from './supabase.js';
import { DOMINIO_USUARIOS } from '../config.js';

export const ROLES = {
  admin: 'Administrador',
  gerente: 'Gerente',
  jefe: 'Jefe zonal',
  supervisor: 'Supervisor',
};

/** "12345678" -> "12345678@sejpartners.pe" */
export const dniAEmail = (dni) => `${String(dni).trim()}@${DOMINIO_USUARIOS}`;

export async function iniciarSesion(dni, password) {
  const { error } = await supabase.auth.signInWithPassword({ email: dniAEmail(dni), password });
  if (error) {
    if (/invalid login credentials/i.test(error.message)) throw new Error('DNI o contraseña incorrectos.');
    if (/fetch|network/i.test(error.message)) throw new Error('No hay conexión con el servidor. Revisa tu internet.');
    throw new Error(error.message);
  }
  const perfil = await obtenerPerfil();
  if (!perfil) {
    await supabase.auth.signOut();
    throw new Error('Tu usuario no tiene un perfil activo. Contacta al administrador.');
  }
  return perfil;
}

export async function cerrarSesion() {
  await supabase.auth.signOut();
}

/** Perfil del usuario conectado ({ id, dni, nombre, rol, zona, zonas, usrs }) o null.
 *  zonas: zonas asignadas al jefe zonal · usrs: sus USR del otro sistema */
export async function obtenerPerfil() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const { data, error } = await supabase
    .from('perfiles')
    .select('id, dni, nombre, rol, zona, ve_todas_zonas, activo')
    .eq('id', session.user.id)
    .maybeSingle();
  if (error || !data || !data.activo) return null;
  const [zonas, usrs] = await Promise.all([
    data.rol === 'jefe'
      ? supabase.from('jefe_zonas').select('zona').eq('jefe_id', data.id).order('zona').then((r) => (r.data || []).map((z) => z.zona))
      : Promise.resolve(data.zona ? [data.zona] : []),
    supabase.from('usuarios_sistema').select('usr').eq('perfil_id', data.id).order('usr').then((r) => (r.data || []).map((u) => u.usr)),
  ]);
  return { ...data, zonas, usrs };
}

/** Protege una página: si no hay sesión válida, manda al login (y vuelve después) */
export async function requerirSesion(rutaLogin = 'login.html') {
  const perfil = await obtenerPerfil();
  if (!perfil) {
    const volver = encodeURIComponent(location.pathname.split('/').pop() + location.hash);
    window.location.replace(`${rutaLogin}?volver=${volver}`);
    return null;
  }
  return perfil;
}

/* ---------- Permisos (la base de datos los vuelve a validar) ---------- */
export const puede = {
  // Status crédito, analista y comentario: supervisor (sus USR) y admin
  editarProspecciones: (p) => ['admin', 'supervisor'].includes(p?.rol),
  cargarExcel: (p) => p?.rol === 'admin',
  eliminarProspecciones: (p) => p?.rol === 'admin',
  verMetas: (p) => ['admin', 'gerente', 'jefe'].includes(p?.rol),
  verUsuarios: (p) => p?.rol === 'admin',
  verGlobal: (p) => ['admin', 'gerente'].includes(p?.rol),
  filtrarZona: (p) => ['admin', 'gerente'].includes(p?.rol) || (p?.rol === 'jefe' && (p.zonas?.length || 0) > 1),
};
