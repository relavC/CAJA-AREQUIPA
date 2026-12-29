/* =========================================================
   VISTA: Prospecciones (data del Excel diario)
   - Admin: carga el Excel (vista previa + confirmación), ve todo,
     incluidos los "USR no encontrado", y puede eliminar.
   - Supervisor: ve los registros de sus USR y edita solo
     Status crédito, Analista y Comentario.
   - Jefe: los de los supervisores de sus zonas (solo lectura).
   - Gerente: todo (solo lectura).
   "Última respuesta (sistema)" viene del Excel; si cambió en la
   última carga se marca con 🔔 hasta que el supervisor lo revise.
   ========================================================= */
import { $, $$ } from '../../utils/helpers.js';
import { esc, vacio } from '../ui.js';
import * as store from '../../services/prospecciones.js';
import { leerExcel } from '../../services/excel.js';
import { listarZonas } from '../../services/zonas.js';
import { listarSupervisores } from '../../services/usuarios.js';
import { puede } from '../../services/auth.js';
import { ordenar, alternarOrden, thOrden } from '../../utils/orden.js';

const POR_PAGINA = 20;

const fmtSoles = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const soles = (v) => (v == null || v === '' ? '<span class="muted">—</span>' : `S/ ${fmtSoles.format(Number(v))}`);
const texto = (v) => (v == null || v === '' ? '<span class="muted">—</span>' : esc(v));

const docCliente = (r) => `<span class="doc-tipo">${esc(r.tipo_doc_cliente || 'DNI')}</span>${esc(r.doc_cliente)}`;

const opcionesEstado = (sel) => {
  const op = (e) => `<option value="${e.valor}"${e.valor === sel ? ' selected' : ''}>${e.nombre}</option>`;
  // Un status anterior solo aparece si el registro ya lo tiene (no se puede volver a elegir)
  const anterior = store.ESTADOS_CREDITO.find((e) => e.anterior && e.valor === sel);
  const sueltos = anterior ? `<option value="${anterior.valor}" selected>${esc(store.nombreEstado(anterior.valor))}</option>` : '';
  const grupos = [...new Set(store.ESTADOS_CREDITO.filter((e) => e.grupo && !e.anterior).map((e) => e.grupo))];
  return sueltos + grupos.map((g) => `<optgroup label="${esc(g)}">${store.ESTADOS_CREDITO.filter((e) => e.grupo === g).map(op).join('')}</optgroup>`).join('');
};
/** Opción vacía: el status queda en blanco hasta que el SDV lo elige */
const opcionVacia = (sel) => `<option value=""${sel ? '' : ' selected'}>—</option>`;

/** Status crédito (SDV): desplegable si puede editar, etiqueta si no */
const celdaEstado = (r, editable) => (editable
  ? `<select class="estado-select estado--${esc(r.estado_credito || 'VACIO')}" data-estado="${esc(r.id)}" aria-label="Status crédito"
      ${r.estado_en ? `title="Último cambio: ${esc(store.fecha(r.estado_en))}"` : 'title="Sin status: lo elige el supervisor"'}>${opcionVacia(r.estado_credito)}${opcionesEstado(r.estado_credito)}</select>`
  : r.estado_credito
    ? `<span class="estado-tag estado--${esc(r.estado_credito)}">${esc(store.nombreEstado(r.estado_credito))}</span>`
    : '<span class="muted">—</span>');

/** Última respuesta del sistema, con aviso 🔔 si cambió en la última carga */
const celdaRespuesta = (r) => `
  <span class="resp-sis">${texto(r.ultima_respuesta)}</span>
  ${r.cambio_pendiente ? `<span class="cambio-tag" title="Antes: ${esc(r.respuesta_anterior || 'sin respuesta')} · cambió el ${esc(store.fecha(r.cambio_sistema_en))}">🔔 cambió</span>` : ''}`;

/* ---------- Alerta: C- REFERIDO por más de 24 h sin desembolso ----------
   Se marca la fila en rojo suave si:
   · ULTRES (sistema) está en C- REFERIDO,
   · no tiene FECDES (fecha de desembolso),
   · el Status crédito (SDV) no es DESEMBOLSADO, y
   · pasaron 24 horas o más desde FECREG + HORREG.
   Se recalcula sola cada minuto. */
