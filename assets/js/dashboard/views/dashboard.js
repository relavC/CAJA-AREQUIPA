/* =========================================================
   VISTA: Dashboard (datos reales, según el rol)
   Montos y créditos desembolsados: data del sistema (FECDES / MONDES).
   Filtros: Mes · Jefe (gerente/admin) · Supervisor (gerente/admin/jefe)

   Meta del mes según lo que se esté viendo:
   · un supervisor ............ su meta
   · un jefe (o el jefe mismo) . su meta propia; si no tiene, la suma
                                 de las metas de sus supervisores
   · todo (gerente/admin) ...... suma de metas de los jefes; si no hay,
                                 suma de metas de los supervisores
   ========================================================= */
import { $, $$ } from '../../utils/helpers.js';
import { esc, soles, num, vacio } from '../ui.js';
import * as store from '../../services/prospecciones.js';
import { listarMetas, listarPerfiles, listarSupervisores } from '../../services/usuarios.js';

const MESES_GRAFICO = 6;
const COLORES = ['#1f6fd1', '#17a05d', '#f5a524', '#0b2a5b', '#13a3b5', '#8b5cf6', '#94a3b8'];

/* ---------- Fechas ---------- */
const mesActual = () => store.mesDe(new Date().toISOString());
const mesMas = (aaaamm, n) => {
  const [a, m] = aaaamm.split('-').map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const nombreMes = (aaaamm, largo = false) => {
  const [a, m] = aaaamm.split('-').map(Number);
  const txt = new Date(a, m - 1, 1).toLocaleDateString('es-PE', largo ? { month: 'long', year: 'numeric' } : { month: 'short' });
  return txt.replace('.', '').replace(' de ', ' ').replace(/^\w/, (c) => c.toUpperCase());
};

const mesCorto = (aaaamm) => `${nombreMes(aaaamm)} ${aaaamm.slice(0, 4)}`;

/* ---------- Formatos ---------- */
const pct1 = (v) => `${(v * 100).toFixed(1)}%`;
function abreviar(v) {
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${Math.round(v / 1e3)}K`;
  return String(Math.round(v));
}
/** Variación porcentual vs el mes anterior */
function variacion(actual, anterior) {
  if (!anterior && !actual) return { txt: '—', clase: 'neutro' };
  if (!anterior) return { txt: 'Nuevo', clase: 'sube' };
  const v = (actual - anterior) / anterior;
  return { txt: `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`, clase: v > 0 ? 'sube' : v < 0 ? 'baja' : 'neutro' };
}
/** Variación en puntos porcentuales (para el cumplimiento) */
function variacionPts(actual, anterior) {
  if (actual == null || anterior == null) return { txt: '—', clase: 'neutro' };
  const v = (actual - anterior) * 100;
  return { txt: `${v >= 0 ? '+' : ''}${v.toFixed(1)} pts`, clase: v > 0 ? 'sube' : v < 0 ? 'baja' : 'neutro' };
}
const flecha = (c) => (c === 'sube' ? '▲' : c === 'baja' ? '▼' : '•');
const chipVar = (v, extra = '') => `<span class="dg-var dg-var--${v.clase}">${flecha(v.clase)} ${esc(v.txt)}</span>${extra ? ` <small>${extra}</small>` : ''}`;

/** "C- REFERIDO" → "Referido" · "R- EN EVALUACIÓN (Sistema)" → "En evaluación" */
function etiquetaRespuesta(v) {
  if (!v) return 'Sin respuesta';
  const t = String(v).replace(/^[A-Z]\s*-\s*/i, '').replace(/\(sistema\)/i, '').trim().toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Sin respuesta';
}

/* ---------- Cálculos ---------- */
const desembolsadosDel = (lista, mes) => lista.filter((r) => r.fecha_desembolso && Number(r.monto_desembolsado) > 0
  && store.mesDe(r.fecha_desembolso) === mes);
const suma = (lista) => lista.reduce((a, r) => a + (Number(r.monto_desembolsado) || 0), 0);
/** Registrado o desembolsado en el mes (igual que Prospecciones por defecto) */
const delMes = (r, mes) => store.mesDe(r.registrado_en) === mes || (!!r.fecha_desembolso && store.mesDe(r.fecha_desembolso) === mes);

function indicadores(lista, mes, meta) {
  const des = desembolsadosDel(lista, mes);
  const monto = suma(des);
  return {
    monto, creditos: des.length, ticket: des.length ? monto / des.length : 0,
    cumplimiento: meta ? monto / meta : null,
    registrados: lista.filter((r) => store.mesDe(r.registrado_en) === mes).length,
  };
}

export async function render(el, { perfil, vigente }) {
  const global = ['admin', 'gerente'].includes(perfil.rol);
  const esJefe = perfil.rol === 'jefe';
  const [datos, perfiles, supsJefe] = await Promise.all([
    store.listar(),
    global ? listarPerfiles() : Promise.resolve([]),
    esJefe ? listarSupervisores() : Promise.resolve([]),
  ]);
  if (!vigente()) return;

  const jefes = perfiles.filter((p) => p.rol === 'jefe' && p.activo);
  const todosSups = global ? perfiles.filter((p) => p.rol === 'supervisor' && p.activo) : supsJefe;
  const sel = { mes: mesActual(), jefe: '', sup: '' };
  const metasCache = {};
  const metasDe = async (mes) => (metasCache[mes] ??= await listarMetas(mes));

  const zonasDeJefe = (id) => jefes.find((j) => j.id === id)?.zonas || [];
  /** Supervisores que se pueden elegir con el jefe seleccionado */
  const supsVisibles = () => (sel.jefe ? todosSups.filter((s) => zonasDeJefe(sel.jefe).includes(s.zona)) : todosSups);
  /** Registros dentro de los filtros Jefe / Supervisor */
  const enAlcance = (r) => (!sel.jefe || zonasDeJefe(sel.jefe).includes(r.zona)) && (!sel.sup || r.dueno_id === sel.sup);

  /** Meta de lo que se está viendo */
  function metaActual(metas) {
    const de = (id) => metas[id] || 0;
    const sumaSups = (lista) => lista.reduce((a, s) => a + de(s.id), 0);
    if (sel.sup) return { monto: de(sel.sup), detalle: 'Meta del supervisor' };
    if (perfil.rol === 'supervisor') return { monto: de(perfil.id), detalle: 'Tu meta' };
    if (esJefe) return de(perfil.id) ? { monto: de(perfil.id), detalle: 'Tu meta propia' } : { monto: sumaSups(todosSups), detalle: 'Suma de tus supervisores' };
    if (sel.jefe) return de(sel.jefe) ? { monto: de(sel.jefe), detalle: 'Meta del jefe' } : { monto: sumaSups(supsVisibles()), detalle: 'Suma de sus supervisores' };
    const sumaJefes = jefes.reduce((a, j) => a + de(j.id), 0);
    return sumaJefes ? { monto: sumaJefes, detalle: 'Suma de metas de los jefes' } : { monto: sumaSups(todosSups), detalle: 'Suma de metas de los supervisores' };
  }

  /** Ranking según lo que se está viendo: jefes → supervisores → analistas */
  function ranking(lista, metas) {
    const des = desembolsadosDel(lista, sel.mes);
    if (global && !sel.jefe && !sel.sup) {
      return {
        titulo: 'Ranking de jefes zonales',
        filas: jefes.map((j) => {
          const propios = des.filter((r) => j.zonas.includes(r.zona));
          const meta = metas[j.id] || todosSups.filter((s) => j.zonas.includes(s.zona)).reduce((a, s) => a + (metas[s.id] || 0), 0);
          const monto = suma(propios);
          return { nombre: j.nombre, sub: j.zonas.join(' · ') || 'Sin zonas', monto, creditos: propios.length, avance: meta ? monto / meta : null };
        }),
      };
    }
    if ((global || esJefe) && !sel.sup) {
      return {
        titulo: 'Ranking de supervisores',
        filas: supsVisibles().map((s) => {
          const propios = des.filter((r) => r.dueno_id === s.id);
          const monto = suma(propios);
          return { nombre: s.nombre, sub: s.zona || '', monto, creditos: propios.length, avance: metas[s.id] ? monto / metas[s.id] : null };
        }),
      };
    }
    const porAnalista = {};
    des.forEach((r) => {
      const k = r.analista || 'Sin analista';
      porAnalista[k] ??= { nombre: k, sub: 'Analista', monto: 0, creditos: 0 };
      porAnalista[k].monto += Number(r.monto_desembolsado);
      porAnalista[k].creditos += 1;
    });
    const total = suma(des) || 1;
    return { titulo: 'Ranking de analistas', participacion: true,
      filas: Object.values(porAnalista).map((a) => ({ ...a, avance: a.monto / total })) };
  }

  /** Abre Prospecciones con filtros listos */
  function irAProspecciones(filtros) {
    const supNombre = sel.sup ? todosSups.find((s) => s.id === sel.sup)?.nombre : '';
    const zonas = sel.jefe ? zonasDeJefe(sel.jefe) : [];
    store.prepararFiltros({ mes: sel.mes, segun: 'ambos', ...(supNombre ? { supervisor: supNombre } : {}),
      ...(zonas.length === 1 ? { zona: zonas[0] } : {}), ...filtros });
    location.hash = '#prospecciones';
  }

  async function pintar() {
    const mesAnt = mesMas(sel.mes, -1);
    const [metas, metasAnt] = await Promise.all([metasDe(sel.mes), metasDe(mesAnt)]);
    if (!vigente()) return;

    const lista = datos.filter(enAlcance);
    const meta = metaActual(metas);
    const metaAnt = metaActual(metasAnt);
    const act = indicadores(lista, sel.mes, meta.monto);
    const ant = indicadores(lista, mesAnt, metaAnt.monto);

    // Evolución: 6 meses, cada uno junto al mes anterior
    const meses = Array.from({ length: MESES_GRAFICO }, (_, i) => mesMas(sel.mes, i - MESES_GRAFICO + 1));
    const serie = meses.map((m) => ({ mes: m, actual: suma(desembolsadosDel(lista, m)), anterior: suma(desembolsadosDel(lista, mesMas(m, -1))) }));
    const tope = Math.max(...serie.flatMap((x) => [x.actual, x.anterior]), 1);
    const vsAnt = variacion(act.monto, ant.monto);

    // Créditos por estado (ULTRES) del mes
    const delPeriodo = lista.filter((r) => delMes(r, sel.mes));
    const grupos = {};
    delPeriodo.forEach((r) => {
      const k = etiquetaRespuesta(r.ultima_respuesta);
      grupos[k] ??= { etiqueta: k, n: 0, crudos: {} };
      grupos[k].n += 1;
      grupos[k].crudos[r.ultima_respuesta || '__vacia'] = (grupos[k].crudos[r.ultima_respuesta || '__vacia'] || 0) + 1;
    });
    let estados = Object.values(grupos).sort((a, b) => b.n - a.n);
    if (estados.length > 6) {
      const resto = estados.slice(5);
      estados = [...estados.slice(0, 5), { etiqueta: 'Otros', n: resto.reduce((a, x) => a + x.n, 0), crudos: {} }];
    }
    const totalEstados = delPeriodo.length;
    let acum = 0;
    const gradiente = totalEstados
      ? estados.map((x, i) => { const de = acum; acum += (x.n / totalEstados) * 100; return `${COLORES[i % COLORES.length]} ${de}% ${acum}%`; }).join(', ')
      : '#e5e9f0 0 100%';

    // Ranking
    const rk = ranking(lista, metas);
    const filasRk = rk.filas.sort((a, b) => b.monto - a.monto).slice(0, 5);
    const topeRk = Math.max(...filasRk.map((x) => x.monto), 1);

    // Alertas comerciales (mismo criterio que Prospecciones, mes elegido)
    const porDesembolsar = delPeriodo.filter((r) => /POR\s+DESEMBOLSAR/i.test(r.ultima_respuesta || ''));
    const valorPorDes = Object.entries(porDesembolsar.reduce((a, r) => ({ ...a, [r.ultima_respuesta]: (a[r.ultima_respuesta] || 0) + 1 }), {}))
      .sort((a, b) => b[1] - a[1])[0]?.[0];
    const alertas = [
      { clase: 'roja', icono: 'ri-alarm-warning-fill', texto: 'Créditos referidos +24 h sin desembolso', n: delPeriodo.filter(store.conAlerta).length, filtros: { ver: 'alerta' } },
      { clase: 'naranja', icono: 'ri-error-warning-fill', texto: 'Sin status del SDV (falta seguimiento)', n: delPeriodo.filter((r) => !r.estado_credito).length, filtros: { estado: '__vacio' } },
      { clase: 'azul', icono: 'ri-information-fill', texto: 'Por desembolsar (según el sistema)', n: porDesembolsar.length, filtros: valorPorDes ? { respuesta: valorPorDes } : null },
      { clase: 'amarilla', icono: 'ri-notification-3-fill', texto: 'Con cambios del sistema 🔔', n: delPeriodo.filter((r) => r.cambio_pendiente).length, filtros: { ver: 'cambios' } },
    ];

    const titulo = global ? 'Dashboard Gerencial' : esJefe ? 'Dashboard Zonal' : 'Mi Dashboard';
    const cump = act.cumplimiento;
    const anillo = Math.min(cump ?? 0, 1) * 100;

    el.innerHTML = `
      <section class="dg-hero">
        <div class="dg-hero__titulo">
          <i class="ri-vip-crown-2-fill"></i>
          <div><h2>${titulo}</h2><p>Resultados y evolución del negocio</p></div>
        </div>
        <div class="dg-hero__filtros">
          <label class="dg-pill" title="Mes"><i class="ri-calendar-2-line"></i>
            <input type="month" value="${sel.mes}" max="${mesActual()}" data-sel="mes" aria-label="Mes" /></label>
          ${global ? `<label class="dg-pill" title="Jefe zonal"><i class="ri-team-line"></i>
            <select data-sel="jefe" aria-label="Jefe zonal"><option value="">Todos los jefes</option>
              ${jefes.map((j) => `<option value="${esc(j.id)}"${j.id === sel.jefe ? ' selected' : ''}>${esc(j.nombre)}</option>`).join('')}
            </select></label>` : ''}
          ${global || esJefe ? `<label class="dg-pill" title="Supervisor"><i class="ri-user-line"></i>
            <select data-sel="sup" aria-label="Supervisor"><option value="">Todos los supervisores</option>
              ${supsVisibles().map((s) => `<option value="${esc(s.id)}"${s.id === sel.sup ? ' selected' : ''}>${esc(s.nombre)}</option>`).join('')}
            </select></label>` : ''}
        </div>
      </section>

      <section class="dg-kpis">
        <article class="dg-kpi">
          <span class="dg-kpi__ico dg-kpi__ico--oro"><i class="ri-coins-fill"></i></span>
          <div><small>Monto desembolsado</small><strong>${soles(act.monto)}</strong>${chipVar(vsAnt, 'vs. mes anterior')}</div>
        </article>
        <article class="dg-kpi">
          <span class="dg-kpi__ico"><i class="ri-focus-3-line"></i></span>
          <div><small>Meta del mes</small><strong>${meta.monto ? soles(meta.monto) : '—'}</strong>
            <span class="dg-kpi__hint">${meta.monto ? esc(meta.detalle) : 'Sin meta asignada'}</span></div>
        </article>
        <article class="dg-kpi dg-kpi--cumple">
          <span class="dg-anillo" style="--p:${anillo}"><b>${cump == null ? '—' : pct1(cump)}</b></span>
          <div><small>Cumplimiento</small>${chipVar(variacionPts(cump, ant.cumplimiento))}
            <span class="dg-kpi__hint">${meta.monto ? (cump >= 1 ? '¡Meta cumplida!' : `Faltan ${soles(meta.monto - act.monto)}`) : 'Asigna la meta del mes'}</span></div>
        </article>
        <article class="dg-kpi">
          <span class="dg-kpi__ico"><i class="ri-file-text-fill"></i></span>
          <div><small>Créditos desembolsados</small><strong>${num(act.creditos)}</strong>${chipVar(variacion(act.creditos, ant.creditos))}</div>
        </article>
        <article class="dg-kpi">
          <span class="dg-kpi__ico"><i class="ri-line-chart-fill"></i></span>
          <div><small>Ticket promedio</small><strong>${soles(act.ticket)}</strong>${chipVar(variacion(act.ticket, ant.ticket))}</div>
        </article>
      </section>

      <div class="dg-fila dg-fila--evolucion">
        <section class="dg-panel">
          <header class="dg-panel__head"><h3><i class="ri-bar-chart-fill"></i> Evolución de desembolsos</h3>
            <span class="dg-leyenda"><i style="background:#1f5fbf"></i>Mes <i style="background:#9cc3f5"></i>Mes anterior</span></header>
          <div class="dg-evolucion">
            <div class="dg-barras">
              ${serie.map((x) => `
                <div class="dg-barras__mes${x.mes === sel.mes ? ' is-actual' : ''}">
                  <div class="dg-barras__par">
                    <span class="dg-barra" style="height:${(x.actual / tope) * 100}%" title="${nombreMes(x.mes, true)}: ${soles(x.actual)}"><em>${x.actual ? abreviar(x.actual) : '0'}</em></span>
                    <span class="dg-barra dg-barra--ant" style="height:${(x.anterior / tope) * 100}%" title="${nombreMes(mesMas(x.mes, -1), true)}: ${soles(x.anterior)}"><em>${x.anterior ? abreviar(x.anterior) : ''}</em></span>
                  </div>
                  <span class="dg-barras__lbl">${nombreMes(x.mes)}</span>
                </div>`).join('')}
            </div>
            <aside class="dg-comparar">
              <div><small>vs. Mes anterior</small>
                <strong class="dg-var--${vsAnt.clase}">${flecha(vsAnt.clase)} ${esc(vsAnt.txt)}</strong>
                <span>${act.monto - ant.monto >= 0 ? '+' : '−'}${soles(Math.abs(act.monto - ant.monto))}</span></div>
              <div><small>vs. Meta</small>
                <strong class="${cump == null ? '' : cump >= 1 ? 'dg-var--sube' : 'dg-var--baja'}">${cump == null ? '—' : pct1(cump)}</strong>
                <span>${meta.monto ? (act.monto >= meta.monto ? `Superada por ${soles(act.monto - meta.monto)}` : `Faltan ${soles(meta.monto - act.monto)}`) : 'Sin meta'}</span></div>
            </aside>
          </div>
        </section>

        <section class="dg-panel">
          <header class="dg-panel__head"><h3><i class="ri-trophy-fill"></i> ${rk.titulo}</h3></header>
          ${filasRk.length && filasRk.some((x) => x.monto) ? `
            <ol class="dg-ranking">
              ${filasRk.map((x, i) => `
                <li>
                  <span class="dg-medalla dg-medalla--${i + 1}">${i + 1}</span>
                  <div class="dg-ranking__info"><b>${esc(x.nombre)}</b><small>${esc(x.sub)} · ${num(x.creditos)} crédito(s)</small>
                    <span class="dg-ranking__barra"><i style="width:${(x.monto / topeRk) * 100}%"></i></span></div>
                  <strong>${soles(x.monto)}</strong>
                  <span class="dg-ranking__pct" title="${rk.participacion ? 'Participación en el total' : 'Avance de su meta'}">${x.avance == null ? 'Sin meta' : pct1(x.avance).replace('.0%', '%')}</span>
                </li>`).join('')}
            </ol>`
            : vacio('ri-trophy-line', 'Aún no hay desembolsos este mes', 'El ranking aparece cuando el sistema registra desembolsos.')}
        </section>
      </div>

      <div class="dg-fila dg-fila--3">
        <section class="dg-panel">
          <header class="dg-panel__head"><h3><i class="ri-pie-chart-2-fill"></i> Créditos por estado</h3><span class="dg-nota">Última respuesta del sistema</span></header>
          <div class="dg-dona">
            <div class="dg-dona__grafico" style="background:conic-gradient(${gradiente})"><span><b>${num(totalEstados)}</b>Total</span></div>
            <ul class="dg-dona__lista">
              ${estados.map((x, i) => `
                <li><i style="background:${COLORES[i % COLORES.length]}"></i><span>${esc(x.etiqueta)}</span>
                  <b>${totalEstados ? Math.round((x.n / totalEstados) * 100) : 0}%</b><small>${num(x.n)}</small></li>`).join('')
                || '<li class="muted">Sin registros este mes</li>'}
            </ul>
          </div>
        </section>

        <section class="dg-panel">
          <header class="dg-panel__head"><h3><i class="ri-line-chart-line"></i> Comparativo mensual</h3></header>
          <div class="dg-tabla-wrap"><table class="dg-tabla">
            <thead><tr><th>Indicador</th><th>${mesCorto(mesAnt)}</th><th>${mesCorto(sel.mes)}</th><th>Variación</th></tr></thead>
            <tbody>
              <tr><td>Monto desembolsado</td><td>${soles(ant.monto)}</td><td>${soles(act.monto)}</td><td>${chipVar(vsAnt)}</td></tr>
              <tr><td>Créditos desembolsados</td><td>${num(ant.creditos)}</td><td>${num(act.creditos)}</td><td>${chipVar(variacion(act.creditos, ant.creditos))}</td></tr>
              <tr><td>Ticket promedio</td><td>${soles(ant.ticket)}</td><td>${soles(act.ticket)}</td><td>${chipVar(variacion(act.ticket, ant.ticket))}</td></tr>
              <tr><td>Cumplimiento</td><td>${ant.cumplimiento == null ? '—' : pct1(ant.cumplimiento)}</td><td>${cump == null ? '—' : pct1(cump)}</td><td>${chipVar(variacionPts(cump, ant.cumplimiento))}</td></tr>
              <tr><td>Prospecciones registradas</td><td>${num(ant.registrados)}</td><td>${num(act.registrados)}</td><td>${chipVar(variacion(act.registrados, ant.registrados))}</td></tr>
            </tbody>
          </table></div>
        </section>

        <section class="dg-panel">
          <header class="dg-panel__head"><h3><i class="ri-notification-4-fill"></i> Alertas comerciales</h3><span class="dg-nota">Clic para ver</span></header>
          <ul class="dg-alertas">
            ${alertas.map((a, i) => `
              <li><button type="button" class="dg-alerta dg-alerta--${a.clase}" data-alerta="${i}" ${a.filtros && a.n ? '' : 'disabled'}>
                <i class="${a.icono}"></i><span>${esc(a.texto)}</span><b>${num(a.n)}</b><i class="ri-arrow-right-s-line"></i>
              </button></li>`).join('')}
          </ul>
        </section>
      </div>

      <section class="dg-banda">
        <i class="ri-line-chart-fill"></i>
        ${meta.monto
          ? `<p>${cump >= 1 ? '¡Meta cumplida! Llegamos al' : '¡Estamos en'} <b>${pct1(cump)}</b> de cumplimiento de la meta${cump >= 1 ? '.' : '!'}</p><span>Sigamos impulsando los resultados.</span>`
          : `<p>Aún no hay meta para ${esc(nombreMes(sel.mes, true))}.</p><span>${global || esJefe ? 'Asígnala en <a href="#metas">Metas</a> para ver el cumplimiento.' : 'Tu jefe zonal la asignará.'}</span>`}
      </section>`;

    $$('[data-sel]', el).forEach((c) => c.addEventListener('change', () => {
      const k = c.dataset.sel;
      if (k === 'mes' && !c.value) return;
      sel[k] = c.value;
      if (k === 'jefe' && sel.sup && !supsVisibles().some((s) => s.id === sel.sup)) sel.sup = '';
      el.querySelector('.dg-kpis').style.opacity = '0.5';
      pintar();
    }));
    $$('[data-alerta]', el).forEach((b) => b.addEventListener('click', () => {
      const a = alertas[Number(b.dataset.alerta)];
      if (a.filtros) irAProspecciones(a.filtros);
    }));

    const subt = document.querySelector('[data-view-subtitle]');
    if (subt) subt.textContent = `${nombreMes(sel.mes, true)} · ${subt.dataset.alcance || ''}`;
  }

  await pintar();
}
