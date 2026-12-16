/* =========================================================
   VISTA: Usuarios (solo admin)
   - Crear usuarios (DNI + contraseña inicial, rol, zona).
   - Jefe zonal: varias zonas (casillas); cada zona tiene un solo jefe.
   - USR: usuarios del otro sistema de registro. Todos los roles pueden
     tenerlos (supervisor: al menos 1); cada persona puede tener varios y cada USR tiene
     un solo dueño (los registros con ese USR son de quien lo tiene).
   - Editar nombre, rol, zona (o zonas del jefe) y activo.
   - Eliminar usuarios (definitivo; no a quien tiene prospecciones).
   - Restablecer contraseña. Las contraseñas nunca se muestran:
     Supabase las guarda cifradas.
   - Los usuarios se desactivan, no se borran (se conserva el
     historial de sus prospecciones).
   ========================================================= */
import { $, $$ } from '../../utils/helpers.js';
import { esc, vacio } from '../ui.js';
import { ordenar, alternarOrden, thOrden } from '../../utils/orden.js';
import { ROLES } from '../../services/auth.js';
import { listarPerfiles, crearUsuario, actualizarPerfil, cambiarPassword, eliminarUsuario, guardarUsrs, guardarZonasJefe, normalizarUsr, FORMATO_USR } from '../../services/usuarios.js';
import { fecha } from '../../services/prospecciones.js';
import { listarZonas } from '../../services/zonas.js';