const HORAS_ALERTA = 24;
const esReferido = (r) => /^C\s*-\s*REFERIDO\b/i.test(String(r.ultima_respuesta || '').trim());
/** El registro puede llegar a tener alerta (falta solo que pase el tiempo) */
const candidatoAlerta = (r) => esReferido(r) && !r.fecha_desembolso && r.estado_credito !== 'DESEMBOLSADO' && !!r.registrado_en;
const horasDesde = (iso) => Math.max(0, Date.now() - new Date(iso).getTime()) / 36e5;
const conAlerta = (r) => candidatoAlerta(r) && horasDesde(r.registrado_en) >= HORAS_ALERTA;
const textoHoras = (h) => (h < 48 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} d ${Math.floor(h % 24)} h`);
const etiquetaAlerta = (iso) => {
  const h = horasDesde(iso);
  return h >= HORAS_ALERTA
    ? `<span class="alerta-tag" title="C- REFERIDO sin desembolso desde hace ${h.toFixed(1)} horas">⏱ ${textoHoras(h)} referido</span>`
    : '';
};

const opciones = (lista, sel = '') =>
  lista.map((v) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');
const unicos = (lista) => [...new Set(lista.filter(Boolean))].sort((a, b) => a.localeCompare(b));

export async function render(el, { perfil, toast, vigente }) {
  const editable = puede.editarProspecciones(perfil);
  const esAdmin = perfil.rol === 'admin';
  const global = puede.verGlobal(perfil);
  const conZona = puede.filtrarZona(perfil);
  const conSupervisor = perfil.rol !== 'supervisor';

  let datos = await store.listar();
  const zonas = conZona ? (global ? await listarZonas() : perfil.zonas) : [];
  const cargas = esAdmin ? await store.ultimasCargas(1) : [];
  // Todos los supervisores visibles (jefe: los de sus zonas), aunque aún no tengan registros
  const supervisores = conSupervisor ? (await listarSupervisores()).map((x) => x.nombre) : [];
  if (!vigente()) return;

  // Mes: por defecto el actual; "según" registro, desembolso o ambos (un crédito registrado el 21/11
  // y desembolsado el 02/12 aparece en diciembre con "Registro o desembolso" o "Fecha de desembolso").
  const f = { texto: '', zona: '', supervisor: '', respuesta: '', estado: '', ver: '', pagina: 1,
    mes: store.mesDe(new Date().toISOString()), segun: 'ambos' };
  const orden = { clave: 'registrado_en', dir: 'desc' };

  el.innerHTML = `
    <section class="panel">
      <div class="panel__head">
        <div>
          <h2><i class="ri-file-list-3-line"></i> Prospecciones</h2>
          <p>${esAdmin ? 'Cargas el Excel diario y ves todas las prospecciones.'
            : editable ? 'Ves las prospecciones de tus USR. Puedes cambiar el Status crédito, el Analista y el Comentario.'
            : 'Vista de solo lectura: puedes consultar y descargar.'}</p>
        </div>
        <div class="head-actions">
          <button class="btn btn--ghost btn--sm" data-csv><i class="ri-download-2-line"></i> Descargar CSV</button>
          ${esAdmin ? '<button class="btn btn--primary btn--sm" data-cargar><i class="ri-upload-cloud-2-line"></i> Cargar Excel</button>' : ''}
        </div>
      </div>
      ${esAdmin ? `<div class="carga-ultima" data-ultima-carga>${textoUltimaCarga(cargas[0])}</div>` : ''}
      <div class="panel__body">
        <div class="toolbar">
          <label class="control"><span>Mes</span>
            <input type="month" data-f="mes" value="${f.mes}" title="Déjalo vacío para ver todos los meses" /></label>
          <label class="control"><span>Mes según</span>
            <select data-f="segun">
              <option value="ambos">Registro o desembolso</option>
              <option value="desembolso">Fecha de desembolso</option>
              <option value="registro">Fecha de registro</option>
            </select></label>
          <label class="control grow"><span>Buscar</span>
            <input type="search" data-f="texto" placeholder="Documento, cliente, USR, teléfono, analista..." /></label>
          ${conZona ? `<label class="control"><span>Zona</span>
            <select data-f="zona"><option value="">Todas</option>${opciones(zonas)}</select></label>` : ''}
          ${conSupervisor ? `<label class="control"><span>Supervisor</span>
            <select data-f="supervisor" data-filtro-supervisor></select></label>` : ''}
          <label class="control"><span>Última respuesta (sistema)</span>
            <select data-f="respuesta" data-filtro-respuesta></select></label>
          <label class="control"><span>Status crédito (SDV)</span>
            <select data-f="estado"><option value="">Todos</option><option value="__vacio">(Sin status)</option>${opcionesEstado('')}</select></label>
          <label class="control"><span>Mostrar</span>
            <select data-f="ver">
              <option value="">Todos</option>
              <option value="alerta">⏱ Referidos +24 h sin desembolso</option>
              <option value="cambios">🔔 Con cambios del sistema</option>
              ${global ? '<option value="sin_dueno">USR no encontrado</option>' : ''}
            </select></label>
        </div>
        <div class="status-legend">
          <span class="leyenda-alerta"></span><span>= C- REFERIDO hace más de 24 h (desde FECREG) y sin desembolso</span>
          <span class="cambio-tag">🔔 cambió</span><span>= el sistema cambió la última respuesta (ULTRES)</span>
        </div>
      </div>
      <div class="panel__body panel__body--flush" data-tabla></div>
    </section>

    <dialog class="modal" data-modal-detalle>
      <div class="modal__box">
        <header class="modal__head">
          <h3><i class="ri-file-search-line"></i> Detalle de la prospección</h3>
          <button type="button" class="icon-btn" data-cerrar aria-label="Cerrar"><i class="ri-close-line"></i></button>
        </header>
        <div class="modal__body" data-detalle-cuerpo></div>
        <footer class="modal__foot"><button type="button" class="btn btn--ghost btn--sm" data-cerrar>Cerrar</button></footer>
      </div>
    </dialog>

    ${editable ? `
    <dialog class="modal modal--sm" data-modal-editar>
      <form class="modal__box" method="dialog" novalidate data-form-editar>
        <header class="modal__head">
          <h3><i class="ri-pencil-line"></i> Editar seguimiento</h3>
          <button type="button" class="icon-btn" data-cerrar aria-label="Cerrar"><i class="ri-close-line"></i></button>
        </header>
        <div class="modal__body">
          <p class="modal__meta" data-editar-meta></p>
          <label class="control"><span>Status crédito</span><select name="estado_credito">${opcionVacia('')}${opcionesEstado('')}</select></label>
          <label class="control"><span>Analista</span><input name="analista" maxlength="60" autocomplete="off" /></label>
          <label class="control"><span>Comentario</span><textarea name="comentario" rows="4" maxlength="1000"></textarea></label>
          <p class="alert alert--bad" data-error-editar hidden></p>
        </div>
        <footer class="modal__foot">
          <button type="button" class="btn btn--ghost btn--sm" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primary btn--sm" data-guardar><i class="ri-save-3-line"></i> Guardar</button>
        </footer>
      </form>
    </dialog>` : ''}

    ${esAdmin ? `
    <dialog class="modal modal--sm" data-modal-borrar>
      <div class="modal__box">
        <header class="modal__head">
          <h3><i class="ri-delete-bin-line"></i> Eliminar prospección</h3>
          <button type="button" class="icon-btn" data-cerrar aria-label="Cerrar"><i class="ri-close-line"></i></button>
        </header>
        <div class="modal__body" data-borrar-texto></div>
        <footer class="modal__foot">
          <button type="button" class="btn btn--ghost btn--sm" data-cerrar>Cancelar</button>
          <button type="button" class="btn btn--danger btn--sm" data-confirmar-borrar><i class="ri-delete-bin-line"></i> Eliminar</button>
        </footer>
      </div>
    </dialog>

    <dialog class="modal" data-modal-carga>
      <div class="modal__box">
        <header class="modal__head">
          <h3><i class="ri-upload-cloud-2-line"></i> Cargar Excel del día</h3>
          <button type="button" class="icon-btn" data-cerrar aria-label="Cerrar"><i class="ri-close-line"></i></button>
        </header>
        <div class="modal__body">
          <label class="dropzone" data-dropzone>
            <i class="ri-file-excel-2-line"></i>
            <strong data-archivo-nombre>Elige o arrastra el Excel (SeguimientoClientes)</strong>
            <small>.xls, .xlsx o .csv · los nuevos se agregan; en los que ya existen solo se actualizan las columnas del sistema.</small>
            <input type="file" accept=".xls,.xlsx,.csv" data-archivo />
          </label>
          <div data-previa></div>
        </div>
        <footer class="modal__foot">
          <button type="button" class="btn btn--ghost btn--sm" data-cerrar>Cancelar</button>
          <button type="button" class="btn btn--primary btn--sm" data-confirmar-carga disabled><i class="ri-check-line"></i> Cargar</button>
        </footer>
      </div>
    </dialog>` : ''}`;

  const tabla = $('[data-tabla]', el);
  const obtener = (id) => datos.find((r) => r.id === id);
  // Se definen más abajo según el rol (supervisor/admin y admin)
  let abrirEditar = () => {};
  let abrirBorrar = () => {};

  function llenarFiltros() {
    const sup = $('[data-filtro-supervisor]', el);
    if (sup) {
      const cuenta = {};
      datos.filter(enMes).forEach((r) => { if (r.supervisor) cuenta[r.supervisor] = (cuenta[r.supervisor] || 0) + 1; });
      const nombres = unicos([...supervisores, ...datos.map((r) => r.supervisor)]);
      sup.innerHTML = '<option value="">Todos</option>' + nombres.map((n) =>
        `<option value="${esc(n)}"${n === f.supervisor ? ' selected' : ''}>${esc(n)} (${cuenta[n] || 0})</option>`).join('');
    }
    const resp = $('[data-filtro-respuesta]', el);
    resp.innerHTML = `<option value="">Todas</option>${opciones(unicos(datos.map((r) => r.ultima_respuesta)), f.respuesta)}`
      + `<option value="__vacia"${f.respuesta === '__vacia' ? ' selected' : ''}>(Sin respuesta)</option>`;
  }

  /* ---------- Tabla ---------- */
  const enMes = (r) => {
    if (!f.mes) return true;
    const reg = store.mesDe(r.registrado_en) === f.mes;
    const des = !!r.fecha_desembolso && store.mesDe(r.fecha_desembolso) === f.mes;
    return f.segun === 'registro' ? reg : f.segun === 'desembolso' ? des : reg || des;
  };

  /** Valor de cada columna para ordenar */
  const valorOrden = (r, clave) => {
    switch (clave) {
      case 'registrado_en': case 'fecha_desembolso': case 'fecha_ultima_respuesta':
        return r[clave] ? new Date(r[clave]).getTime() : null;
      case 'monto_evaluado': case 'monto_desembolsado': return r[clave] == null ? null : Number(r[clave]);
      case 'estado_credito': return store.nombreEstado(r.estado_credito) || null;   // vacíos al final
      case 'cliente': return r.nombre_cliente;
      default: return r[clave];
    }
  };

  function filtrar({ sinVer = false } = {}) {
    const t = f.texto.toLowerCase();
    return datos.filter((r) =>
      enMes(r) &&
      (!f.zona || r.zona === f.zona) &&
      (!f.supervisor || r.supervisor === f.supervisor) &&
      (!f.respuesta || (f.respuesta === '__vacia' ? !r.ultima_respuesta : r.ultima_respuesta === f.respuesta)) &&
      (!f.estado || (f.estado === '__vacio' ? !r.estado_credito : r.estado_credito === f.estado)) &&
      (sinVer || !f.ver || (f.ver === 'cambios' ? r.cambio_pendiente : f.ver === 'alerta' ? conAlerta(r) : !r.dueno_id)) &&
      (!t || [r.doc_cliente, r.nombre_cliente, r.usr, r.telefono, r.analista, r.agencia, r.comentario, r.supervisor,
        r.actividad, r.region, r.producto]
        .some((v) => String(v ?? '').toLowerCase().includes(t))));
  }

  function resumenMes(base) {
    const reg = base.filter((r) => !f.mes || store.mesDe(r.registrado_en) === f.mes).length;
    const des = base.filter((r) => r.fecha_desembolso && Number(r.monto_desembolsado) > 0
      && (!f.mes || store.mesDe(r.fecha_desembolso) === f.mes));
    const monto = des.reduce((a, r) => a + Number(r.monto_desembolsado), 0);
    const [a, m] = (f.mes || '').split('-').map(Number);
    const titulo = f.mes
      ? new Date(a, m - 1, 1).toLocaleDateString('es-PE', { month: 'long', year: 'numeric' }).replace(/^\w/, (c) => c.toUpperCase())
      : 'Todos los meses';
    const partes = [
      f.segun !== 'desembolso' ? `${reg} registrado(s)` : '',
      f.segun !== 'registro' || !f.mes ? `${des.length} desembolsado(s) por <b>${soles(monto)}</b>` : '',
    ].filter(Boolean).join(' · ');
    return `<div class="resumen-mes"><i class="ri-calendar-2-line"></i> <b>${esc(titulo)}:</b> ${partes}</div>`;
  }

  function pintar() {
    const lista = ordenar(filtrar(), orden, valorOrden);
    const base = filtrar({ sinVer: true });
    if (!lista.length) {
      tabla.innerHTML = datos.length
        ? resumenMes(base) + vacio('ri-search-line', 'Sin resultados', f.mes ? 'No hay registros con estos filtros en el mes elegido. Prueba otro mes o deja el mes vacío.' : 'Ningún registro coincide con los filtros.')
        : vacio('ri-inbox-line', 'Aún no hay prospecciones', esAdmin ? 'Usa "Cargar Excel" para subir la data del día.'
          : 'Cuando el administrador cargue la data, aquí verás las prospecciones de tus USR.');
      return;
    }
    const paginas = Math.ceil(lista.length / POR_PAGINA);
    f.pagina = Math.min(f.pagina, paginas);
    const desde = (f.pagina - 1) * POR_PAGINA;
    const pagina = lista.slice(desde, desde + POR_PAGINA);
    const cambios = base.filter((r) => r.cambio_pendiente).length;
    const alertas = base.filter(conAlerta).length;

    tabla.innerHTML = `
      ${resumenMes(base)}
      ${alertas && f.ver !== 'alerta' ? `<div class="aviso-alerta">⏱ <b>${alertas}</b> crédito(s) en C- REFERIDO hace más de 24 h sin desembolso.
        <button type="button" class="btn btn--ghost btn--xs" data-ver-alertas>Ver solo esos</button></div>` : ''}
      ${cambios && f.ver !== 'cambios' ? `<div class="aviso-cambios">🔔 <b>${cambios}</b> registro(s) con cambios del sistema.
        <button type="button" class="btn btn--ghost btn--xs" data-ver-cambios>Ver solo esos</button></div>` : ''}
      <div class="table-wrap">
        <table class="table table--registros">
          <thead><tr>
            ${thOrden('usr', 'USUREG', orden)}${thOrden('registrado_en', 'FECREG', orden)}${thOrden('doc_cliente', 'DNI', orden)}
            ${thOrden('nombre_cliente', 'NOMCLI', orden)}${thOrden('telefono', 'TELCLI', orden)}${thOrden('ultima_respuesta', 'ULTRES', orden)}
            ${thOrden('fecha_ultima_respuesta', 'FEULRE', orden)}${thOrden('monto_evaluado', 'MONEVA', orden, 'num')}
            ${thOrden('actividad', 'ACTECO', orden)}
            ${thOrden('fecha_desembolso', 'FECDES', orden)}${thOrden('monto_desembolsado', 'MONDES', orden, 'num')}
            ${thOrden('region', 'REGASI', orden)}${thOrden('agencia', 'AGEASI', orden)}
            ${thOrden('estado_credito', 'Status crédito (SDV)', orden, 'col-sdv')}${thOrden('analista', 'Analista', orden, 'col-sdv')}
            ${thOrden('comentario', 'Comentario', orden, 'col-sdv')}<th class="actions-col">Acciones</th>
          </tr></thead>
          <tbody>
            ${pagina.map((r) => `
              <tr class="${[r.cambio_pendiente ? 'fila-cambio' : '', conAlerta(r) ? 'fila-alerta' : ''].join(' ').trim()}"
                ${candidatoAlerta(r) ? `data-referido-desde="${esc(r.registrado_en)}"` : ''}>
                <td class="nowrap"><span class="usr-chip">${esc(r.usr)}</span>
                  ${conSupervisor && !r.dueno_id ? '<small class="usr-sin-dueno">USR no encontrado</small>' : ''}</td>
                <td class="nowrap">${esc(store.fecha(r.registrado_en))}
                  ${candidatoAlerta(r) ? `<span data-alerta-tag>${etiquetaAlerta(r.registrado_en)}</span>` : ''}</td>
                <td class="nowrap">${docCliente(r)}</td>
                <td class="cell-nombre">${texto(r.nombre_cliente)}</td>
                <td class="nowrap">${texto(r.telefono)}</td>
                <td class="cell-respuesta">${celdaRespuesta(r)}</td>
                <td class="nowrap">${texto(store.fecha(r.fecha_ultima_respuesta))}</td>
                <td class="num">${soles(r.monto_evaluado)}</td>
                <td class="cell-actividad">${texto(r.actividad)}</td>
                <td class="nowrap">${texto(store.fecha(r.fecha_desembolso))}</td>
                <td class="num">${soles(r.monto_desembolsado)}</td>
                <td class="nowrap">${texto(r.region)}</td>
                <td class="nowrap">${texto(r.agencia)}</td>
                <td class="nowrap col-sdv">${celdaEstado(r, editable)}</td>
                <td class="nowrap col-sdv" data-celda-analista>${texto(r.analista)}</td>
                <td class="cell-comment col-sdv" data-celda-comentario>${texto(r.comentario)}</td>
                <td class="actions-col"><div class="actions">
                  <button class="btn btn--ghost btn--xs" data-ver-detalle="${esc(r.id)}"><i class="ri-file-search-line"></i> Detalle</button>
                  ${editable ? `<button class="btn btn--ghost btn--xs" data-editar="${esc(r.id)}"><i class="ri-pencil-line"></i> Editar</button>` : ''}
                  ${esAdmin ? `<button class="btn btn--danger btn--xs" data-borrar="${esc(r.id)}" aria-label="Eliminar"><i class="ri-delete-bin-line"></i></button>` : ''}
                </div></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="pager">
        <span>${desde + 1}–${desde + pagina.length} de ${lista.length} registros${lista.length !== datos.length ? ` (filtrados de ${datos.length})` : ''}</span>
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
    if (c.dataset.f === 'mes' || c.dataset.f === 'segun') llenarFiltros();   // conteos del mes
    pintar();
  }));

  tabla.addEventListener('click', (e) => {
    const th = e.target.closest('[data-orden]');
    if (th) {
      const clave = th.dataset.orden;
      const numerica = ['registrado_en', 'fecha_desembolso', 'fecha_ultima_respuesta', 'monto_evaluado', 'monto_desembolsado'].includes(clave);
      alternarOrden(orden, clave, numerica ? 'desc' : 'asc');   // fechas y montos: primero los más recientes / mayores
      f.pagina = 1; pintar(); return;
    }
    const pag = e.target.closest('[data-pag]');
    if (pag) { f.pagina += Number(pag.dataset.pag); pintar(); return; }
    if (e.target.closest('[data-ver-alertas]')) {
      f.ver = 'alerta'; f.pagina = 1;
      $('[data-f="ver"]', el).value = 'alerta';
      pintar(); return;
    }
    if (e.target.closest('[data-ver-cambios]')) {
      f.ver = 'cambios'; f.pagina = 1;
      $('[data-f="ver"]', el).value = 'cambios';
      pintar(); return;
    }
    const det = e.target.closest('[data-ver-detalle]');
    if (det) return abrirDetalle(obtener(det.dataset.verDetalle));
    const ed = e.target.closest('[data-editar]');
    if (ed) return abrirEditar(obtener(ed.dataset.editar));
    const br = e.target.closest('[data-borrar]');
    if (br) return abrirBorrar(obtener(br.dataset.borrar));
  });

  /* ---------- CSV ---------- */
  $('[data-csv]', el).addEventListener('click', () => {
    const lista = ordenar(filtrar(), orden, valorOrden);
    if (!lista.length) return toast('No hay registros para descargar.', 'bad');
    store.descargarCSV(lista);
  });

  /* ---------- Detalle (todos) ---------- */
  const dlgDetalle = $('[data-modal-detalle]', el);
  function abrirDetalle(r) {
    if (!r) return;
    const filaDet = (n, v) => `<div><dt>${n}</dt><dd>${v}</dd></div>`;
    const hora = (v) => (v ? store.fechaHora(new Date(v)).slice(11, 19) : '');
    const soloDia = (v) => (v ? store.fecha(v).slice(0, 10) : '');
    const col = (codigo, nombre, valor) => `<div><dt>${codigo} <small>${nombre}</small></dt><dd>${valor}</dd></div>`;
    $('[data-detalle-cuerpo]', el).innerHTML = `
      <h4 class="detalle__titulo">Datos del Excel</h4>
      <dl class="detalle">
        ${col('USUREG', 'Usuario que registró', `<span class="usr-chip">${esc(r.usr)}</span>`)}
        ${col('FECREG', 'Fecha de registro', texto(soloDia(r.registrado_en)))}
        ${col('HORREG', 'Hora de registro', texto(hora(r.registrado_en)))}
        ${col('DNI', 'Documento del cliente', docCliente(r))}
        ${col('NOMCLI', 'Nombre del cliente', texto(r.nombre_cliente))}
        ${col('TELCLI', 'Teléfono', texto(r.telefono))}
        ${col('TIPCLI', 'Tipo de cliente', texto(r.tipo_cliente))}
        ${col('USUACT', 'Usuario actual', texto(r.usuario_actual))}
        ${col('ULTRES', 'Última respuesta', celdaRespuesta(r))}
        ${r.respuesta_anterior ? col('ULTRES anterior', 'Antes del último cambio', texto(r.respuesta_anterior)) : ''}
        ${col('FEULRE', 'Fecha última respuesta', texto(store.fecha(r.fecha_ultima_respuesta)))}
        ${col('OBSERV', 'Observación', texto(r.observacion))}
        ${col('MONEVA', 'Monto evaluado', soles(r.monto_evaluado))}
        ${col('ACTECO', 'Actividad económica', texto(r.actividad))}
        ${col('TICLDE', 'Tipo de cliente (desembolso)', texto(r.tipo_cliente_desembolso))}
        ${col('FECDES', 'Fecha de desembolso', texto(store.fecha(r.fecha_desembolso)))}
        ${col('MONDES', 'Monto desembolsado', soles(r.monto_desembolsado))}
        ${col('PRODUC', 'Producto', texto(r.producto))}
        ${col('REGASI', 'Región asignada', texto(r.region))}
        ${col('AGEASI', 'Agencia asignada', texto(r.agencia))}
        ${col('USUMOD', 'Usuario que modificó', texto(r.usuario_mod))}
        ${col('FECMOD', 'Fecha de modificación', texto(soloDia(r.modificado_sistema)))}
        ${col('HORMOD', 'Hora de modificación', texto(hora(r.modificado_sistema)))}
      </dl>
      <h4 class="detalle__titulo">Asignación</h4>
      <dl class="detalle">
        ${col('Supervisor', 'Dueño del USR', r.dueno_id ? esc(r.supervisor) : '<span class="tag tag--bad">USR no encontrado</span>')}
        ${col('Zona', 'Del supervisor', texto(r.zona))}
      </dl>
      <h4 class="detalle__titulo">Seguimiento del supervisor (SDV)</h4>
      <dl class="detalle">
        ${col('Status crédito', '', celdaEstado(r, false))}${col('Analista', 'Lo completa el SDV', texto(r.analista))}
        ${col('Comentario', '', texto(r.comentario))}${col('Editado', '', texto(store.fecha(r.editado_en)))}
      </dl>`;
    dlgDetalle.showModal();
  }

  /* ---------- Cerrar modales ---------- */
  $$('dialog', el).forEach((d) => {
    $$('[data-cerrar]', d).forEach((b) => b.addEventListener('click', () => d.close()));
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  });

  llenarFiltros();
  pintar();

  // La alerta de 24 h se recalcula sola cada minuto, sin editar los registros.
  // Si una fila cruza las 24 h se vuelve a dibujar la tabla (salvo que estén editando en ella).
  const reloj = setInterval(() => {
    if (!document.contains(tabla)) return clearInterval(reloj);
    let cruzo = false;
    $$('[data-referido-desde]', tabla).forEach((tr) => {
      const iso = tr.dataset.referidoDesde;
      const debe = horasDesde(iso) >= HORAS_ALERTA;
      if (debe !== tr.classList.contains('fila-alerta')) cruzo = true;
      tr.classList.toggle('fila-alerta', debe);
      const tag = $('[data-alerta-tag]', tr);
      if (tag) tag.innerHTML = etiquetaAlerta(iso);
    });
    const editando = tabla.contains(document.activeElement) && document.activeElement.matches('select, input, textarea');
    if (cruzo && !editando && !$$('dialog[open]', el).length) pintar();   // actualiza el aviso con el conteo
  }, 60_000);

  const actualizarLocal = (id, cambios) => { datos = datos.map((r) => (r.id === id ? { ...r, ...cambios } : r)); };

  /* ======================= Supervisor y admin: editar ======================= */
  if (editable) {
    tabla.addEventListener('change', async (e) => {
      const sel = e.target.closest('[data-estado]');
      if (!sel) return;
      sel.disabled = true;
      try {
        const r = await store.editar(sel.dataset.estado, { estado_credito: sel.value });
        actualizarLocal(r.id, r);
        toast(r.estado_credito ? `Status crédito: ${store.nombreEstado(r.estado_credito)}.` : 'Status crédito en blanco.');
        pintar();
      } catch (err) {
        toast(err.message, 'bad');
        pintar();
      }
    });

    const dlgEditar = $('[data-modal-editar]', el);
    const form = $('[data-form-editar]', el);
    let editandoId = null;

    abrirEditar = (r) => {
      if (!r) return;
      editandoId = r.id;
      $('[data-error-editar]', el).hidden = true;
      $('[data-editar-meta]', el).innerHTML = `${docCliente(r)} ${texto(r.nombre_cliente)}<br>
        <small>Sistema: ${texto(r.ultima_respuesta)}</small>`;
      form.estado_credito.value = r.estado_credito || '';
      form.analista.value = r.analista || '';
      form.comentario.value = r.comentario || '';
      dlgEditar.showModal();
      form.comentario.focus();
    };

    form.analista.addEventListener('input', () => { form.analista.value = form.analista.value.toUpperCase(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('[data-guardar]', el);
      btn.disabled = true;
      try {
        const r = await store.editar(editandoId, {
          estado_credito: form.estado_credito.value, analista: form.analista.value, comentario: form.comentario.value,
        });
        actualizarLocal(r.id, r);
        dlgEditar.close();
        toast('Seguimiento guardado.');
        pintar();
      } catch (err) {
        const box = $('[data-error-editar]', el);
        box.textContent = err.message;
        box.hidden = false;
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* ======================= Admin: eliminar y cargar Excel ======================= */
  if (!esAdmin) return;

  const dlgBorrar = $('[data-modal-borrar]', el);
  let borrandoId = null;
  abrirBorrar = (r) => {
    if (!r) return;
    borrandoId = r.id;
    $('[data-borrar-texto]', el).innerHTML = `
      <p>¿Eliminar esta prospección? Si vuelve a venir en un Excel, se cargará otra vez como nueva.</p>
      <ul class="modal__resumen">
        <li><span>Fecha</span><b>${esc(store.fecha(r.registrado_en))}</b></li>
        <li><span>USR</span><b>${esc(r.usr)}</b></li>
        <li><span>Cliente</span><b>${docCliente(r)}</b></li>
      </ul>`;
    dlgBorrar.showModal();
  };
  $('[data-confirmar-borrar]', el).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await store.eliminar(borrandoId);
      datos = datos.filter((r) => r.id !== borrandoId);
      dlgBorrar.close();
      toast('Prospección eliminada.');
      llenarFiltros();
      pintar();
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Carga del Excel ---------- */
  const dlgCarga = $('[data-modal-carga]', el);
  const inputArchivo = $('[data-archivo]', el);
  const previa = $('[data-previa]', el);
  const btnCargar = $('[data-confirmar-carga]', el);
  const dropzone = $('[data-dropzone]', el);
  let lectura = null;
  let nombreArchivo = '';

  $('[data-cargar]', el).addEventListener('click', () => {
    lectura = null;
    inputArchivo.value = '';
    previa.innerHTML = '';
    btnCargar.disabled = true;
    $('[data-archivo-nombre]', el).textContent = 'Elige o arrastra el Excel (SeguimientoClientes)';
    dlgCarga.showModal();
  });

  ['dragover', 'dragenter'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach((ev) => dropzone.addEventListener(ev, () => dropzone.classList.remove('is-over')));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer.files[0]) procesar(e.dataTransfer.files[0]);
  });
  inputArchivo.addEventListener('change', () => { if (inputArchivo.files[0]) procesar(inputArchivo.files[0]); });

  async function procesar(archivo) {
    nombreArchivo = archivo.name;
    $('[data-archivo-nombre]', el).textContent = archivo.name;
    btnCargar.disabled = true;
    previa.innerHTML = '<p class="resumen-nota"><span class="spinner"></span> Leyendo el archivo...</p>';
    try {
      lectura = await leerExcel(archivo);
      if (lectura.faltantes.length) {
        previa.innerHTML = `<p class="alert alert--bad"><i class="ri-error-warning-line"></i>
          <span>El archivo no tiene las columnas obligatorias: <b>${lectura.faltantes.join(', ')}</b>. ¿Es el Excel correcto?</span></p>`;
        return;
      }
      if (!lectura.filas.length) {
        previa.innerHTML = '<p class="alert alert--bad"><i class="ri-error-warning-line"></i><span>El archivo no tiene filas válidas.</span></p>';
        return;
      }
      previa.innerHTML = '<p class="resumen-nota"><span class="spinner"></span> Comparando con la base de datos...</p>';
      const r = await store.cargar(lectura.filas, nombreArchivo, { simular: true });
      previa.innerHTML = `
        <ul class="carga-resumen">
          <li><b>${r.filas}</b><span>filas válidas</span></li>
          <li class="is-ok"><b>${r.nuevos}</b><span>nuevas</span></li>
          <li><b>${r.actualizados}</b><span>ya existían (se actualizan solo los datos del sistema)</span></li>
          <li class="${r.cambios ? 'is-warn' : ''}"><b>${r.cambios}</b><span>con cambio en la última respuesta 🔔</span></li>
          <li class="${r.sin_dueno ? 'is-bad' : ''}"><b>${r.sin_dueno}</b><span>con USR no encontrado</span></li>
        </ul>
        ${r.usr_sin_dueno.length ? `<p class="alert alert--warn"><i class="ri-user-unfollow-line"></i><span>
          <b>USR no encontrado:</b> ${r.usr_sin_dueno.map((u) => `<span class="usr-chip">${esc(u)}</span>`).join(' ')}<br>
          Se cargan igual y solo tú los ves. Cuando asignes esos USR en Usuarios, pasarán a su dueño.</span></p>` : ''}
        ${lectura.errores.length ? `<p class="alert alert--bad"><i class="ri-error-warning-line"></i><span>
          <b>${lectura.errores.length} fila(s) no se cargarán</b> por datos incompletos:
          ${lectura.errores.slice(0, 5).map((x) => `fila ${x.fila} (${esc(x.motivo)})`).join(' · ')}${lectura.errores.length > 5 ? ' …' : ''}</span></p>` : ''}
        <p class="modal__nota">El Status crédito, el Analista y el Comentario que pusieron los supervisores <b>no se modifican</b>.</p>`;
      btnCargar.disabled = false;
    } catch (err) {
      previa.innerHTML = `<p class="alert alert--bad"><i class="ri-error-warning-line"></i><span>${esc(err.message)}</span></p>`;
    }
  }

  btnCargar.addEventListener('click', async () => {
    if (!lectura?.filas.length) return;
    btnCargar.disabled = true;
    const original = btnCargar.innerHTML;
    try {
      const r = await store.cargar(lectura.filas, nombreArchivo, {
        alAvanzar: (n, t) => { btnCargar.innerHTML = `<i class="ri-loader-4-line"></i> ${n} de ${t}...`; },
      });
      dlgCarga.close();
      toast(`Carga lista: ${r.nuevos} nuevas, ${r.actualizados} actualizadas${r.cambios ? `, ${r.cambios} con cambios 🔔` : ''}.`);
      datos = await store.listar();
      const [ultima] = await store.ultimasCargas(1);
      $('[data-ultima-carga]', el).innerHTML = textoUltimaCarga(ultima);
      llenarFiltros();
      pintar();
    } catch (err) {
      previa.insertAdjacentHTML('beforeend', `<p class="alert alert--bad"><i class="ri-error-warning-line"></i><span>${esc(err.message)}</span></p>`);
    } finally {
      btnCargar.innerHTML = original;
    }
  });
}

function textoUltimaCarga(c) {
  if (!c) return '<i class="ri-information-line"></i> Todavía no se ha cargado ningún Excel.';
  return `<i class="ri-history-line"></i> Última carga: <b>${esc(store.fecha(c.cargado_en))}</b>${c.archivo ? ` · ${esc(c.archivo)}` : ''}
    · ${c.nuevos} nuevas · ${c.actualizados} actualizadas · ${c.cambios} con cambios · ${c.sin_dueno} con USR no encontrado`;
}
