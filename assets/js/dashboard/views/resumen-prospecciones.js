/* =========================================================
   VISTA: Resumen (datos reales, según el rol)
   - Monto desembolsado: data del sistema (FECDES / MONDES del Excel)
   - Meta del mes: supervisor → la suya · jefe → su meta propia
     · gerente/admin → global (suma de metas de los jefes; si no
     hay, suma de metas de los supervisores)
   - % de avance, créditos prospectados (sin Perdido)
   - Desembolsos de los últimos 6 meses
   - Top 3 analistas: supervisor → los de sus registros · resto → global
   - Gerente y admin: avance por jefe zonal (suma de sus zonas)
   ========================================================= */
import { $ } from '../../utils/helpers.js';
import { esc, soles, num, pct, kpi, barra, vacio } from '../ui.js';
import * as store from '../../services/prospecciones.js';
import { listarMetas, listarPerfiles } from '../../services/usuarios.js';
import { puede } from '../../services/auth.js';

const MESES_GRAFICO = 6;

const mesActual = () => store.mesDe(new Date().toISOString());

const nombreMes = (aaaamm, largo = false) => {
  const [a, m] = aaaamm.split('-').map(Number);
  const txt = new Date(a, m - 1, 1).toLocaleDateString('es-PE', largo ? { month: 'long', year: 'numeric' } : { month: 'short' });
  return txt.replace('.', '').replace(/^\w/, (c) => c.toUpperCase());
};

