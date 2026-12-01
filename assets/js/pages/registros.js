/* =========================================================
   REGISTROS — formulario de prospecciones
   - Requiere sesión. Supervisor: registra a su nombre.
     Admin: elige el supervisor. Jefe y gerente: solo visualizan
     (en el Dashboard).
   - La fecha y hora las pone la base de datos al registrar.
   ========================================================= */
import { $ } from '../utils/helpers.js';
import { initHeader } from '../modules/header.js';
import { AGENCIAS } from '../data/prospecciones.js';
import { crear, fechaHora, fecha } from '../services/prospecciones.js';
import { listarSupervisores } from '../services/usuarios.js';
import { requerirSesion, cerrarSesion, puede, ROLES } from '../services/auth.js';
import { conectarDocumento, aplicarTipoDoc, opcionesTipoDoc, errorDoc } from '../utils/documento.js';

initHeader();

const form = $('[data-tool-form]');
const errorBox = $('[data-form-error]');
const okBox = $('[data-form-ok]');
const reloj = $('[data-reloj]');
const selSupervisor = $('[data-select-supervisores]');
const submitBtn = form.querySelector('button[type="submit"]');

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const showError = (msg) => {
  errorBox.textContent = msg;
  errorBox.hidden = !msg;
};

/* ---------- Agencias y documento ---------- */
$('[data-select-agencias]').insertAdjacentHTML('beforeend',
  AGENCIAS.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join(''));

const tipoDoc = $('[data-tipo-doc]', form);
const docInput = $('[data-doc]', form);
tipoDoc.innerHTML = opcionesTipoDoc('DNI');
conectarDocumento(tipoDoc, docInput);

form.querySelectorAll('[data-solo-numeros]').forEach((input) => {
  input.addEventListener('input', () => {
    const limpio = input.value.replace(/\D/g, '').slice(0, 8);
    if (limpio !== input.value) input.value = limpio;
  });
});

/* ---------- Reloj ---------- */
const tic = () => { reloj.textContent = fechaHora().slice(0, 16); };
tic();
setInterval(tic, 1000);

/* ---------- Sesión y rol ---------- */
let perfil = null;

async function iniciar() {
  perfil = await requerirSesion('login.html');
  if (!perfil) return;

  const sesion = $('[data-sesion]');
  sesion.innerHTML = `<i class="ri-user-line"></i> Conectado como <b>${esc(perfil.nombre)}</b> (${ROLES[perfil.rol]}) · <button type="button" data-salir>Cerrar sesión</button>`;
  sesion.hidden = false;
  $('[data-salir]').addEventListener('click', async () => {
    await cerrarSesion();
    window.location.replace('login.html');
  });

  if (!puede.registrar(perfil)) {
    const aviso = $('[data-solo-lectura]');
    aviso.innerHTML = `<i class="ri-eye-line"></i> <div>Tu rol (<b>${ROLES[perfil.rol]}</b>) solo puede visualizar las prospecciones. <a href="dashboard.html#prospecciones">Ir al Dashboard</a></div>`;
    aviso.hidden = false;
    return;
  }

  if (perfil.rol === 'supervisor') {
    // Registra siempre a su nombre (la base de datos también lo asegura)
    selSupervisor.innerHTML = `<option value="${esc(perfil.id)}" selected>${esc(perfil.nombre)}</option>`;
    selSupervisor.disabled = true;
    selSupervisor.required = false;
  } else {
    const supervisores = await listarSupervisores();
    selSupervisor.innerHTML = '<option value="">Selecciona el supervisor</option>' + supervisores
      .map((s) => `<option value="${esc(s.id)}">${esc(s.nombre)} · ${esc(s.zona)}</option>`).join('');
    selSupervisor.disabled = false;
    if (!supervisores.length) showError('Todavía no hay supervisores creados. Créalos en Dashboard → Usuarios.');
  }
  form.hidden = false;
}

iniciar().catch((err) => {
  console.error(err);
  showError('No se pudo cargar el formulario. Revisa tu conexión y recarga la página.');
  form.hidden = false;
});

/* ---------- Validación y registro ---------- */
const MENSAJES = {
  supervisor_id: 'Selecciona el supervisor de venta.',
  dni_asesor: 'El DNI_Asesor debe tener 8 números.',
  monto: 'Ingresa un monto válido en soles (mayor a 0).',
  agencia: 'Selecciona la agencia.',
  analista: 'Ingresa el analista asignado.',
  comentario: 'Ingresa un comentario.',
};

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  okBox.hidden = true;
  form.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));

  // Recorta espacios para que "   " no cuente como texto válido
  ['analista', 'comentario'].forEach((n) => { form[n].value = form[n].value.trim(); });

  const invalido = [...form.elements].find((el) => el.name && !el.disabled && !el.checkValidity());
  if (invalido) {
    invalido.classList.add('is-invalid');
    invalido.focus();
    showError(invalido.name === 'doc_cliente' ? errorDoc(tipoDoc.value) : MENSAJES[invalido.name] || 'Revisa los campos obligatorios.');
    return;
  }
  showError('');

  const datos = Object.fromEntries(new FormData(form));
  if (perfil?.rol === 'supervisor') datos.supervisor_id = perfil.id;

  const original = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<i class="ri-loader-4-line"></i> Guardando...';
  try {
    const registro = await crear(datos);
    okBox.innerHTML = `<i class="ri-checkbox-circle-fill"></i> Prospección registrada el <b>${esc(fecha(registro.registrado_en))}</b>.`;
    okBox.hidden = false;
    const supervisorElegido = selSupervisor.value;
    form.reset();
    if (perfil?.rol === 'supervisor') selSupervisor.value = supervisorElegido;
  } catch (err) {
    showError(err.message);
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = original;
  }
});

form.addEventListener('reset', () => {
  showError('');
  setTimeout(() => aplicarTipoDoc(tipoDoc, docInput)); // vuelve a DNI tras limpiar
  form.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
});
