/* =========================================================
   PROSPECCIONES — datos en Supabase
   - Se cargan a diario desde el Excel del otro sistema (admin).
   - Cada registro es de quien tenga su USR (vista prospecciones_v
     trae el dueño y su zona). La base de datos (RLS) decide qué
     ve cada rol.
   - El supervisor solo edita: status crédito, analista y comentario.
   ========================================================= */
import { supabase } from './supabase.js';

/** Status del crédito que maneja el supervisor. Empieza VACÍO hasta que el SDV lo elige. */
export const ESTADOS_CREDITO = [
  // Operaciones sin reacción (los únicos que el SDV puede elegir)
  { valor: 'CONTACTADO',    nombre: 'Analista se contactó',       grupo: 'Operaciones sin reacción' },
  { valor: 'DOCUMENTACION', nombre: 'Se completó documentación',  grupo: 'Operaciones sin reacción' },
  { valor: 'EN_EVALUACION', nombre: 'Continúa en evaluación',     grupo: 'Operaciones sin reacción' },
  { valor: 'NO_PROCEDIO',   nombre: 'No procedió crédito',        grupo: 'Operaciones sin reacción' },
  // Anteriores: ya no se pueden elegir; solo se muestran en registros que ya los tenían
  { valor: 'REFERIDO',     nombre: 'Referido',     anterior: true },
  { valor: 'PENDIENTE',    nombre: 'Pendiente',    anterior: true },
  { valor: 'DESEMBOLSADO', nombre: 'Desembolsado', anterior: true },
  { valor: 'PERDIDO',      nombre: 'Perdido',      anterior: true },
  { valor: 'PROXIMO',      nombre: 'Próximo',      anterior: true },
];
export const esEstadoAnterior = (v) => !!ESTADOS_CREDITO.find((e) => e.valor === v)?.anterior;
/** Status que cuentan como crédito caído (no suman en "prospectados") */
export const ESTADOS_CAIDOS = ['PERDIDO', 'NO_PROCEDIO'];
export const nombreEstado = (v) => {
  const e = ESTADOS_CREDITO.find((x) => x.valor === v);
  return e ? (e.anterior ? `${e.nombre} (anterior)` : e.nombre) : '';
};

/* ---------- Alerta: C- REFERIDO por más de 24 h sin desembolso ----------
   · ULTRES (sistema) está en C- REFERIDO,
   · no tiene FECDES (fecha de desembolso),
   · el Status crédito (SDV) no es DESEMBOLSADO (status anterior), y
   · pasaron 24 horas o más desde FECREG + HORREG. */
export const HORAS_ALERTA = 24;
export const esReferido = (r) => /^C\s*-\s*REFERIDO\b/i.test(String(r.ultima_respuesta || '').trim());
/** El registro puede llegar a tener alerta (falta solo que pase el tiempo) */
export const candidatoAlerta = (r) => esReferido(r) && !r.fecha_desembolso && r.estado_credito !== 'DESEMBOLSADO' && !!r.registrado_en;
export const horasDesde = (iso) => Math.max(0, Date.now() - new Date(iso).getTime()) / 36e5;
export const conAlerta = (r) => candidatoAlerta(r) && horasDesde(r.registrado_en) >= HORAS_ALERTA;

/** Filtros que otra vista deja preparados para Prospecciones (p. ej. al hacer clic en una alerta) */
const CLAVE_FILTROS = 'sej_prospecciones_filtros';
export function prepararFiltros(filtros) {
  try { sessionStorage.setItem(CLAVE_FILTROS, JSON.stringify(filtros)); } catch { /* sin almacenamiento */ }
}
export function tomarFiltros() {
  try {
    const v = sessionStorage.getItem(CLAVE_FILTROS);
    sessionStorage.removeItem(CLAVE_FILTROS);
    return v ? JSON.parse(v) : null;
  } catch { return null; }
}

/* ---------- Fechas ---------- */
const dos = (n) => String(n).padStart(2, '0');

/** 'DD/MM/AAAA HH:MM:SS' (hora local) */
export const fechaHora = (d = new Date()) => {
  const x = d instanceof Date ? d : new Date(d);
  return `${dos(x.getDate())}/${dos(x.getMonth() + 1)}/${x.getFullYear()} ${dos(x.getHours())}:${dos(x.getMinutes())}:${dos(x.getSeconds())}`;
};

const soloFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''));

/** Fecha -> 'DD/MM/AAAA HH:MM' · si es solo fecha ('AAAA-MM-DD') -> 'DD/MM/AAAA' · '' si no hay */
export const fecha = (v) => {
  if (!v) return '';
  if (soloFecha(v)) { const [a, m, d] = v.split('-'); return `${d}/${m}/${a}`; }
  return fechaHora(new Date(v)).slice(0, 16);
};

/** 'AAAA-MM' de una fecha (hora local); '' si no hay */
export const mesDe = (v) => {
  if (!v) return '';
  if (soloFecha(v)) return v.slice(0, 7);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${dos(d.getMonth() + 1)}`;
};

/* ---------- Errores legibles ---------- */
export function mensajeError(error) {
  const m = String(error?.message || error || '');
  if (/row-level security|permission denied/i.test(m)) return 'Tu rol no tiene permiso para esta acción.';
  if (/Solo el administrador puede cargar/.test(m)) return 'Solo el administrador puede cargar prospecciones.';
  if (/usuarios_sistema_pkey/.test(m)) return 'Ese USR ya pertenece a otra persona.';
  if (/usuarios_sistema_usr_check/.test(m)) return 'USR no válido: usa letras, números, _ . - (3 a 30 caracteres, sin espacios).';
  if (/jefe_zonas_pkey/.test(m)) return 'Esa zona ya tiene un jefe zonal.';
  if (/Solo los jefes zonales pueden tener zonas/.test(m)) return 'Solo los jefes zonales pueden tener zonas asignadas.';
  if (/perfiles_zona_fkey/.test(m)) return 'No se puede eliminar la zona: tiene usuarios asignados. Cámbialos de zona primero.';
  if (/zonas_pkey/.test(m)) return 'Esa zona ya existe.';
  if (/JWT|session|token/i.test(m)) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (/fetch|network|Failed to fetch/i.test(m)) return 'No hay conexión con el servidor. Revisa tu internet.';
  return m || 'Ocurrió un error inesperado.';
}

const ok = ({ data, error }) => {
  if (error) throw new Error(mensajeError(error));
  return data;
};

const num = (v) => (v == null || v === '' ? null : Number(v));
const normalizar = (r) => ({
  ...r,
  supervisor: r.dueno_nombre || null,
  monto_evaluado: num(r.monto_evaluado),
  monto_desembolsado: num(r.monto_desembolsado),
});

/* ---------- Lectura ---------- */

/** Todas las prospecciones que el usuario puede ver (más recientes primero) */
export async function listar() {
  const filas = [];
  const paso = 1000;
  for (let desde = 0; ; desde += paso) {
    const lote = ok(await supabase.from('prospecciones_v').select('*')
      .order('registrado_en', { ascending: false }).order('id').range(desde, desde + paso - 1));
    filas.push(...lote);
    if (lote.length < paso) break;
  }
  return filas.map(normalizar);
}

/* ---------- Edición del supervisor (status, analista, comentario) ---------- */
/** cambios: { estado_credito?, analista?, comentario? }. Devuelve los campos actualizados. */
export async function editar(id, cambios) {
  const permitido = {};
  ['estado_credito', 'analista', 'comentario'].forEach((k) => {
    if (k in cambios) permitido[k] = typeof cambios[k] === 'string' ? cambios[k].trim() : cambios[k];
    if (k === 'estado_credito' && !permitido[k]) permitido[k] = null;   // vacío = sin status
  });
  const filas = ok(await supabase.from('prospecciones').update(permitido).eq('id', id)
    .select('id, estado_credito, estado_en, analista, comentario, editado_en, cambio_pendiente'));
  if (!filas.length) throw new Error('No se pudo guardar: el registro no existe o tu rol no puede editarlo.');
  return filas[0];
}

/** Solo admin */
export async function eliminar(id) {
  const filas = ok(await supabase.from('prospecciones').delete().eq('id', id).select('id'));
  if (!filas.length) throw new Error('No se pudo eliminar: el registro no existe o tu rol no lo permite.');
}

/* ---------- Carga diaria del Excel (solo admin) ---------- */
const LOTE = 500;

/**
 * Envía las filas a la base de datos en lotes.
 * simular = true: solo cuenta (vista previa), no guarda nada.
 * Devuelve { filas, nuevos, actualizados, cambios, sin_dueno, usr_sin_dueno: [] }
 */
export async function cargar(filas, archivo, { simular = false, alAvanzar } = {}) {
  const total = { filas: 0, nuevos: 0, actualizados: 0, cambios: 0, sin_dueno: 0, usr_sin_dueno: [] };
  for (let i = 0; i < filas.length; i += LOTE) {
    const r = ok(await supabase.rpc('cargar_prospecciones', {
      p_filas: filas.slice(i, i + LOTE), p_archivo: archivo, p_simular: simular,
    }));
    ['filas', 'nuevos', 'actualizados', 'cambios', 'sin_dueno'].forEach((k) => { total[k] += Number(r[k]) || 0; });
    total.usr_sin_dueno = [...new Set([...total.usr_sin_dueno, ...(r.usr_sin_dueno || [])])].sort();
    alAvanzar?.(Math.min(i + LOTE, filas.length), filas.length);
  }
  return total;
}

/** Últimas cargas (admin y gerente) */
export async function ultimasCargas(limite = 5) {
  return ok(await supabase.from('cargas').select('*').order('cargado_en', { ascending: false }).limit(limite));
}

/* ---------- Top 3 analistas (función de la base de datos) ---------- */
export async function topAsesores(aaaamm) {
  const filas = ok(await supabase.rpc('top_asesores', { p_periodo: `${aaaamm}-01` }));
  return filas.map((f) => ({ asesor: f.asesor, monto: Number(f.monto), creditos: f.creditos }));
}

/* ---------- CSV (separado por ; para Excel en español) ---------- */
export function descargarCSV(lista) {
  const columnas = [
    ['Fecha registro', (r) => fecha(r.registrado_en)], ['USR', (r) => r.usr], ['Supervisor', (r) => r.supervisor || 'USR no encontrado'],
    ['Zona', (r) => r.zona], ['Tipo doc', (r) => r.tipo_doc_cliente], ['Doc cliente', (r) => r.doc_cliente, 'texto'],
    ['Cliente', (r) => r.nombre_cliente], ['Teléfono', (r) => r.telefono, 'texto'], ['Tipo cliente', (r) => r.tipo_cliente],
    ['Monto evaluado (S/)', (r) => r.monto_evaluado, 'monto'], ['Última respuesta (sistema)', (r) => r.ultima_respuesta],
    ['Fecha última respuesta', (r) => fecha(r.fecha_ultima_respuesta)], ['Respuesta anterior', (r) => r.respuesta_anterior],
    ['Fecha desembolso', (r) => fecha(r.fecha_desembolso)], ['Monto desembolsado (S/)', (r) => r.monto_desembolsado, 'monto'],
    ['Producto', (r) => r.producto], ['Región', (r) => r.region], ['Agencia', (r) => r.agencia],
    ['Actividad', (r) => r.actividad], ['Observación (sistema)', (r) => r.observacion], ['Usuario actual (sistema)', (r) => r.usuario_actual],
    ['Status crédito (SDV)', (r) => nombreEstado(r.estado_credito)], ['Analista', (r) => r.analista], ['Comentario', (r) => r.comentario],
    ['Editado', (r) => fecha(r.editado_en)],
  ];
  const campo = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const valor = (v, tipo) => {
    if (tipo === 'texto') return v ? `="${v}"` : '""'; // conserva ceros a la izquierda en Excel
    if (tipo === 'monto') return v == null ? '' : Number(v).toFixed(2).replace('.', ',');
    return campo(v);
  };
  const filas = lista.map((r) => columnas.map(([, f, tipo]) => valor(f(r), tipo)).join(';'));
  const csv = '﻿' + [columnas.map(([n]) => campo(n)).join(';'), ...filas].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), {
    href: url, download: `prospecciones_${new Date().toISOString().slice(0, 10)}.csv`,
  });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