/** Los N meses que terminan en aaaamm (incluido), del más antiguo al más reciente */
function mesesHasta(aaaamm, n) {
  const [a, m] = aaaamm.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(a, m - 1 - (n - 1 - i), 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

/** 1 250 000 -> '1.3M' · 45 000 -> '45K' */
function abreviar(v) {
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${Math.round(v / 1e3)}K`;
  return String(Math.round(v));
}

/* ---------- Cálculos sobre las prospecciones visibles ---------- */
export function calcular(registros, mes) {
  // Desembolsos según el sistema (FECDES / MONDES)
  const desembolsados = registros.filter((r) => r.fecha_desembolso && Number(r.monto_desembolsado) > 0);
  const delMes = desembolsados.filter((r) => store.mesDe(r.fecha_desembolso) === mes);
  const suma = (lista) => lista.reduce((a, r) => a + (Number(r.monto_desembolsado) || 0), 0);
  return {
    montoDesembolsado: suma(delMes),
    creditosDesembolsados: delMes.length,
    prospectados: registros.filter((r) => store.mesDe(r.registrado_en) === mes && !store.ESTADOS_CAIDOS.includes(r.estado_credito)).length,
    porMes: mesesHasta(mes, MESES_GRAFICO).map((m) => ({
      mes: m, monto: suma(desembolsados.filter((r) => store.mesDe(r.fecha_desembolso) === m)),
    })),
  };
}

/** Avance de cada jefe zonal: suma de los desembolsos de sus zonas vs su meta propia */
function avancePorJefe(perfiles, metas, registros, mes) {
  return perfiles.filter((p) => p.rol === 'jefe' && p.activo).map((j) => {
    const zonas = j.zonas || [];
    const delJefe = registros.filter((r) => zonas.includes(r.zona) && r.fecha_desembolso
      && store.mesDe(r.fecha_desembolso) === mes && Number(r.monto_desembolsado) > 0);
    const monto = delJefe.reduce((a, r) => a + Number(r.monto_desembolsado), 0);
    const meta = metas[j.id] || 0;
    return { jefe: j, zonas, monto, creditos: delJefe.length, meta, avance: meta ? monto / meta : null };
  }).sort((a, b) => (b.avance ?? -1) - (a.avance ?? -1) || b.monto - a.monto);
}

/** Meta del mes que corresponde al rol */
function metaDelRol(perfil, metas, perfiles) {
  if (perfil.rol === 'supervisor' || perfil.rol === 'jefe') {
    return { monto: metas[perfil.id] || 0, detalle: perfil.rol === 'jefe' ? 'Tu meta propia' : 'Tu meta' };
  }
  const sumaRol = (rol) => perfiles.filter((p) => p.rol === rol).reduce((a, p) => a + (metas[p.id] || 0), 0);
  const jefes = sumaRol('jefe');
  if (jefes > 0) return { monto: jefes, detalle: 'Suma de metas de los jefes' };
  return { monto: sumaRol('supervisor'), detalle: 'Suma de metas de los supervisores' };
}

export async function render(el, { perfil, vigente }) {
  let mes = mesActual();
  const datos = await store.listar();
  const global = ['admin', 'gerente'].includes(perfil.rol);
  const perfiles = global ? await listarPerfiles() : [];
  if (!vigente()) return;

  async function pintar() {
    const [metas, top3] = await Promise.all([listarMetas(mes), store.topAsesores(mes)]);
    if (!vigente()) return;
    const c = calcular(datos, mes);
    const meta = metaDelRol(perfil, metas, perfiles);
    const avance = meta.monto ? c.montoDesembolsado / meta.monto : 0;
    const maxMes = Math.max(...c.porMes.map((x) => x.monto), 1);
    const jefes = global ? avancePorJefe(perfiles, metas, datos, mes) : [];
    const sinMeta = puede.verMetas(perfil) && perfil.rol !== 'jefe'
      ? '<a href="#metas">Asignar metas</a>'
      : 'Aún no tiene meta asignada';

    el.innerHTML = `
      <section class="panel">
        <div class="panel__body resumen-barra">
          <label class="control"><span>Mes</span>
            <input type="month" value="${mes}" max="${mesActual()}" data-mes required /></label>
          <p class="resumen-nota"><i class="ri-information-line"></i>
            ${perfil.rol === 'supervisor' ? 'Ves tus propias prospecciones y tu meta.'
              : perfil.rol === 'jefe' ? `Ves tus zonas (${esc(perfil.zonas.join(', ') || 'sin zonas asignadas')}) y tu meta propia. El top 3 es global.`
              : 'Ves todas las zonas. El top 3 es global.'}
            Los montos desembolsados salen de la data del sistema (Excel).
          </p>
        </div>
      </section>

      <section class="kpis">
        ${kpi({ icono: 'ri-money-dollar-circle-line', label: 'Monto desembolsado', valor: soles(c.montoDesembolsado), hint: `${num(c.creditosDesembolsados)} crédito(s) desembolsado(s)`, oscuro: true })}
        ${kpi({ icono: 'ri-flag-2-line', label: 'Meta del mes', valor: meta.monto ? soles(meta.monto) : '—',
                hint: meta.monto ? `${meta.detalle} · ${meta.monto > c.montoDesembolsado ? `faltan ${soles(meta.monto - c.montoDesembolsado)}` : 'meta cumplida'}` : sinMeta })}
        ${kpi({ icono: 'ri-percent-line', label: '% de avance', valor: meta.monto ? pct(avance) : '—', extra: barra(avance, false) })}
        ${kpi({ icono: 'ri-file-list-3-line', label: 'Créditos prospectados', valor: num(c.prospectados), hint: 'Registrados en el mes, sin contar Perdido' })}
      </section>

      <div class="grid-2">
        <section class="panel">
          <div class="panel__head"><h2><i class="ri-bar-chart-2-line"></i> Desembolsos por mes</h2></div>
          <div class="panel__body">
            <div class="chart-cols">
              ${c.porMes.map((x) => `
                <div class="chart-cols__col${x.mes === mes ? ' is-actual' : ''}" title="${nombreMes(x.mes, true)}: ${soles(x.monto)}">
                  <span class="chart-cols__val">${x.monto ? abreviar(x.monto) : '0'}</span>
                  <span class="chart-cols__bar" style="height:${Math.max((x.monto / maxMes) * 78, x.monto ? 2 : 0)}%"></span>
                  <span class="chart-cols__lbl">${nombreMes(x.mes)}</span>
                </div>`).join('')}
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel__head">
            <h2><i class="ri-trophy-line"></i> Top 3 analistas del mes</h2>
            <p>${perfil.rol === 'supervisor' ? 'En tus prospecciones' : 'Global: todas las zonas'}</p>
          </div>
          <div class="panel__body">
            ${top3.length ? `
              <ol class="top3">
                ${top3.map((a, i) => `
                  <li class="top3__item top3__item--${i + 1}">
                    <span class="top3__pos">${i + 1}</span>
                    <div class="top3__info">
                      <small>Analista</small>
                      <strong>${esc(a.asesor)}</strong>
                      ${barra(a.monto / top3[0].monto, false)}
                    </div>
                    <div class="top3__monto">
                      <strong>${soles(a.monto)}</strong>
                      <small>${num(a.creditos)} crédito(s)</small>
                    </div>
                  </li>`).join('')}
              </ol>`
              : vacio('ri-trophy-line', 'Aún no hay desembolsos este mes', 'El ranking aparece cuando el sistema registra desembolsos con analista.')}
          </div>
        </section>
      </div>

      ${global ? `
      <section class="panel">
        <div class="panel__head">
          <div><h2><i class="ri-user-star-line"></i> Avance por jefe zonal</h2>
          <p>Desembolsado del mes en las zonas de cada jefe frente a su meta propia.</p></div>
        </div>
        <div class="panel__body panel__body--flush">
          ${jefes.length ? `
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>Jefe zonal</th><th>Zonas</th><th class="num">Meta del mes</th><th class="num">Desembolsado</th><th class="num">Créditos</th><th>Avance</th></tr></thead>
                <tbody>${jefes.map((x) => `
                  <tr>
                    <td><b>${esc(x.jefe.nombre)}</b></td>
                    <td>${x.zonas.length ? `<div class="usr-lista">${x.zonas.map((z) => `<span class="zona-chip">${esc(z)}</span>`).join('')}</div>` : '<span class="tag tag--warn">Sin zonas</span>'}</td>
                    <td class="num">${x.meta ? soles(x.meta) : '<span class="muted">Sin meta</span>'}</td>
                    <td class="num">${soles(x.monto)}</td>
                    <td class="num">${num(x.creditos)}</td>
                    <td><div class="cell-progress"><b>${x.avance == null ? '—' : pct(x.avance)}</b>${barra(x.avance || 0)}</div></td>
                  </tr>`).join('')}
                </tbody>
              </table>
            </div>` : vacio('ri-user-star-line', 'No hay jefes zonales activos', 'Créalos en Usuarios y asígnales sus zonas.')}
        </div>
      </section>` : ''}`;

    $('[data-mes]', el).addEventListener('change', (e) => {
      if (!e.target.value) return;
      mes = e.target.value;
      el.querySelector('.kpis').style.opacity = '0.5';
      pintar();
    });
    const subt = document.querySelector('[data-view-subtitle]');
    if (subt) subt.textContent = `${nombreMes(mes, true)} · ${subt.dataset.alcance || ''}`;
  }

  await pintar();
}
