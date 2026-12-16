/* =========================================================
   VISTA: Metas del mes
   - Gerente y admin: asignan metas a jefes zonales y supervisores.
   - Jefe: asigna metas a los supervisores de su zona
     (si puede ver todas las zonas, las demás son solo lectura).
   Muestra el avance de cada uno con los desembolsos del mes.
   ========================================================= */
import { $, $$ } from '../../utils/helpers.js';
import { esc, soles, pct, barra, vacio } from '../ui.js';
import { ordenar, alternarOrden, thOrden } from '../../utils/orden.js';
import * as store from '../../services/prospecciones.js';
import { listarPerfiles, listarMetas, guardarMeta } from '../../services/usuarios.js';
import { listarZonas } from '../../services/zonas.js';

const mesActual = () => store.mesDe(new Date().toISOString());

export async function render(el, { perfil, toast, vigente }) {
  const global = ['admin', 'gerente'].includes(perfil.rol);
  const [perfiles, datos, todasZonas] = await Promise.all([listarPerfiles(), store.listar(), listarZonas()]);
  const ZONAS = global ? todasZonas : perfil.zonas;  // el jefe solo sus zonas
  if (!vigente()) return;

  const activos = perfiles.filter((p) => p.activo);
  const jefes = global ? activos.filter((p) => p.rol === 'jefe') : [];
  const supervisores = activos.filter((p) => p.rol === 'supervisor');
  const puedeAsignar = (p) => global || (perfil.rol === 'jefe' && p.rol === 'supervisor' && perfil.zonas.includes(p.zona));

  let mes = mesActual();
  let zona = '';
  let metas = {};
  let pendientes = {};   // metas escritas y aún no guardadas (se conservan al ordenar)
  const orden = { clave: 'nombre', dir: 'asc' };
  const valorOrden = (p, clave) => {
    switch (clave) {
      case 'zona': return p.zonas.join(', ') || null;
      case 'meta': return metas[p.id] || null;
      case 'desembolsado': return desembolsado(p);
      case 'avance': return metas[p.id] ? desembolsado(p) / metas[p.id] : null;
      default: return p[clave];
    }
  };

  /** Desembolsado del mes (data del sistema): supervisor → registros de sus USR · jefe → sus zonas */
  function desembolsado(p) {
    return datos
      .filter((r) => r.fecha_desembolso && store.mesDe(r.fecha_desembolso) === mes
        && (p.rol === 'jefe' ? p.zonas.includes(r.zona) : r.dueno_id === p.id))
      .reduce((a, r) => a + (Number(r.monto_desembolsado) || 0), 0);
  }

  const fila = (p) => {
    const meta = metas[p.id] || 0;
    const avance = desembolsado(p);
    const editable = puedeAsignar(p);
    return `
      <tr>
        <td><b>${esc(p.nombre)}</b><small class="muted-line">DNI ${esc(p.dni)}</small></td>
        <td>${p.rol === 'jefe'
          ? (p.zonas.length ? `<div class="usr-lista">${p.zonas.map((z) => `<span class="zona-chip">${esc(z)}</span>`).join('')}</div>` : '<span class="tag tag--warn">Sin zonas</span>')
          : esc(p.zona || '—')}</td>
        <td>${editable
          ? `<div class="input-prefix input-prefix--sm"><span>S/</span><input type="number" min="0" step="0.01" inputmode="decimal"
               value="${p.id in pendientes ? esc(pendientes[p.id]) : (meta || '')}" placeholder="Sin meta" data-meta="${esc(p.id)}" data-original="${meta || ''}" /></div>`
          : `<span class="muted">${meta ? soles(meta) : 'Sin meta'}</span>`}</td>
        <td class="num">${soles(avance)}</td>
        <td><div class="cell-progress"><b>${meta ? pct(avance / meta) : '—'}</b>${barra(meta ? avance / meta : 0)}</div></td>
      </tr>`;
  };

  const tabla = (titulo, icono, lista, nota) => `
    <section class="panel">
      <div class="panel__head"><div><h2><i class="${icono}"></i> ${titulo}</h2><p>${nota}</p></div></div>
      <div class="panel__body panel__body--flush">
        ${lista.length ? `
          <div class="table-wrap">
            <table class="table table--metas">
              <thead><tr>${thOrden('nombre', 'Nombre', orden)}${thOrden('zona', 'Zona', orden)}${thOrden('meta', 'Meta del mes', orden)}
                ${thOrden('desembolsado', 'Desembolsado', orden, 'num')}${thOrden('avance', 'Avance', orden)}</tr></thead>
              <tbody>${ordenar(lista, orden, valorOrden).map(fila).join('')}</tbody>
            </table>
          </div>` : vacio('ri-user-line', 'No hay usuarios activos', 'El admin los crea en Usuarios.')}
      </div>
    </section>`;

  async function pintar() {
    metas = await listarMetas(mes);
    pendientes = {};
    if (!vigente()) return;
    dibujar();
  }

  /** Dibuja sin volver a pedir las metas (para ordenar sin perder lo escrito) */
  function dibujar() {
    const supsVisibles = supervisores.filter((p) => !zona || p.zona === zona);
    const jefesVisibles = jefes.filter((p) => !zona || p.zonas.includes(zona));

    el.innerHTML = `
      <section class="panel">
        <div class="panel__body">
          <form class="toolbar" data-metas-form>
            <label class="control"><span>Mes</span><input type="month" value="${mes}" data-mes required /></label>
            ${ZONAS.length > 1 ? `<label class="control"><span>Zona</span>
              <select data-zona><option value="">Todas</option>${ZONAS.map((z) => `<option${z === zona ? ' selected' : ''}>${esc(z)}</option>`).join('')}</select></label>` : ''}
            <button type="submit" class="btn btn--primary btn--sm" data-guardar><i class="ri-save-3-line"></i> Guardar cambios</button>
          </form>
          <p class="resumen-nota"><i class="ri-information-line"></i>
            ${global ? 'Asignas metas a jefes zonales y supervisores. Deja el campo vacío para quitar la meta.'
              : `Asignas metas a los supervisores de tus zonas (${esc(perfil.zonas.join(', ') || 'sin zonas asignadas')}). Tu meta propia la asigna el gerente o el admin.`}
            El avance usa los desembolsos de la data del sistema.
          </p>
        </div>
      </section>
      ${global ? tabla('Jefes zonales', 'ri-user-star-line', jefesVisibles, 'Meta propia de cada jefe; el avance es el desembolsado de sus zonas.') : ''}
      ${tabla('Supervisores', 'ri-team-line', supsVisibles, 'El avance es el desembolsado de las prospecciones de los USR de cada supervisor.')}`;

    $('[data-mes]', el).addEventListener('change', (e) => { if (e.target.value) { mes = e.target.value; pintar(); } });
    $('[data-zona]', el)?.addEventListener('change', (e) => { zona = e.target.value; dibujar(); });
    $('[data-metas-form]', el).addEventListener('submit', guardar);
    $$('[data-meta]', el).forEach((i) => i.addEventListener('input', () => { pendientes[i.dataset.meta] = i.value; }));
    $$('[data-orden]', el).forEach((b) => b.addEventListener('click', () => {
      const clave = b.dataset.orden;
      alternarOrden(orden, clave, ['meta', 'desembolsado', 'avance'].includes(clave) ? 'desc' : 'asc');
      dibujar();
    }));
  }

  async function guardar(e) {
    e.preventDefault();
    const cambios = $$('[data-meta]', el).filter((i) => i.value !== i.dataset.original);
    if (!cambios.length) return toast('No hay cambios para guardar.');
    const malo = cambios.find((i) => i.value !== '' && !(Number(i.value) >= 0));
    if (malo) { malo.focus(); return toast('Revisa los montos: deben ser números positivos.', 'bad'); }

    const btn = $('[data-guardar]', el);
    btn.disabled = true;
    btn.innerHTML = '<i class="ri-loader-4-line"></i> Guardando...';
    const errores = [];
    for (const input of cambios) {
      try {
        await guardarMeta(mes, input.dataset.meta, Number(input.value) || 0);
      } catch (err) {
        errores.push(err.message);
      }
    }
    if (errores.length) toast(`No se guardaron ${errores.length} meta(s): ${errores[0]}`, 'bad');
    else toast(`${cambios.length} meta(s) guardada(s).`);
    pintar();
  }

  await pintar();
}
