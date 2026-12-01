/* =========================================================
   VISTA: Usuarios (solo admin)
   - Crear usuarios (DNI + contraseña inicial, rol, zona).
   - Editar nombre, rol, zona, "ve todas las zonas" y activo.
   - Restablecer contraseña. Las contraseñas nunca se muestran:
     Supabase las guarda cifradas.
   - Los usuarios se desactivan, no se borran (se conserva el
     historial de sus prospecciones).
   ========================================================= */
import { $, $$ } from '../../utils/helpers.js';
import { esc, vacio } from '../ui.js';
import { ROLES } from '../../services/auth.js';
import { listarPerfiles, crearUsuario, actualizarPerfil, cambiarPassword } from '../../services/usuarios.js';
import { fecha } from '../../services/prospecciones.js';
import { ZONAS } from '../../data/prospecciones.js';

const MIN_PASS = 8;
const opcionesRol = (sel = '') => Object.entries(ROLES)
  .map(([v, n]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${n}</option>`).join('');
const opcionesZona = (sel = '') => `<option value="">Selecciona</option>${ZONAS
  .map((z) => `<option${z === sel ? ' selected' : ''}>${esc(z)}</option>`).join('')}`;

export async function render(el, { perfil, toast, vigente }) {
  let usuarios = await listarPerfiles();
  if (!vigente()) return;
  const f = { texto: '', rol: '', estado: 'activos' };

  el.innerHTML = `
    <section class="panel">
      <div class="panel__head">
        <div>
          <h2><i class="ri-team-line"></i> Usuarios</h2>
          <p>Cada usuario ingresa con su DNI y la contraseña que le asignes. Las contraseñas no se pueden ver: solo restablecer.</p>
        </div>
        <div class="head-actions">
          <button class="btn btn--primary btn--sm" data-nuevo><i class="ri-user-add-line"></i> Nuevo usuario</button>
        </div>
      </div>
      <div class="panel__body">
        <div class="toolbar">
          <label class="control grow"><span>Buscar</span><input type="search" data-f="texto" placeholder="DNI o nombre..." /></label>
          <label class="control"><span>Rol</span><select data-f="rol"><option value="">Todos</option>${opcionesRol()}</select></label>
          <label class="control"><span>Estado</span>
            <select data-f="estado"><option value="activos">Activos</option><option value="inactivos">Inactivos</option><option value="">Todos</option></select></label>
        </div>
      </div>
      <div class="panel__body panel__body--flush" data-tabla></div>
    </section>

    <dialog class="modal" data-modal-usuario>
      <form class="modal__box" method="dialog" novalidate data-form>
        <header class="modal__head">
          <h3 data-titulo>Nuevo usuario</h3>
          <button type="button" class="icon-btn" data-cerrar aria-label="Cerrar"><i class="ri-close-line"></i></button>
        </header>
        <div class="modal__body">
          <div class="form-grid form-grid--2">
            <label class="control"><span>DNI *</span>
              <input name="dni" required inputmode="numeric" pattern="\\d{8}" maxlength="8" autocomplete="off" placeholder="8 dígitos" /></label>
            <label class="control"><span>Nombre completo *</span>
              <input name="nombre" required maxlength="120" autocomplete="off" /></label>
            <label class="control"><span>Rol *</span><select name="rol" required>${opcionesRol('supervisor')}</select></label>
            <label class="control" data-campo-zona><span>Zona *</span><select name="zona">${opcionesZona()}</select></label>
          </div>
          <label class="check" data-campo-todas><input type="checkbox" name="ve_todas_zonas" /> El jefe puede ver <b>todas las zonas</b></label>
          <label class="check" data-campo-activo><input type="checkbox" name="activo" checked /> Usuario <b>activo</b> (puede ingresar)</label>
          <div class="form-grid form-grid--2" data-campos-pass>
            <label class="control"><span>Contraseña inicial *</span>
              <input name="password" type="password" minlength="${MIN_PASS}" autocomplete="new-password" placeholder="Mínimo ${MIN_PASS} caracteres" /></label>
            <label class="control"><span>Repite la contraseña *</span>
              <input name="password2" type="password" autocomplete="new-password" /></label>
          </div>
          <p class="alert alert--bad" data-error hidden></p>
        </div>
        <footer class="modal__foot">
          <button type="button" class="btn btn--ghost btn--sm" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primary btn--sm" data-guardar><i class="ri-save-3-line"></i> Guardar</button>
        </footer>
      </form>
    </dialog>

    <dialog class="modal modal--sm" data-modal-pass>
      <form class="modal__box" method="dialog" novalidate data-form-pass>
        <header class="modal__head">
          <h3><i class="ri-lock-password-line"></i> Restablecer contraseña</h3>
          <button type="button" class="icon-btn" data-cerrar aria-label="Cerrar"><i class="ri-close-line"></i></button>
        </header>
        <div class="modal__body">
          <p data-pass-para></p>
          <label class="control"><span>Nueva contraseña *</span>
            <input name="password" type="password" minlength="${MIN_PASS}" autocomplete="new-password" placeholder="Mínimo ${MIN_PASS} caracteres" /></label>
          <label class="control"><span>Repite la contraseña *</span>
            <input name="password2" type="password" autocomplete="new-password" /></label>
          <p class="alert alert--bad" data-error-pass hidden></p>
        </div>
        <footer class="modal__foot">
          <button type="button" class="btn btn--ghost btn--sm" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primary btn--sm" data-guardar-pass><i class="ri-save-3-line"></i> Guardar</button>
        </footer>
      </form>
    </dialog>`;

  const tabla = $('[data-tabla]', el);
  const dlg = $('[data-modal-usuario]', el);
  const form = $('[data-form]', el);
  const errorBox = $('[data-error]', el);
  const dlgPass = $('[data-modal-pass]', el);
  const formPass = $('[data-form-pass]', el);
  const errorPass = $('[data-error-pass]', el);
  let editando = null;
  let passPara = null;

  /* ---------- Tabla ---------- */
  function pintar() {
    const t = f.texto.toLowerCase();
    const lista = usuarios.filter((u) =>
      (!f.rol || u.rol === f.rol) &&
      (!f.estado || (f.estado === 'activos' ? u.activo : !u.activo)) &&
      (!t || u.dni.includes(t) || u.nombre.toLowerCase().includes(t)));
    if (!lista.length) {
      tabla.innerHTML = vacio('ri-user-search-line', 'Sin usuarios', 'Ningún usuario coincide con los filtros.');
      return;
    }
    tabla.innerHTML = `
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>DNI</th><th>Nombre</th><th>Rol</th><th>Zona</th><th>Estado</th><th>Creado</th><th class="actions-col">Acciones</th></tr></thead>
          <tbody>${lista.map((u) => `
            <tr>
              <td class="nowrap"><b>${esc(u.dni)}</b></td>
              <td>${esc(u.nombre)}${u.id === perfil.id ? ' <span class="tag tag--info">Tú</span>' : ''}</td>
              <td class="nowrap"><span class="rol-tag rol--${esc(u.rol)}">${esc(ROLES[u.rol])}</span></td>
              <td class="nowrap">${u.rol === 'jefe' && u.ve_todas_zonas ? `${esc(u.zona)} <span class="tag tag--info">ve todas</span>` : esc(u.zona || '—')}</td>
              <td>${u.activo ? '<span class="tag tag--ok">Activo</span>' : '<span class="tag tag--muted">Inactivo</span>'}</td>
              <td class="nowrap">${esc(fecha(u.creado_en).slice(0, 10))}</td>
              <td class="actions-col"><div class="actions">
                <button class="btn btn--ghost btn--xs" data-editar="${esc(u.id)}"><i class="ri-pencil-line"></i> Editar</button>
                <button class="btn btn--ghost btn--xs" data-pass="${esc(u.id)}"><i class="ri-lock-password-line"></i> Contraseña</button>
              </div></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="pager"><span>${lista.length} usuario(s)</span></div>`;
  }

  $$('[data-f]', el).forEach((c) => c.addEventListener('input', () => { f[c.dataset.f] = c.value; pintar(); }));
  tabla.addEventListener('click', (e) => {
    const ed = e.target.closest('[data-editar]');
    if (ed) return abrir(usuarios.find((u) => u.id === ed.dataset.editar));
    const ps = e.target.closest('[data-pass]');
    if (ps) return abrirPass(usuarios.find((u) => u.id === ps.dataset.pass));
  });

  /* ---------- Crear / editar ---------- */
  function ajustarCampos() {
    const rol = form.rol.value;
    const conZona = ['jefe', 'supervisor'].includes(rol);
    $('[data-campo-zona]', form).hidden = !conZona;
    form.zona.required = conZona;
    $('[data-campo-todas]', form).hidden = rol !== 'jefe';
  }
  form.rol.addEventListener('change', ajustarCampos);
  form.dni.addEventListener('input', () => { form.dni.value = form.dni.value.replace(/\D/g, '').slice(0, 8); });

  function abrir(u = null) {
    editando = u;
    form.reset();
    errorBox.hidden = true;
    $('[data-titulo]', el).textContent = u ? `Editar usuario · DNI ${u.dni}` : 'Nuevo usuario';
    form.dni.disabled = !!u;
    $('[data-campos-pass]', form).hidden = !!u;
    $('[data-campo-activo]', form).hidden = !u;
    if (u) {
      form.dni.value = u.dni;
      form.nombre.value = u.nombre;
      form.rol.value = u.rol;
      form.zona.value = u.zona || '';
      form.ve_todas_zonas.checked = !!u.ve_todas_zonas;
      form.activo.checked = !!u.activo;
    }
    // El admin no puede quitarse a sí mismo el rol ni desactivarse
    const yo = u?.id === perfil.id;
    form.rol.disabled = yo;
    form.activo.disabled = yo;
    ajustarCampos();
    dlg.showModal();
    (u ? form.nombre : form.dni).focus();
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const error = (m) => { errorBox.textContent = m; errorBox.hidden = false; };
    form.nombre.value = form.nombre.value.trim().toUpperCase();
    if (!editando && !/^\d{8}$/.test(form.dni.value)) return error('El DNI debe tener 8 números.');
    if (!form.nombre.value) return error('Ingresa el nombre completo.');
    if (form.zona.required && !form.zona.value) return error('Selecciona la zona.');
    if (!editando) {
      if (form.password.value.length < MIN_PASS) return error(`La contraseña debe tener al menos ${MIN_PASS} caracteres.`);
      if (form.password.value !== form.password2.value) return error('Las contraseñas no coinciden.');
      if (usuarios.some((u) => u.dni === form.dni.value)) return error('Ya existe un usuario con ese DNI.');
    }

    const datos = {
      nombre: form.nombre.value,
      rol: form.rol.value,
      zona: ['jefe', 'supervisor'].includes(form.rol.value) ? form.zona.value : null,
      ve_todas_zonas: form.rol.value === 'jefe' && form.ve_todas_zonas.checked,
    };
    const btn = $('[data-guardar]', el);
    btn.disabled = true;
    try {
      if (editando) {
        await actualizarPerfil(editando.id, { ...datos, activo: form.activo.checked });
        toast('Usuario actualizado.');
      } else {
        await crearUsuario({ ...datos, dni: form.dni.value, password: form.password.value });
        toast(`Usuario creado. Ingresa con DNI ${form.dni.value}.`);
      }
      usuarios = await listarPerfiles();
      dlg.close();
      pintar();
    } catch (err) {
      error(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Contraseña ---------- */
  function abrirPass(u) {
    passPara = u;
    formPass.reset();
    errorPass.hidden = true;
    $('[data-pass-para]', el).innerHTML = `Nueva contraseña para <b>${esc(u.nombre)}</b> (DNI ${esc(u.dni)}). Entrégasela de forma privada.`;
    dlgPass.showModal();
    formPass.password.focus();
  }

  formPass.addEventListener('submit', async (e) => {
    e.preventDefault();
    const error = (m) => { errorPass.textContent = m; errorPass.hidden = false; };
    if (formPass.password.value.length < MIN_PASS) return error(`La contraseña debe tener al menos ${MIN_PASS} caracteres.`);
    if (formPass.password.value !== formPass.password2.value) return error('Las contraseñas no coinciden.');
    const btn = $('[data-guardar-pass]', el);
    btn.disabled = true;
    try {
      await cambiarPassword(passPara.id, formPass.password.value);
      dlgPass.close();
      toast('Contraseña actualizada.');
    } catch (err) {
      error(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Cerrar modales ---------- */
  $$('[data-cerrar]', el).forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
  [dlg, dlgPass].forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));
  $('[data-nuevo]', el).addEventListener('click', () => abrir());

  pintar();
}