const MIN_PASS = 8;
const opcionesRol = (sel = '') => Object.entries(ROLES)
  .map(([v, n]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${n}</option>`).join('');
const opcionesZona = (zonas, sel = '') => `<option value="">Selecciona</option>${zonas
  .map((z) => `<option${z === sel ? ' selected' : ''}>${esc(z)}</option>`).join('')}`;

export async function render(el, { perfil, toast, vigente }) {
  let usuarios = await listarPerfiles();
  const zonas = await listarZonas({ recargar: true });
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
          <label class="control grow"><span>Buscar</span><input type="search" data-f="texto" placeholder="DNI, nombre o USR..." /></label>
          <label class="control"><span>Rol</span><select data-f="rol"><option value="">Todos</option>${opcionesRol()}</select></label>
          <label class="control"><span>Estado</span>
            <select data-f="estado"><option value="activos">Activos</option><option value="inactivos">Inactivos</option><option value="sinusr">Supervisores sin USR</option><option value="">Todos</option></select></label>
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
            <label class="control" data-campo-zona><span>Zona *</span><select name="zona">${opcionesZona(zonas)}</select></label>
          </div>
          <div class="control zonas-jefe" data-campo-zonas-jefe>
            <span>Zonas que ve el jefe zonal *</span>
            <div class="zonas-checks" data-zonas-checks></div>
            <small class="usr-ayuda">Cada zona tiene un solo jefe. Las marcadas en amarillo son de otro jefe: se le pasarán a este.</small>
          </div>
          <div class="control usr-campo" data-campo-usr>
            <span data-usr-titulo>Usuarios del sistema (USR) *</span>
            <div class="usr-entrada">
              <input data-usr-input maxlength="30" autocomplete="off" placeholder="Escribe un USR y presiona Enter" />
              <button type="button" class="btn btn--ghost btn--sm" data-usr-agregar><i class="ri-add-line"></i> Agregar</button>
            </div>
            <div class="usr-chips" data-usr-chips></div>
            <small class="usr-ayuda">Puede tener varios USR. Cada USR pertenece a una sola persona: sus registros serán de quien lo tenga.</small>
          </div>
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
    </dialog>

    <dialog class="modal modal--sm" data-modal-eliminar>
      <div class="modal__box">
        <header class="modal__head">
          <h3><i class="ri-user-unfollow-line"></i> Eliminar usuario</h3>
          <button type="button" class="icon-btn" data-cerrar aria-label="Cerrar"><i class="ri-close-line"></i></button>
        </header>
        <div class="modal__body" data-eliminar-texto></div>
        <footer class="modal__foot">
          <button type="button" class="btn btn--ghost btn--sm" data-cerrar>Cancelar</button>
          <button type="button" class="btn btn--danger btn--sm" data-confirmar-eliminar><i class="ri-delete-bin-line"></i> Eliminar definitivamente</button>
        </footer>
      </div>
    </dialog>`;

  const tabla = $('[data-tabla]', el);
  const dlg = $('[data-modal-usuario]', el);
  const form = $('[data-form]', el);
  const errorBox = $('[data-error]', el);
  const dlgPass = $('[data-modal-pass]', el);
  const dlgEliminar = $('[data-modal-eliminar]', el);
  let eliminando = null;
  const formPass = $('[data-form-pass]', el);
  const errorPass = $('[data-error-pass]', el);
  let editando = null;
  let passPara = null;
  let usrsForm = [];      // USR en el formulario abierto
  const jefeDeZona = () => Object.fromEntries(usuarios.filter((u) => u.rol === 'jefe').flatMap((u) => u.zonas.map((z) => [z, u])));

  function pintarZonasJefe(marcadas) {
    const dueños = jefeDeZona();
    $('[data-zonas-checks]', form).innerHTML = zonas.map((z) => {
      const otro = dueños[z] && dueños[z].id !== editando?.id ? dueños[z] : null;
      return `<label class="zona-check${otro ? ' zona-check--otro' : ''}" title="${otro ? `Hoy es de ${esc(otro.nombre)}` : ''}">
        <input type="checkbox" value="${esc(z)}"${marcadas.includes(z) ? ' checked' : ''} /> ${esc(z)}
        ${otro ? `<small>${esc(otro.nombre.split(' ')[0])}</small>` : ''}</label>`;
    }).join('');
  }
  const zonasMarcadas = () => $$('[data-zonas-checks] input:checked', form).map((i) => i.value);
  const dueñoDe = () => Object.fromEntries(usuarios.flatMap((u) => u.usrs.map((x) => [x, u])));

  /* ---------- Tabla ---------- */
  const orden = { clave: 'nombre', dir: 'asc' };
  const valorOrden = (u, clave) => {
    switch (clave) {
      case 'usr': return u.usrs[0] || null;
      case 'rol': return ROLES[u.rol];
      case 'zona': return u.zonas.join(', ') || null;
      case 'estado': return u.activo ? 'Activo' : 'Inactivo';
      case 'creado_en': return u.creado_en ? new Date(u.creado_en).getTime() : null;
      default: return u[clave];
    }
  };

  function pintar() {
    const t = f.texto.toLowerCase();
    const lista = ordenar(usuarios.filter((u) =>
      (!f.rol || u.rol === f.rol) &&
      (!f.estado
        || (f.estado === 'activos' && u.activo)
        || (f.estado === 'inactivos' && !u.activo)
        || (f.estado === 'sinusr' && u.rol === 'supervisor' && !u.usrs.length)) &&
      (!t || u.dni.includes(t) || u.nombre.toLowerCase().includes(t) || u.usrs.some((x) => x.toLowerCase().includes(t)))),
    orden, valorOrden);
    if (!lista.length) {
      tabla.innerHTML = vacio('ri-user-search-line', 'Sin usuarios', 'Ningún usuario coincide con los filtros.');
      return;
    }
    tabla.innerHTML = `
      <div class="table-wrap">
        <table class="table">
          <thead><tr>${thOrden('dni', 'DNI', orden)}${thOrden('nombre', 'Nombre', orden)}${thOrden('usr', 'USR', orden)}${thOrden('rol', 'Rol', orden)}
            ${thOrden('zona', 'Zona', orden)}${thOrden('estado', 'Estado', orden)}${thOrden('creado_en', 'Creado', orden)}<th class="actions-col">Acciones</th></tr></thead>
          <tbody>${lista.map((u) => `
            <tr>
              <td class="nowrap"><b>${esc(u.dni)}</b></td>
              <td>${esc(u.nombre)}${u.id === perfil.id ? ' <span class="tag tag--info">Tú</span>' : ''}</td>
              <td>${u.usrs.length ? `<div class="usr-lista">${u.usrs.map((x) => `<span class="usr-chip">${esc(x)}</span>`).join('')}</div>`
                : u.rol === 'supervisor' ? '<span class="tag tag--warn">Sin USR</span>'
                : '<span class="muted">—</span>'}</td>
              <td class="nowrap"><span class="rol-tag rol--${esc(u.rol)}">${esc(ROLES[u.rol])}</span></td>
              <td>${u.rol === 'jefe'
                ? (u.zonas.length ? `<div class="usr-lista">${u.zonas.map((z) => `<span class="zona-chip">${esc(z)}</span>`).join('')}</div>` : '<span class="tag tag--warn">Sin zonas</span>')
                : esc(u.zona || '—')}</td>
              <td>${u.activo ? '<span class="tag tag--ok">Activo</span>' : '<span class="tag tag--muted">Inactivo</span>'}</td>
              <td class="nowrap">${esc(fecha(u.creado_en).slice(0, 10))}</td>
              <td class="actions-col"><div class="actions">
                <button class="btn btn--ghost btn--xs" data-editar="${esc(u.id)}"><i class="ri-pencil-line"></i> Editar</button>
                <button class="btn btn--ghost btn--xs" data-pass="${esc(u.id)}"><i class="ri-lock-password-line"></i> Contraseña</button>
                ${u.id === perfil.id ? '' : `<button class="btn btn--danger btn--xs" data-eliminar="${esc(u.id)}"><i class="ri-delete-bin-line"></i> Eliminar</button>`}
              </div></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="pager"><span>${lista.length} usuario(s)</span></div>`;
  }

  $$('[data-f]', el).forEach((c) => c.addEventListener('input', () => { f[c.dataset.f] = c.value; pintar(); }));
  tabla.addEventListener('click', (e) => {
    const th = e.target.closest('[data-orden]');
    if (th) { alternarOrden(orden, th.dataset.orden, th.dataset.orden === 'creado_en' ? 'desc' : 'asc'); pintar(); return; }
    const ed = e.target.closest('[data-editar]');
    if (ed) return abrir(usuarios.find((u) => u.id === ed.dataset.editar));
    const ps = e.target.closest('[data-pass]');
    if (ps) return abrirPass(usuarios.find((u) => u.id === ps.dataset.pass));
    const del = e.target.closest('[data-eliminar]');
    if (del) return abrirEliminar(usuarios.find((u) => u.id === del.dataset.eliminar));
  });

  /* ---------- Crear / editar ---------- */
  function ajustarCampos() {
    const rol = form.rol.value;
    const conZona = rol === 'supervisor';
    $('[data-campo-zona]', form).hidden = !conZona;
    form.zona.required = conZona;
    $('[data-campo-zonas-jefe]', form).hidden = rol !== 'jefe';
    $('[data-usr-titulo]', form).textContent = `Usuarios del sistema (USR)${rol === 'supervisor' ? ' *' : ' · opcional'}`;
  }

  /* ---------- USR (etiquetas) ---------- */
  const usrInput = $('[data-usr-input]', form);
  const errorUsr = (m) => { errorBox.textContent = m; errorBox.hidden = !m; };

  function pintarUsrs() {
    const dueños = dueñoDe();
    $('[data-usr-chips]', form).innerHTML = usrsForm.length
      ? usrsForm.map((x) => {
        const otro = dueños[x] && dueños[x].id !== editando?.id ? dueños[x] : null;
        return `<span class="usr-chip${otro ? ' usr-chip--mover' : ''}" title="${otro ? `Se pasará desde ${esc(otro.nombre)}` : ''}">
          ${esc(x)}${otro ? ' <i class="ri-arrow-left-right-line"></i>' : ''}
          <button type="button" data-usr-quitar="${esc(x)}" aria-label="Quitar ${esc(x)}">×</button></span>`;
      }).join('')
      : '<span class="muted">Aún no tiene USR.</span>';
  }

  function agregarUsr() {
    const usr = normalizarUsr(usrInput.value);
    if (!usr) return;
    if (!FORMATO_USR.test(usr)) return errorUsr(`USR no válido: ${usr}. Usa letras, números, _ . - (3 a 30 caracteres, sin espacios).`);
    if (usrsForm.includes(usr)) return errorUsr(`El USR ${usr} ya está en la lista.`);
    const otro = dueñoDe()[usr];
    if (otro && otro.id !== editando?.id
        && !confirm(`El USR ${usr} pertenece a ${otro.nombre}.\n¿Pasarlo a este usuario? Sus registros pasarán con él.`)) return;
    usrsForm = [...usrsForm, usr];
    usrInput.value = '';
    errorUsr('');
    pintarUsrs();
    usrInput.focus();
  }

  $('[data-zonas-checks]', form).addEventListener('change', (e) => {
    const c = e.target;
    if (!c.checked) return;
    const otro = jefeDeZona()[c.value];
    if (otro && otro.id !== editando?.id && !confirm(`La zona ${c.value} es de ${otro.nombre}.\n¿Pasarla a este jefe zonal?`)) c.checked = false;
  });

  usrInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); agregarUsr(); } });
  usrInput.addEventListener('input', () => { usrInput.value = usrInput.value.replace(/\s+/g, '').toUpperCase(); });
  $('[data-usr-agregar]', form).addEventListener('click', agregarUsr);
  $('[data-usr-chips]', form).addEventListener('click', (e) => {
    const b = e.target.closest('[data-usr-quitar]');
    if (!b) return;
    usrsForm = usrsForm.filter((x) => x !== b.dataset.usrQuitar);
    pintarUsrs();
  });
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
      form.activo.checked = !!u.activo;
    }
    usrsForm = u ? [...u.usrs] : [];
    pintarZonasJefe(u?.rol === 'jefe' ? u.zonas : []);
    usrInput.value = '';
    pintarUsrs();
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
    if (form.rol.value === 'jefe' && !zonasMarcadas().length) return error('Marca al menos una zona para el jefe zonal.');
    if (normalizarUsr(usrInput.value)) return error('Tienes un USR escrito sin agregar: presiona Enter o "Agregar".');
    if (form.rol.value === 'supervisor' && !usrsForm.length) return error('El supervisor debe tener al menos un USR.');
    if (!editando) {
      if (form.password.value.length < MIN_PASS) return error(`La contraseña debe tener al menos ${MIN_PASS} caracteres.`);
      if (form.password.value !== form.password2.value) return error('Las contraseñas no coinciden.');
      if (usuarios.some((u) => u.dni === form.dni.value)) return error('Ya existe un usuario con ese DNI.');
    }

    const datos = {
      nombre: form.nombre.value,
      rol: form.rol.value,
      zona: form.rol.value === 'supervisor' ? form.zona.value : null,
      ve_todas_zonas: false,
    };
    const btn = $('[data-guardar]', el);
    btn.disabled = true;
    try {
      const dueños = Object.fromEntries(Object.entries(dueñoDe()).map(([k, v]) => [k, v.id]));
      if (editando) {
        await actualizarPerfil(editando.id, { ...datos, activo: form.activo.checked });
        await guardarUsrs(editando.id, usrsForm, { actuales: editando.usrs, dueños, reasignar: usrsForm });
        if (datos.rol === 'jefe') {
          const zonasDueño = Object.fromEntries(Object.entries(jefeDeZona()).map(([z, j]) => [z, j.id]));
          await guardarZonasJefe(editando.id, zonasMarcadas(), {
            actuales: editando.rol === 'jefe' ? editando.zonas : [], dueños: zonasDueño, reasignar: zonasMarcadas(),
          });
        }
        toast('Usuario actualizado.');
      } else {
        // Los USR que hoy son de otra persona (ya confirmados) se pasan al nuevo usuario
        const nuevo = await crearUsuario({ ...datos, dni: form.dni.value, password: form.password.value,
          usrs: usrsForm, reasignar: usrsForm.filter((x) => dueños[x]) });
        if (datos.rol === 'jefe' && nuevo?.id) {
          const zonasDueño = Object.fromEntries(Object.entries(jefeDeZona()).map(([z, j]) => [z, j.id]));
          await guardarZonasJefe(nuevo.id, zonasMarcadas(), { actuales: [], dueños: zonasDueño, reasignar: zonasMarcadas() });
        }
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

  /* ---------- Eliminar ---------- */
  function abrirEliminar(u) {
    eliminando = u;
    $('[data-eliminar-texto]', el).innerHTML = `
      <p>¿Eliminar definitivamente a <b>${esc(u.nombre)}</b>? <b>No se puede deshacer.</b></p>
      <ul class="modal__resumen">
        <li><span>DNI</span><b>${esc(u.dni)}</b></li>
        <li><span>Rol</span><b>${esc(ROLES[u.rol])}</b></li>
        ${u.zonas.length ? `<li><span>${u.rol === 'jefe' ? 'Zonas' : 'Zona'}</span><b>${esc(u.zonas.join(', '))}</b></li>` : ''}
        ${u.usrs.length ? `<li><span>USR</span><b>${esc(u.usrs.join(', '))}</b></li>` : ''}
      </ul>
      <p class="modal__nota"><i class="ri-information-line"></i>
        Se borran su acceso, sus metas${u.usrs.length ? ' y sus USR (quedarán libres para asignarlos a otra persona)' : ''}.
        Si tiene prospecciones registradas no se podrá eliminar: en ese caso usa <b>Editar → desactivar</b>.</p>`;
    dlgEliminar.showModal();
  }

  $('[data-confirmar-eliminar]', el).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await eliminarUsuario(eliminando.id);
      dlgEliminar.close();
      toast(`${eliminando.nombre} fue eliminado.`);
      usuarios = await listarPerfiles();
      pintar();
    } catch (err) {
      dlgEliminar.close();
      toast(err.message, 'bad');
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Cerrar modales ---------- */
  $$('[data-cerrar]', el).forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
  [dlg, dlgPass, dlgEliminar].forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));
  $('[data-nuevo]', el).addEventListener('click', () => abrir());

  pintar();
}
