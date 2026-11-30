/* =========================================================
   VISTA: Registros de prospecciones (CRUD)
   Tabla con búsqueda y filtros; acciones a la derecha:
   editar y eliminar. Botón para crear un registro nuevo.
   ========================================================= */
import { $, $$ } from '../../utils/helpers.js';
import { esc, toast, vacio } from '../ui.js';
import { SUPERVISORES, AGENCIAS } from '../../data/prospecciones.js';
import * as store from '../../services/prospecciones.js';
import { conectarDocumento, aplicarTipoDoc, opcionesTipoDoc, errorDoc, TIPOS_DOC } from '../../utils/documento.js';

const fmtSoles = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "DNI 12345678" / "RUC 20123456789" / "CE 001234567" con etiqueta del tipo */
const docCliente = (r) => (r.doc_cliente
  ? `<span class="doc-tipo">${esc(r.tipo_doc_cliente || 'DNI')}</span>${esc(r.doc_cliente)}`
  : '—');
const soles = (v) => (v == null || v === '' ? '—' : `S/ ${fmtSoles.format(Number(v))}`);

const POR_PAGINA = 15;

/** Desplegable de status del crédito (con color según el valor) */
const fechaDesembolso = (r) =>
  r.fecha_desembolso ? esc(store.sinSegundos(r.fecha_desembolso)) : '<span class="muted">—</span>';

const selectEstado = (r) => `
  <select class="estado-select estado--${esc(r.estado_credito)}" data-estado="${esc(r.id)}" aria-label="Status del crédito"
    ${r.estado_en ? `title="Último cambio: ${esc(store.sinSegundos(r.estado_en))}"` : ''}>
    ${store.ESTADOS_CREDITO.map((e) => `<option value="${e.valor}"${e.valor === r.estado_credito ? ' selected' : ''}>${e.nombre}</option>`).join('')}
  </select>`;

/* ---------- Status: tiempo desde el registro ----------
   Verde: 0 a menos de 12 h · Amarillo: 12 a menos de 24 h · Rojo: 24 h o más */
const LIMITE_VERDE = 12;
const LIMITE_AMARILLO = 24;

/** Fecha de registro en ISO (usa registrado_en; si falta, lee 'DD/MM/AAAA HH:MM:SS') */
function isoRegistro(r) {
  if (r.registrado_en) return r.registrado_en;
  const m = String(r.fecha_hora || '').match(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):?(\d{2})?/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0)).toISOString() : '';
}

function status(iso) {
  const ms = iso ? Date.now() - new Date(iso).getTime() : NaN;
  if (Number.isNaN(ms)) return '<span class="status status--na">—</span>';
  const horas = Math.max(0, ms) / 36e5;
  const clase = horas < LIMITE_VERDE ? 'ok' : horas < LIMITE_AMARILLO ? 'warn' : 'bad';
  const texto = horas < 1 ? '< 1 h' : `${Math.floor(horas)} h`;
  const icono = clase === 'ok' ? 'ri-checkbox-circle-fill' : clase === 'warn' ? 'ri-error-warning-fill' : 'ri-alarm-warning-fill';
  return `<span class="status status--${clase}" title="Han pasado ${horas.toFixed(1)} horas desde el registro"><i class="${icono}"></i>${texto}</span>`;
}

