/* =========================================================
   VISTA: Zonas (solo admin)
   - Agregar zonas nuevas.
   - Eliminar zonas que no estén en uso (sin usuarios ni
     prospecciones; la base de datos lo asegura).
   ========================================================= */
import { $, $$ } from '../../utils/helpers.js';
import { esc, vacio } from '../ui.js';
import { ordenar, alternarOrden, thOrden } from '../../utils/orden.js';
import { listarZonas, crearZona, eliminarZona, usuariosPorZona, normalizarZona } from '../../services/zonas.js';
import { listarJefeZonas, listarPerfiles } from '../../services/usuarios.js';

export async function render(el, { toast, vigente }) {
  let [zonas, uso] = await Promise.all([listarZonas({ recargar: true }), usuariosPorZona()]);
  let jefeDe = await jefesPorZona();
  if (!vigente()) return;
  let borrando = null;

  el.innerHTML = `
    <section class="panel">
      <div class="panel__head">
        <div>
          <h2><i class="ri-map-pin-2-line"></i> Zonas</h2>
          <p>Las zonas se usan al crear supervisores, se asignan a los jefes zonales (en Usuarios) y sirven para filtrar prospecciones y metas.</p>
        </div>
      </div>
      <div class="panel__body">
        <form class="toolbar" data-form-zona novalidate>
          <label class="control grow"><span>Nueva zona</span>
            <input name="nombre" maxlength="40" autocomplete="off" placeholder="Ej. PIURA" /></label>
          <button type="submit" class="btn btn--primary btn--sm" data-agregar><i class="ri-add-line"></i> Agregar zona</button>
        </form>
      </div>
      <div class="panel__body panel__body--flush" data-tabla></div>
    </section>

    <dialog class="modal modal--sm" data-modal-eliminar>
      <div class="modal__box">
        <header class="modal__head">
          <h3><i class="ri-delete-bin-line"></i> Eliminar zona</h3>
          <button type="button" class="icon-btn" data-cerrar aria-label="Cerrar"><i class="ri-close-line"></i></button>
        </header>
        <div class="modal__body" data-eliminar-texto></div>
        <footer class="modal__foot">
          <button type="button" class="btn btn--ghost btn--sm" data-cerrar>Cancelar</button>
          <button type="button" class="btn btn--danger btn--sm" data-confirmar><i class="ri-delete-bin-line"></i> Eliminar</button>
        </footer>
      </div>
    </dialog>`;

  const tabla = $('[data-tabla]', el);
  const form = $('[data-form-zona]', el);
  const dlg = $('[data-modal-eliminar]', el);

  const orden = { clave: 'orden', dir: 'asc' };   // orden original de las zonas
  const valorOrden = (z, clave) => (clave === 'orden' ? zonas.indexOf(z)
    : clave === 'zona' ? z : clave === 'jefe' ? (jefeDe[z] || null) : (uso[z] || 0));

  function pintar() {
    if (!zonas.length) {
      tabla.innerHTML = vacio('ri-map-pin-line', 'No hay zonas', 'Agrega la primera zona arriba.');
      return;
    }
    tabla.innerHTML = `
      <div class="table-wrap">
        <table class="table">
          <thead><tr>${thOrden('orden', '#', orden)}${thOrden('zona', 'Zona', orden)}${thOrden('jefe', 'Jefe zonal', orden)}
            ${thOrden('supervisores', 'Supervisores', orden, 'num')}<th class="actions-col">Acciones</th></tr></thead>
          <tbody>${ordenar(zonas, orden, valorOrden).map((z) => `
            <tr>
              <td class="muted">${zonas.indexOf(z) + 1}</td>
              <td><b>${esc(z)}</b></td>
              <td>${jefeDe[z] ? esc(jefeDe[z]) : '<span class="tag tag--warn">Sin jefe</span>'}</td>
              <td class="num">${uso[z] || 0}</td>
              <td class="actions-col"><div class="actions">
                <button class="btn btn--danger btn--xs" data-eliminar="${esc(z)}"><i class="ri-delete-bin-line"></i> Eliminar</button>
              </div></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="pager"><span>${zonas.length} zona(s)</span></div>`;
  }

  async function recargar() {
    [zonas, uso, jefeDe] = await Promise.all([listarZonas({ recargar: true }), usuariosPorZona(), jefesPorZona()]);
    pintar();
  }

  /* ---------- Agregar ---------- */
  form.nombre.addEventListener('input', () => {
    const v = form.nombre.value.toUpperCase();
    if (v !== form.nombre.value) form.nombre.value = v;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nombre = normalizarZona(form.nombre.value);
    if (!nombre) { form.nombre.focus(); return toast('Escribe el nombre de la zona.', 'bad'); }
    if (zonas.includes(nombre)) return toast(`La zona ${nombre} ya existe.`, 'bad');
    const btn = $('[data-agregar]', el);
    btn.disabled = true;
    try {
      await crearZona(nombre);
      form.reset();
      toast(`Zona ${nombre} agregada.`);
      await recargar();
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Eliminar ---------- */
  tabla.addEventListener('click', (e) => {
    const th = e.target.closest('[data-orden]');
    if (th) { alternarOrden(orden, th.dataset.orden, th.dataset.orden === 'supervisores' ? 'desc' : 'asc'); pintar(); return; }
    const b = e.target.closest('[data-eliminar]');
    if (!b) return;
    borrando = b.dataset.eliminar;
    const n = uso[borrando] || 0;
    $('[data-eliminar-texto]', el).innerHTML = n
      ? `<p>La zona <b>${esc(borrando)}</b> tiene <b>${n} usuario(s)</b> asignado(s), así que no se puede eliminar.</p>
         <p class="modal__nota">Primero cámbialos de zona en <b>Usuarios → Editar</b> (o elimínalos), y vuelve a intentarlo.</p>`
      : `<p>¿Eliminar la zona <b>${esc(borrando)}</b>?</p>
         <p class="modal__nota">Si tiene prospecciones registradas, el sistema no dejará eliminarla para conservar el historial.</p>`;
    $('[data-confirmar]', el).hidden = n > 0;
    dlg.showModal();
  });

  $('[data-confirmar]', el).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await eliminarZona(borrando);
      dlg.close();
      toast(`Zona ${borrando} eliminada.`);
      await recargar();
    } catch (err) {
      dlg.close();
      toast(err.message, 'bad');
    } finally {
      btn.disabled = false;
    }
  });

  $$('[data-cerrar]', el).forEach((b) => b.addEventListener('click', () => dlg.close()));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });

  pintar();
}

/** { ZONA: 'NOMBRE DEL JEFE' } */
async function jefesPorZona() {
  const [jz, perfiles] = await Promise.all([listarJefeZonas(), listarPerfiles()]);
  const nombre = Object.fromEntries(perfiles.map((p) => [p.id, p.nombre]));
  return Object.fromEntries(jz.map((z) => [z.zona, nombre[z.jefe_id] || '—']));
}
