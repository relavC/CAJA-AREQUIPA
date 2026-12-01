/* =========================================================
   LOGIN — ingreso con DNI y contraseña (Supabase)
   ========================================================= */
import { $ } from '../utils/helpers.js';
import { iniciarSesion, obtenerPerfil } from '../services/auth.js';

const form = $('[data-login-form]');
const errorBox = $('[data-login-error]');
const toggle = $('[data-toggle-pass]');
const passInput = $('#loginPass');
const dniInput = $('#loginUser');
const submitBtn = form?.querySelector('button[type="submit"]');

// A dónde volver después de ingresar (solo páginas de esta carpeta)
const volver = (() => {
  const v = new URLSearchParams(location.search).get('volver') || '';
  return /^[a-z0-9-]+\.html(#[a-z-]*)?$/i.test(v) ? v : 'dashboard.html';
})();

const showError = (msg) => {
  errorBox.textContent = msg;
  errorBox.hidden = !msg;
};

// Si ya tiene sesión, entra directo
obtenerPerfil().then((perfil) => {
  if (perfil) window.location.replace(volver);
}).catch(() => { /* sin conexión: se muestra el formulario */ });

// DNI: solo números
dniInput?.addEventListener('input', () => {
  const v = dniInput.value.replace(/\D/g, '').slice(0, 8);
  if (v !== dniInput.value) dniInput.value = v;
});

// Mostrar / ocultar contraseña
toggle?.addEventListener('click', () => {
  const visible = passInput.type === 'text';
  passInput.type = visible ? 'password' : 'text';
  toggle.innerHTML = `<i class="ri-eye${visible ? '' : '-off'}-line"></i>`;
  toggle.setAttribute('aria-label', visible ? 'Mostrar contraseña' : 'Ocultar contraseña');
});

form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const dni = dniInput.value.trim();
  const password = passInput.value;

  if (!/^\d{8}$/.test(dni)) return showError('Ingresa tu DNI (8 números).');
  if (!password) return showError('Ingresa tu contraseña.');

  showError('');
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<i class="ri-loader-4-line"></i> Ingresando...';
  try {
    await iniciarSesion(dni, password);
    window.location.href = volver;
  } catch (err) {
    showError(err.message);
    submitBtn.disabled = false;
    submitBtn.innerHTML = '<i class="ri-login-box-line"></i> Ingresar';
  }
});