const opciones = (lista, sel = '') =>
  lista.map((v) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');

export function render(el) {
  const f = { texto: '', supervisor: '', agencia: '', estado: '', pagina: 1 };

  el.innerHTML = `
    <section class="panel">
      <div class="panel__head">
        <div>
          <h2><i class="ri-file-list-3-line"></i> Registros de prospecciones</h2>
          <p>Por ahora se guardan en este navegador, hasta conectar la base de datos.</p>
        </div>
        <div class="head-actions">
          <button class="btn btn--ghost btn--sm" data-csv><i class="ri-download-2-line"></i> Descargar CSV</button>
          <button class="btn btn--primary btn--sm" data-nuevo><i class="ri-add-line"></i> Nuevo registro</button>
        </div>
      </div>
      <div class="panel__body">
        <div class="toolbar">
          <label class="control grow"><span>Buscar</span>
            <input type="search" data-f="texto" placeholder="DNI asesor, documento del cliente, analista..." /></label>
          <label class="control"><span>Supervisor</span>
            <select data-f="supervisor"><option value="">Todos</option>${opciones(SUPERVISORES)}</select></label>
          <label class="control"><span>Agencia</span>
            <select data-f="agencia"><option value="">Todas</option>${opciones(AGENCIAS)}</select></label>
          <label class="control"><span>Status crédito</span>
            <select data-f="estado"><option value="">Todos</option>${store.ESTADOS_CREDITO.map((e) => `<option value="${e.valor}">${e.nombre}</option>`).join('')}</select></label>
        </div>
        <div class="status-legend">
          <span>Status (tiempo desde el registro):</span>
          <span class="status status--ok"><i class="ri-checkbox-circle-fill"></i>0 a 12 h</span>
          <span class="status status--warn"><i class="ri-error-warning-fill"></i>12 a 24 h</span>
          <span class="status status--bad"><i class="ri-alarm-warning-fill"></i>Más de 24 h</span>
        </div>
      </div>
      <div class="panel__body panel__body--flush" data-tabla></div>
    </section>

    <dialog class="modal" data-modal-form>
      <form class="modal__box" method="dialog" novalidate data-form>
        <header class="modal__head">
          <h3 data-form-titulo>Editar registro</h3>
          <button type="button" class="icon-btn" data-cerrar aria-label="Cerrar"><i class="ri-close-line"></i></button>
        </header>
        <div class="modal__body">
          <p class="modal__meta" data-form-meta></p>
          <div class="form-grid form-grid--2">
            <label class="control"><span>Supervisor de venta (SDV) *</span>
              <select name="supervisor" required><option value="">Selecciona</option>${opciones(SUPERVISORES)}</select></label>
            <label class="control"><span>DNI_Asesor *</span>
              <input name="dni_asesor" required inputmode="numeric" pattern="\\d{8}" maxlength="8" autocomplete="off" placeholder="8 dígitos" data-solo-numeros /></label>
            <label class="control"><span>Tipo de documento del cliente *</span>
              <select name="tipo_doc_cliente" required>${opcionesTipoDoc('DNI')}</select></label>
            <label class="control"><span>N° de documento del cliente *</span>
              <input name="doc_cliente" required autocomplete="off" /></label>
            <label class="control"><span>Monto (S/) *</span>
              <div class="input-prefix"><span>S/</span><input type="number" name="monto" required min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" /></div></label>
            <label class="control"><span>Status del crédito *</span>
              <select name="estado_credito" required>${store.ESTADOS_CREDITO.map((e) => `<option value="${e.valor}">${e.nombre}</option>`).join('')}</select></label>
            <label class="control"><span>Agencia *</span>
              <select name="agencia" required><option value="">Selecciona</option>${opciones(AGENCIAS)}</select></label>
            <label class="control"><span>Analista asignado *</span>
              <input name="analista" required maxlength="120" /></label>
          </div>
          <label class="control"><span>Comentario *</span>
            <textarea name="comentario" rows="4" required maxlength="1000"></textarea></label>
          <p class="alert alert--bad" data-form-error hidden></p>
        </div>
        <footer class="modal__foot">
          <button type="button" class="btn btn--ghost btn--sm" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primary btn--sm"><i class="ri-save-3-line"></i> Guardar</button>
        </footer>
      </form>
    </dialog>

    <dialog class="modal modal--sm" data-modal-borrar>
      <div class="modal__box">
        <header class="modal__head">
          <h3><i class="ri-delete-bin-line"></i> Eliminar registro</h3>
          <button type="button" class="icon-btn" data-cerrar aria-label="Cerrar"><i class="ri-close-line"></i></button>
        </header>
        <div class="modal__body" data-borrar-texto></div>
        <footer class="modal__foot">
          <button type="button" class="btn btn--ghost btn--sm" data-cerrar>Cancelar</button>
          <button type="button" class="btn btn--danger btn--sm" data-confirmar-borrar><i class="ri-delete-bin-line"></i> Eliminar</button>
        </footer>
      </div>
    </dialog>`;

  const tabla = $('[data-tabla]', el);
  const dlgForm = $('[data-modal-form]', el);
  const dlgBorrar = $('[data-modal-borrar]', el);
  const form = $('[data-form]', el);
  const formError = $('[data-form-error]', el);
  let editandoId = null;
  let borrandoId = null;

  /* ---------- Tabla ---------- */
  function filtrar() {
    const t = f.texto.toLowerCase();
    return store.listar().filter((r) =>
      (!f.supervisor || r.supervisor === f.supervisor) &&
      (!f.agencia || r.agencia === f.agencia) &&
      (!f.estado || r.estado_credito === f.estado) &&
      (!t || [r.fecha_hora, r.supervisor, r.dni_asesor, r.doc_cliente, r.agencia, r.analista, r.comentario]
        .some((v) => String(v).toLowerCase().includes(t))));
  }

  function pintar() {
    const todos = store.listar().length;
    const lista = filtrar();
    if (!lista.length) {
      tabla.innerHTML = todos
        ? vacio('ri-search-line', 'Sin resultados', 'Ningún registro coincide con los filtros.')
        : vacio('ri-inbox-line', 'Aún no hay registros', 'Las prospecciones del formulario Registros aparecerán aquí.');
      return;
    }
    const paginas = Math.ceil(lista.length / POR_PAGINA);
    f.pagina = Math.min(f.pagina, paginas);
    const desde = (f.pagina - 1) * POR_PAGINA;
    const pagina = lista.slice(desde, desde + POR_PAGINA);

    tabla.innerHTML = `
      <div class="table-wrap">
        <table class="table table--registros">
          <thead><tr>
            <th>Status</th><th>Status crédito</th><th>Fecha desembolso</th><th>Fecha y hora</th><th>Supervisor</th><th>DNI_Asesor</th><th>Documento cliente</th><th class="num">Monto</th><th>Agencia</th>
            <th>Analista</th><th>Comentario</th><th class="actions-col">Acciones</th>
          </tr></thead>
          <tbody>
            ${pagina.map((r) => `
              <tr>
                <td class="nowrap" data-status="${esc(isoRegistro(r))}">${status(isoRegistro(r))}</td>
                <td class="nowrap">${selectEstado(r)}</td>
                <td class="nowrap" data-fecha-desembolso>${fechaDesembolso(r)}</td>
                <td class="nowrap">${esc(store.sinSegundos(r.fecha_hora))}${r.editado_en ? `<small class="muted-line" title="Editado el ${esc(store.sinSegundos(r.editado_en))}"><i class="ri-edit-line"></i> editado</small>` : ''}</td>
                <td>${esc(r.supervisor)}</td>
                <td class="nowrap">${esc(r.dni_asesor)}</td>
                <td class="nowrap">${docCliente(r)}</td>
                <td class="num">${soles(r.monto)}</td>
                <td>${esc(r.agencia)}</td>
                <td>${esc(r.analista)}</td>
                <td class="cell-comment">${esc(r.comentario)}</td>
                <td class="actions-col">
                  <div class="actions">
                    <button class="btn btn--ghost btn--xs" data-editar="${esc(r.id)}"><i class="ri-pencil-line"></i> Editar</button>
                    <button class="btn btn--danger btn--xs" data-borrar="${esc(r.id)}"><i class="ri-delete-bin-line"></i> Eliminar</button>
                  </div>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="pager">
        <span>${desde + 1}–${desde + pagina.length} de ${lista.length} registros${lista.length !== todos ? ` (filtrados de ${todos})` : ''}</span>
        <div>
          <button class="btn btn--ghost btn--sm" data-pag="-1" ${f.pagina === 1 ? 'disabled' : ''}><i class="ri-arrow-left-s-line"></i></button>
          <button class="btn btn--ghost btn--sm" data-pag="1" ${f.pagina === paginas ? 'disabled' : ''}><i class="ri-arrow-right-s-line"></i></button>
        </div>
      </div>`;
  }

  /* ---------- Filtros ---------- */
  $$('[data-f]', el).forEach((c) => c.addEventListener('input', () => {
    f[c.dataset.f] = c.value;
    f.pagina = 1;
    pintar();
  }));

  // Cambio de status del crédito directo desde la tabla
  tabla.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-estado]');
    if (!sel) return;
    try {
      const r = store.cambiarEstado(sel.dataset.estado, sel.value);
      sel.className = `estado-select estado--${r.estado_credito}`;
      sel.title = `Último cambio: ${store.sinSegundos(r.estado_en)}`;
      sel.closest('tr').querySelector('[data-fecha-desembolso]').innerHTML = fechaDesembolso(r);
      toast(`Status del crédito: ${store.nombreEstado(r.estado_credito)}.`);
      if (f.estado && f.estado !== r.estado_credito) pintar(); // ya no cumple el filtro
    } catch (err) {
      toast(err.message, 'bad');
      pintar();
    }
  });

  tabla.addEventListener('click', (e) => {
    const pag = e.target.closest('[data-pag]');
    if (pag) { f.pagina += Number(pag.dataset.pag); pintar(); return; }
    const ed = e.target.closest('[data-editar]');
    if (ed) return abrirForm(ed.dataset.editar);
    const br = e.target.closest('[data-borrar]');
    if (br) return abrirBorrar(br.dataset.borrar);
  });

  /* ---------- Crear / editar ---------- */
  function abrirForm(id = null) {
    editandoId = id;
    form.reset();
    formError.hidden = true;
    $$('.is-invalid', form).forEach((x) => x.classList.remove('is-invalid'));
    const r = id ? store.obtener(id) : null;
    if (id && !r) { toast('El registro ya no existe.', 'bad'); pintar(); return; }
    $('[data-form-titulo]', el).textContent = r ? 'Editar registro' : 'Nuevo registro';
    $('[data-form-meta]', el).innerHTML = r
      ? `<i class="ri-time-line"></i> Registrado el <b>${esc(store.sinSegundos(r.fecha_hora))}</b>${r.editado_en ? ` · editado el ${esc(store.sinSegundos(r.editado_en))}` : ''}`
      : '<i class="ri-time-line"></i> La fecha y hora se guardarán al momento de guardar.';
    if (r) ['supervisor', 'dni_asesor', 'monto', 'agencia', 'analista', 'comentario'].forEach((k) => { form[k].value = r[k] ?? ''; });
    form.estado_credito.value = r?.estado_credito || store.ESTADOS_CREDITO[0].valor;
    form.tipo_doc_cliente.value = (r && TIPOS_DOC[r.tipo_doc_cliente]) ? r.tipo_doc_cliente : 'DNI';
    aplicarTipoDoc(form.tipo_doc_cliente, form.doc_cliente);
    form.doc_cliente.value = r?.doc_cliente ?? '';
    dlgForm.showModal();
    form.supervisor.focus();
  }

  conectarDocumento(form.tipo_doc_cliente, form.doc_cliente);

  $$('[data-solo-numeros]', form).forEach((input) => input.addEventListener('input', () => {
    const v = input.value.replace(/\D/g, '').slice(0, 8);
    if (v !== input.value) input.value = v;
  }));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    $$('.is-invalid', form).forEach((x) => x.classList.remove('is-invalid'));
    ['analista', 'comentario'].forEach((n) => { form[n].value = form[n].value.trim(); });
    const malo = [...form.elements].find((x) => x.name && !x.checkValidity());
    if (malo) {
      malo.classList.add('is-invalid');
      malo.focus();
      formError.textContent = {
        dni_asesor: 'El DNI_Asesor debe tener 8 números.',
        doc_cliente: errorDoc(form.tipo_doc_cliente.value),
        monto: 'Ingresa un monto válido en soles (mayor a 0).',
      }[malo.name] || 'Completa todos los campos obligatorios.';
      formError.hidden = false;
      return;
    }
    try {
      const datos = Object.fromEntries(new FormData(form));
      if (editandoId) store.actualizar(editandoId, datos);
      else store.crear(datos);
      dlgForm.close();
      toast(editandoId ? 'Registro actualizado.' : 'Registro creado.');
      pintar();
    } catch (err) {
      formError.textContent = err.message;
      formError.hidden = false;
    }
  });

  /* ---------- Eliminar ---------- */
  function abrirBorrar(id) {
    const r = store.obtener(id);
    if (!r) { toast('El registro ya no existe.', 'bad'); pintar(); return; }
    borrandoId = id;
    $('[data-borrar-texto]', el).innerHTML = `
      <p>¿Seguro que deseas eliminar este registro? Esta acción no se puede deshacer.</p>
      <ul class="modal__resumen">
        <li><span>Fecha</span><b>${esc(store.sinSegundos(r.fecha_hora))}</b></li>
        <li><span>Supervisor</span><b>${esc(r.supervisor)}</b></li>
        <li><span>DNI_Asesor</span><b>${esc(r.dni_asesor)}</b></li>
        <li><span>Documento cliente</span><b>${docCliente(r)}</b></li>
        <li><span>Monto</span><b>${soles(r.monto)}</b></li>
        <li><span>Status crédito</span><b>${esc(store.nombreEstado(r.estado_credito))}</b></li>
        <li><span>Agencia</span><b>${esc(r.agencia)}</b></li>
      </ul>`;
    dlgBorrar.showModal();
  }

  $('[data-confirmar-borrar]', el).addEventListener('click', () => {
    try {
      store.eliminar(borrandoId);
      dlgBorrar.close();
      toast('Registro eliminado.');
      pintar();
    } catch (err) {
      toast(err.message, 'bad');
    }
  });

  /* ---------- Cerrar modales ---------- */
  $$('[data-cerrar]', el).forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
  [dlgForm, dlgBorrar].forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  /* ---------- Botones superiores ---------- */
  $('[data-nuevo]', el).addEventListener('click', () => abrirForm());
  $('[data-csv]', el).addEventListener('click', () => {
    const lista = filtrar();
    if (!lista.length) return toast('No hay registros para descargar.', 'bad');
    store.descargarCSV(lista);
  });

  pintar();

  // Actualiza el status cada minuto mientras esta vista esté abierta
  const reloj = setInterval(() => {
    if (!document.contains(tabla)) return clearInterval(reloj);
    $$('[data-status]', tabla).forEach((td) => { td.innerHTML = status(td.dataset.status); });
  }, 60_000);
}
