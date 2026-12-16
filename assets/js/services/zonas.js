/* =========================================================
   ZONAS — Supabase (tabla public.zonas)
   Todos los usuarios con sesión las leen; solo el admin
   agrega o elimina (lo asegura la base de datos con RLS).
   ========================================================= */
import { supabase } from './supabase.js';
import { mensajeError } from './prospecciones.js';

const ok = ({ data, error }) => {
  if (error) throw new Error(mensajeError(error));
  return data;
};

/** Nombre limpio: MAYÚSCULAS, sin espacios dobles */
export const normalizarZona = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toUpperCase();

let cache = null;

/** Nombres de las zonas en su orden (se guarda en memoria mientras la página está abierta) */
export async function listarZonas({ recargar = false } = {}) {
  if (!cache || recargar) {
    cache = ok(await supabase.from('zonas').select('nombre, orden').order('orden').order('nombre'));
  }
  return cache.map((z) => z.nombre);
}

export async function crearZona(nombre) {
  const z = normalizarZona(nombre);
  if (z.length < 2 || z.length > 40) throw new Error('El nombre de la zona debe tener entre 2 y 40 caracteres.');
  const actuales = await listarZonas({ recargar: true });
  if (actuales.includes(z)) throw new Error(`La zona ${z} ya existe.`);
  const orden = (cache.reduce((m, x) => Math.max(m, x.orden || 0), 0)) + 1;
  ok(await supabase.from('zonas').insert({ nombre: z, orden }));
  cache = null;
  return z;
}

/** Cuántos usuarios tiene cada zona: { ZONA: n } */
export async function usuariosPorZona() {
  const perfiles = ok(await supabase.from('perfiles').select('zona').not('zona', 'is', null));
  const uso = {};
  perfiles.forEach((p) => { uso[p.zona] = (uso[p.zona] || 0) + 1; });
  return uso;
}

/** Elimina la zona. La base de datos no deja borrar una zona con usuarios o prospecciones. */
export async function eliminarZona(nombre) {
  const filas = ok(await supabase.from('zonas').delete().eq('nombre', nombre).select('nombre'));
  if (!filas.length) throw new Error('No se pudo eliminar la zona.');
  cache = null;
}
