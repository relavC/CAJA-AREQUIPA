/* =========================================================
   DASHBOARD (sin base de datos todavía)
   Acceso temporal: admin / admin.
   Vistas: Resumen (datos reales de las prospecciones) y
   Prospecciones (tabla con CRUD).
   La versión conectada a Supabase quedó en app.supabase.js
   para retomarla cuando se implemente la base de datos y roles.
   ========================================================= */
import { $, $$ } from '../utils/helpers.js';
import { requerirSesion, cerrarSesion } from '../services/auth-local.js';
import * as vResumen from './views/resumen-prospecciones.js';
import * as vProspecciones from './views/prospecciones.js';

const RUTAS = {
  resumen:       { titulo: 'Resumen',       icono: 'ri-dashboard-3-line', render: vResumen.render },
  prospecciones: { titulo: 'Prospecciones', icono: 'ri-file-list-3-line', render: vProspecciones.render },
};

// Enlaces antiguos (#registros) siguen funcionando
const ALIAS = { registros: 'prospecciones' };

/* ---------- Elementos ---------- */
const el = {
  app: $('[data-app]'),
  loading: $('[data-loading]'),
  menu: $('[data-menu]'),
  vista: $('[data-view]'),
  titulo: $('[data-view-title]'),
  subtitulo: $('[data-view-subtitle]'),
  sidebar: $('[data-sidebar]'),
  overlay: $('[data-sidebar-overlay]'),
};

function construirMenu() {
  el.menu.innerHTML = '<div class="sidebar__group">General</div>' +
    Object.entries(RUTAS).map(([id, r]) =>
      `<a href="#${id}" class="sidebar__link" data-ruta="${id}"><i class="${r.icono}"></i>${r.titulo}</a>`).join('') + `
    <div class="sidebar__group">Portal</div>
    <a href="../index.html" class="sidebar__link"><i class="ri-home-4-line"></i>Inicio</a>
    <a href="registros.html" class="sidebar__link"><i class="ri-file-edit-line"></i>Registros</a>`;
}

function mostrarVista() {
  let id = location.hash.replace('#', '') || 'resumen';
  id = ALIAS[id] || id;
  if (!RUTAS[id]) id = 'resumen';
  const ruta = RUTAS[id];
  $$('[data-ruta]', el.menu).forEach((a) => a.classList.toggle('is-active', a.dataset.ruta === id));
  el.titulo.textContent = ruta.titulo;
  el.subtitulo.textContent = new Date().toLocaleDateString('es-PE', { month: 'long', year: 'numeric' });
  document.title = `${ruta.titulo} | SEJ Partners`;
  cerrarSidebar();
  ruta.render(el.vista);
}

/* ---------- Sidebar móvil ---------- */
function cerrarSidebar() {
  el.sidebar.classList.remove('is-open');
  el.overlay.classList.remove('is-visible');
}
$('[data-sidebar-toggle]').addEventListener('click', () => {
  el.sidebar.classList.add('is-open');
  el.overlay.classList.add('is-visible');
});
el.overlay.addEventListener('click', cerrarSidebar);

/* ---------- Arranque ---------- */
const perfil = requerirSesion('login.html');
if (perfil) {
  $('[data-user-name]').textContent = perfil.nombre;
  $('[data-user-role]').textContent = 'Administrador';
  $('[data-user-initials]').textContent = 'AD';
  $('[data-logout]').addEventListener('click', () => {
    cerrarSesion();
    window.location.replace('login.html');
  });

  construirMenu();
  window.addEventListener('hashchange', mostrarVista);
  el.loading.classList.add('is-hidden');
  el.app.hidden = false;
  mostrarVista();
}
