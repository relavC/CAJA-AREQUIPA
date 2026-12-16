/* =========================================================
   PROSPECCIONES — datos en Supabase (tabla public.prospecciones)
   La base de datos decide qué ve y qué puede cambiar cada rol
   (RLS) y llena sola: supervisor, zona, fecha de registro,
   fecha_desembolso (al pasar a Desembolsado; se borra si se
   revierte) y "editado".
   ========================================================= */
import { supabase } from './supabase.js';

/** Status del crédito (el primero es el valor por defecto al registrar) */
export const ESTADOS_CREDITO = [
  { valor: 'REFERIDO',     nombre: 'Referido' },
  { valor: 'PENDIENTE',    nombre: 'Pendiente' },
  { valor: 'DESEMBOLSADO', nombre: 'Desembolsado' },
  { valor: 'PERDIDO',      nombre: 'Perdido' },
  { valor: 'PROXIMO',      nombre: 'Próximo' },
];
export const nombreEstado = (v) => ESTADOS_CREDITO.find((e) => e.valor === v)?.nombre ?? '';

/* ---------- Fechas ---------- */
const dos = (n) => String(n).padStart(2, '0');

/** 'DD/MM/AAAA HH:MM:SS' (hora local) */
export const fechaHora = (d = new Date()) => {
  const x = d instanceof Date ? d : new Date(d);
  return `${dos(x.getDate())}/${dos(x.getMonth() + 1)}/${x.getFullYear()} ${dos(x.getHours())}:${dos(x.getMinutes())}:${dos(x.getSeconds())}`;
};

/** Fecha ISO -> 'DD/MM/AAAA HH:MM' (sin segundos) · '' si no hay fecha */
export const fecha = (iso) => (iso ? fechaHora(new Date(iso)).slice(0, 16) : '');

/** 'AAAA-MM' (hora local) de una fecha ISO; '' si no hay fecha */
export const mesDe = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${dos(d.getMonth() + 1)}`;
};

/* ---------- Errores legibles ---------- */
export function mensajeError(error) {
  const m = String(error?.message || error || '');
  if (/row-level security|permission denied/i.test(m)) return 'Tu rol no tiene permiso para esta acción.';
  if (/doc_cliente_valido/.test(m)) return 'El documento del cliente no es válido para el tipo elegido.';
  if (/dni_asesor/.test(m)) return 'El DNI_Asesor debe tener 8 números.';
  if (/supervisor válido/.test(m)) return 'Elige un supervisor válido.';
  if (/usuarios_sistema_pkey/.test(m)) return 'Ese USR ya pertenece a otra persona.';
  if (/prospecciones_zona_fkey/.test(m)) return 'No se puede eliminar la zona: tiene prospecciones registradas.';
  if (/perfiles_zona_fkey/.test(m)) return 'No se puede eliminar la zona: tiene usuarios asignados. Cámbialos de zona primero.';
  if (/zonas_pkey/.test(m)) return 'Esa zona ya existe.';
  if (/usuarios_sistema_usr_check/.test(m)) return 'USR no válido: usa letras, números, _ . - (3 a 30 caracteres, sin espacios).';
  if (/Solo los supervisores pueden tener USR/.test(m)) return 'Solo los supervisores pueden tener USR.';
  if (/JWT|session|token/i.test(m)) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (/fetch|network|Failed to fetch/i.test(m)) return 'No hay conexión con el servidor. Revisa tu internet.';
  return m || 'Ocurrió un error inesperado.';
}

const ok = ({ data, error }) => {
  if (error) throw new Error(mensajeError(error));
  return data;
};

const normalizar = (r) => ({ ...r, supervisor: r.supervisor_nombre, monto: r.monto == null ? null : Number(r.monto) });

const CAMPOS = ['dni_asesor', 'tipo_doc_cliente', 'doc_cliente', 'agencia', 'analista', 'comentario'];

function limpiar(datos) {
  const fila = Object.fromEntries(CAMPOS.map((c) => [c, String(datos[c] ?? '').trim()]));
  fila.doc_cliente = fila.doc_cliente.toUpperCase();
  fila.monto = Math.round(Number(String(datos.monto ?? '').replace(',', '.')) * 100) / 100;
  if (datos.supervisor_id) fila.supervisor_id = datos.supervisor_id;
  if (datos.estado_credito) fila.estado_credito = datos.estado_credito;
  return fila;
}

/* ---------- Lectura ---------- */

/** Todas las prospecciones que el usuario puede ver (más recientes primero) */
export async function listar() {
  const filas = [];
  const paso = 1000;
  for (let desde = 0; ; desde += paso) {
    const lote = ok(await supabase.from('prospecciones').select('*')
      .order('registrado_en', { ascending: false }).range(desde, desde + paso - 1));
    filas.push(...lote);
    if (lote.length < paso) break;
  }
  return filas.map(normalizar);
}

/* ---------- Escritura ---------- */
export async function crear(datos) {
  return normalizar(ok(await supabase.from('prospecciones').insert(limpiar(datos)).select().single()));
}

export async function actualizar(id, datos) {
  return normalizar(ok(await supabase.from('prospecciones').update(limpiar(datos)).eq('id', id).select().single()));
}

export async function cambiarEstado(id, estado) {
  return normalizar(ok(await supabase.from('prospecciones').update({ estado_credito: estado }).eq('id', id).select().single()));
}

export async function eliminar(id) {
  const filas = ok(await supabase.from('prospecciones').delete().eq('id', id).select('id'));
  if (!filas.length) throw new Error('No se pudo eliminar: el registro no existe o tu rol no lo permite.');
}

/* ---------- Top 3 asesores (función de la base de datos) ---------- */
export async function topAsesores(aaaamm) {
  const filas = ok(await supabase.rpc('top_asesores', { p_periodo: `${aaaamm}-01` }));
  return filas.map((f) => ({ dni: f.dni_asesor, monto: Number(f.monto), creditos: f.creditos }));
}

/* ---------- CSV (separado por ; para Excel en español) ---------- */
export function descargarCSV(lista) {
  const cab = ['Fecha y hora', 'Zona', 'Supervisor', 'DNI_Asesor', 'Tipo_Doc_Cliente', 'Doc_Cliente', 'Monto (S/)',
    'Status crédito', 'Fecha desembolso', 'Agencia', 'Analista', 'Comentario', 'Editado'];
  const texto = (v) => (v ? `="${v}"` : '""'); // conserva ceros a la izquierda en Excel
  const monto = (v) => (v == null ? '' : Number(v).toFixed(2).replace('.', ','));
  const campo = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const filas = lista.map((r) => [
    campo(fecha(r.registrado_en)), campo(r.zona), campo(r.supervisor), texto(r.dni_asesor), campo(r.tipo_doc_cliente),
    texto(r.doc_cliente), monto(r.monto), campo(nombreEstado(r.estado_credito)), campo(fecha(r.fecha_desembolso)),
    campo(r.agencia), campo(r.analista), campo(r.comentario), campo(fecha(r.editado_en)),
  ].join(';'));
  const csv = '﻿' + [cab.map(campo).join(';'), ...filas].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), {
    href: url, download: `prospecciones_${new Date().toISOString().slice(0, 10)}.csv`,
  });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
