/* =========================================================
   ORDENAR TABLAS: clic en el título de la columna
   1er clic: ascendente ▲ · 2do clic: descendente ▼
   Los valores vacíos siempre van al final.
   Uso:
     const orden = { clave: 'fecha', dir: 'desc' };
     encabezado: thOrden('fecha', 'Fecha', orden)
     lista ordenada: ordenar(lista, orden, (fila, clave) => valor)
     clic: alternarOrden(orden, 'fecha')
   ========================================================= */
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const vacio = (v) => v == null || v === '' || (typeof v === 'number' && Number.isNaN(v));

export function ordenar(lista, orden, valor) {
  if (!orden?.clave) return lista;
  const signo = orden.dir === 'desc' ? -1 : 1;
  return [...lista].sort((a, b) => {
    const x = valor(a, orden.clave);
    const y = valor(b, orden.clave);
    if (vacio(x) && vacio(y)) return 0;
    if (vacio(x)) return 1;   // vacíos al final, en cualquier dirección
    if (vacio(y)) return -1;
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * signo;
    return String(x).localeCompare(String(y), 'es', { numeric: true, sensitivity: 'base' }) * signo;
  });
}

/** Cambia el orden al hacer clic en una columna (nueva columna → ascendente) */
export function alternarOrden(orden, clave, dirInicial = 'asc') {
  if (orden.clave === clave) orden.dir = orden.dir === 'asc' ? 'desc' : 'asc';
  else { orden.clave = clave; orden.dir = dirInicial; }
}

/** <th> que se puede ordenar */
export function thOrden(clave, titulo, orden, clase = '') {
  const activo = orden.clave === clave;
  const icono = activo ? (orden.dir === 'asc' ? '▲' : '▼') : '↕';
  const aria = activo ? (orden.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  return `<th class="th-orden${activo ? ' is-activo' : ''}${clase ? ` ${clase}` : ''}" aria-sort="${aria}">
    <button type="button" data-orden="${esc(clave)}" title="Ordenar por ${esc(titulo)}">${esc(titulo)}<span class="orden-ico">${icono}</span></button></th>`;
}
