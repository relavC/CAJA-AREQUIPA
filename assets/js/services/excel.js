/* =========================================================
   LECTURA DEL EXCEL DIARIO (SeguimientoClientes .xls / .xlsx / .csv)
   Usa SheetJS (se descarga solo cuando el admin carga un archivo).
   Columnas que reconoce (fila 1 = encabezados, sin importar el orden):
     USUREG FECREG HORREG DNI  (obligatorias)
     NOMCLI TELCLI TIPCLI USUACT ULTRES FEULRE OBSERV MONEVA ACTECO
     TICLDE FECDES MONDES PRODUC REGASI AGEASI USUMOD FECMOD HORMOD
   ========================================================= */
const SHEETJS = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

export const OBLIGATORIAS = ['USUREG', 'FECREG', 'HORREG', 'DNI'];
const OPCIONALES = ['NOMCLI', 'TELCLI', 'TIPCLI', 'USUACT', 'ULTRES', 'FEULRE', 'OBSERV', 'MONEVA', 'ACTECO',
  'TICLDE', 'FECDES', 'MONDES', 'PRODUC', 'REGASI', 'AGEASI', 'USUMOD', 'FECMOD', 'HORMOD'];
const FECHAS = ['FECREG', 'FEULRE', 'FECDES', 'FECMOD'];
const HORAS = ['HORREG', 'HORMOD'];
const NUMEROS = ['MONEVA', 'MONDES'];

let cargando = null;
function cargarSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  cargando ??= new Promise((resolver, rechazar) => {
    const s = Object.assign(document.createElement('script'), { src: SHEETJS, async: true });
    s.onload = () => resolver(window.XLSX);
    s.onerror = () => { cargando = null; rechazar(new Error('No se pudo cargar el lector de Excel. Revisa tu conexión.')); };
    document.head.appendChild(s);
  });
  return cargando;
}

const dos = (n) => String(n).padStart(2, '0');

/** Fecha de Excel (número de serie, Date o texto DD/MM/AAAA o AAAA-MM-DD) -> 'AAAA-MM-DD' | '' */
function aFecha(v, XLSX) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') {
    const d = XLSX.SSF.parse_date_code(v);
    return d ? `${d.y}-${dos(d.m)}-${dos(d.d)}` : '';
  }
  if (v instanceof Date) return `${v.getFullYear()}-${dos(v.getMonth() + 1)}-${dos(v.getDate())}`;
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${dos(m[2])}-${dos(m[3])}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${dos(m[2])}-${dos(m[1])}`;
  return '';
}

/** Hora ('10:46:09', '9:05', fracción de día de Excel) -> 'HH:MM:SS' | '' */
function aHora(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') {
    const seg = Math.round((v % 1) * 86400);
    return `${dos(Math.floor(seg / 3600))}:${dos(Math.floor((seg % 3600) / 60))}:${dos(seg % 60)}`;
  }
  const m = String(v).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return m ? `${dos(m[1])}:${m[2]}:${m[3] || '00'}` : '';
}

const aNumero = (v) => {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/**
 * Lee el archivo y devuelve:
 * { filas: [...para cargar_prospecciones], errores: [{ fila, motivo }], faltantes: [columnas], total }
 */
export async function leerExcel(archivo) {
  const XLSX = await cargarSheetJS();
  const datos = await archivo.arrayBuffer();
  let libro;
  if (/\.csv$/i.test(archivo.name)) {
    // CSV: se respeta la codificación (UTF-8 o la de Excel en Windows) para no dañar las tildes
    let txt;
    try { txt = new TextDecoder('utf-8', { fatal: true }).decode(datos); } catch { txt = new TextDecoder('windows-1252').decode(datos); }
    libro = XLSX.read(txt.replace(/^\uFEFF/, ''), { type: 'string', raw: true });
  } else {
    libro = XLSX.read(datos, { type: 'array' });
  }
  const hoja = libro.Sheets[libro.SheetNames[0]];
  const matriz = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: '' });
  if (!matriz.length) return { filas: [], errores: [], faltantes: OBLIGATORIAS, total: 0 };

  const cab = matriz[0].map((c) => String(c).trim().toUpperCase());
  const faltantes = OBLIGATORIAS.filter((c) => !cab.includes(c));
  if (faltantes.length) return { filas: [], errores: [], faltantes, total: matriz.length - 1 };

  const idx = Object.fromEntries([...OBLIGATORIAS, ...OPCIONALES].map((c) => [c, cab.indexOf(c)]));
  const filas = [];
  const errores = [];
  matriz.slice(1).forEach((fila, i) => {
    if (fila.every((v) => String(v).trim() === '')) return; // fila vacía
    const valor = (c) => (idx[c] >= 0 ? fila[idx[c]] : '');
    const r = {};
    [...OBLIGATORIAS, ...OPCIONALES].forEach((c) => {
      const v = valor(c);
      const k = c === 'USUREG' ? 'usr' : c.toLowerCase();
      if (FECHAS.includes(c)) r[k] = aFecha(v, XLSX);
      else if (HORAS.includes(c)) r[k] = aHora(v);
      else if (NUMEROS.includes(c)) r[k] = aNumero(v);
      else r[k] = String(v ?? '').trim();
    });
    r.usr = r.usr.replace(/\s+/g, '').toUpperCase();
    r.dni = r.dni.replace(/\s+/g, '').toUpperCase();
    // Excel pierde los ceros a la izquierda si el DNI se guardó como número
    if (/^\d{1,7}$/.test(r.dni)) r.dni = r.dni.padStart(8, '0');
    const falta = [!r.usr && 'USUREG', !r.dni && 'DNI', !r.fecreg && 'FECREG', !r.horreg && 'HORREG'].filter(Boolean);
    if (falta.length) errores.push({ fila: i + 2, motivo: `Falta ${falta.join(', ')}` });
    else filas.push(r);
  });
  return { filas, errores, faltantes: [], total: filas.length + errores.length };
}
