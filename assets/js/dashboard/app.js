/* =========================================================
   DASHBOARD — arranque, menú por rol y navegación
   Roles: supervisor · jefe · gerente · admin
   (ver docs/ROLES-Y-ACCESOS.md). La base de datos vuelve a
   validar cada permiso, el menú solo ordena lo que se muestra.
   ========================================================= */
import { $, $$ } from '../utils/helpers.js';
import { requerirSesion, cerrarSesion, ROLES } from '../services/auth.js';
import { esc, toast, cargando, vacio } from './ui.js';
import * as vDashboard from './views/dashboard.js';
import * as vProspecciones from './views/prospecciones.js';
import * as vMetas from './views/metas.js';
import * as vUsuarios from './views/usuarios.js';
import * as vZonas from './views/zonas.js';

const TODOS = ['admin', 'gerente', 'jefe', 'supervisor'];

const RUTAS = {
  dashboard:     { titulo: 'Dashboard',     icono: 'ri-dashboard-3-line', roles: TODOS, vista: vDashboard },
  prospecciones: { titulo: 'Prospecciones', icono: 'ri-file-list-3-line', roles: TODOS, vista: vProspecciones },
  metas:         { titulo: 'Metas',         icono: 'ri-flag-2-line',      roles: ['admin', 'gerente', 'jefe'], vista: vMetas },
  usuarios:      { titulo: 'Usuarios',      icono: 'ri-team-line',        roles: ['admin'], vista: vUsuarios },
  zonas:         { titulo: 'Zonas',         icono: 'ri-map-pin-2-line',   roles: ['admin'], vista: vZonas },
};

// Enlaces antiguos (#registros, #resumen) siguen funcionando
const ALIAS = { registros: 'prospecciones', resumen: 'dashboard' };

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

let perfil = null;

const rutasPermitidas = () => Object.entries(RUTAS).filter(([, r]) => r.roles.includes(perfil.rol));

const enlace = (href, icono, texto, extra = '') =>
  `<a href="${href}" class="sidebar__link" title="${texto}" ${extra}><i class="${icono}"></i><span>${texto}</span></a>`;

function construirMenu() {
  const vistas = rutasPermitidas().map(([id, r]) => enlace(`#${id}`, r.icono, r.titulo, `data-ruta="${id}"`));
  el.menu.innerHTML = '<div class="sidebar__group">General</div>' + vistas.join('') +
    // La página de inicio (portal) solo la ve el admin
    (perfil.rol === 'admin' ? `<div class="sidebar__group">Portal</div>${enlace('../index.html', 'ri-home-4-line', 'Inicio')}` : '');
  $('[data-logo]').href = perfil.rol === 'admin' ? '../index.html' : '#dashboard';
}

/* ---------- Barra lateral compacta (solo íconos) ---------- */
const CLAVE_COMPACTA = 'sej_sidebar_compacta';
function aplicarCompacta(compacta) {
  el.app.classList.toggle('app--compacta', compacta);
  const btn = $('[data-sidebar-colapsar]');
  btn.innerHTML = `<i class="${compacta ? 'ri-menu-unfold-line' : 'ri-menu-fold-line'}"></i>`;
  btn.title = compacta ? 'Mostrar menú' : 'Ocultar menú';
  btn.setAttribute('aria-label', btn.title);
}
$('[data-sidebar-colapsar]').addEventListener('click', () => {
  const compacta = !el.app.classList.contains('app--compacta');
  aplicarCompacta(compacta);
  try { localStorage.setItem(CLAVE_COMPACTA, compacta ? '1' : '0'); } catch { /* sin almacenamiento */ }
});
try { aplicarCompacta(localStorage.getItem(CLAVE_COMPACTA) === '1'); } catch { /* sin almacenamiento */ }

let turno = 0; // evita que una vista lenta pise a otra más reciente

async function mostrarVista() {
  const permitidas = Object.fromEntries(rutasPermitidas());
  let id = location.hash.replace('#', '') || 'dashboard';
  id = ALIAS[id] || id;
  if (!permitidas[id]) id = 'dashboard';
  const ruta = permitidas[id];

  $$('[data-ruta]', el.menu).forEach((a) => a.classList.toggle('is-active', a.dataset.ruta === id));
  el.titulo.textContent = ruta.titulo;
  el.subtitulo.textContent = el.subtitulo.dataset.alcance = alcance();
  document.title = `${ruta.titulo} | SEJ Partners`;
  cerrarSidebar();

  const miTurno = ++turno;
  el.vista.innerHTML = `<section class="panel">${cargando()}</section>`;
  try {
    await ruta.vista.render(el.vista, { perfil, toast, vigente: () => miTurno === turno });
  } catch (err) {
    console.error(err);
    if (miTurno !== turno) return;
    el.vista.innerHTML = `<section class="panel">${vacio('ri-error-warning-line', 'No se pudo cargar la información', esc(err.message),
      '<button class="btn btn--primary btn--sm" data-reintentar><i class="ri-refresh-line"></i> Reintentar</button>')}</section>`;
    $('[data-reintentar]', el.vista)?.addEventListener('click', mostrarVista);
  }
}

/** Texto bajo el título: qué datos está viendo este usuario */
function alcance() {
  switch (perfil.rol) {
    case 'supervisor': return `Tus prospecciones${perfil.usrs.length ? ` (${perfil.usrs.join(', ')})` : ''} · ${perfil.zona}`;
    case 'jefe': return perfil.zonas.length ? `${perfil.zonas.length === 1 ? 'Zona' : 'Zonas'} ${perfil.zonas.join(', ')}` : 'Sin zonas asignadas';
    default: return 'Todas las zonas';
  }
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
async function iniciar() {
  perfil = await requerirSesion('login.html');
  if (!perfil) return;

  $('[data-user-name]').textContent = perfil.nombre;
  $('[data-user-role]').textContent = ROLES[perfil.rol]
    + (perfil.rol === 'jefe' ? ` · ${perfil.zonas.length} zona(s)` : perfil.zona ? ` · ${perfil.zona}` : '');
  $('[data-user-initials]').textContent = perfil.nombre.split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  $('[data-logout]').addEventListener('click', async () => {
    await cerrarSesion();
    window.location.replace('login.html');
  });

  construirMenu();
  window.addEventListener('hashchange', mostrarVista);
  el.loading.classList.add('is-hidden');
  el.app.hidden = false;
  mostrarVista();
}

iniciar().catch((err) => {
  console.error(err);
  el.loading.innerHTML = `<p style="color:#b42318;font-weight:600">No se pudo iniciar: ${esc(err.message)}</p>
    <a class="btn btn--primary btn--sm" href="login.html">Ir al login</a>`;
});
