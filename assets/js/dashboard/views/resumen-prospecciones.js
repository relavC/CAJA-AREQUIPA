/* =========================================================
   VISTA: Resumen con datos reales de las prospecciones
   - Monto desembolsado (por fecha_desembolso del mes)
   - Meta del mes y % de avance
   - Créditos prospectados (registrados en el mes, sin Perdido)
   - Desembolsos de los últimos 6 meses
   - Top 3 asesores (DNI_Asesor) con más monto desembolsado
   La meta se guarda por ahora en este navegador; cuando haya
   roles, la asignarán jefe, gerente y admin desde "Metas".
   ========================================================= */
import { $ } from '../../utils/helpers.js';
import { esc, soles, num, pct, kpi, barra, toast, vacio } from '../ui.js';
import * as store from '../../services/prospecciones.js';

const CLAVE_METAS = 'sej_metas';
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

/* ---------- Metas (temporal: en este navegador) ---------- */
const leerMetas = () => {
  try { return JSON.parse(localStorage.getItem(CLAVE_METAS)) || {}; } catch { return {}; }
};
function guardarMeta(mes, valor) {
  const metas = leerMetas();
  if (valor > 0) metas[mes] = valor; else delete metas[mes];
  try { localStorage.setItem(CLAVE_METAS, JSON.stringify(metas)); } catch { throw new Error('No se pudo guardar la meta en este navegador.'); }
}

/* ---------- Cálculos ---------- */
export function calcular(registros, mes) {
  const desembolsados = registros.filter((r) => r.estado_credito === 'DESEMBOLSADO' && r.fecha_desembolso_iso);
  const delMes = desembolsados.filter((r) => store.mesDe(r.fecha_desembolso_iso) === mes);
  const montoDesembolsado = delMes.reduce((a, r) => a + (Number(r.monto) || 0), 0);

  const prospectados = registros.filter((r) => store.mesDe(r.registrado_en) === mes && r.estado_credito !== 'PERDIDO');

  const porMes = mesesHasta(mes, MESES_GRAFICO).map((m) => ({
    mes: m,
    monto: desembolsados.filter((r) => store.mesDe(r.fecha_desembolso_iso) === m).reduce((a, r) => a + (Number(r.monto) || 0), 0),
  }));

  const asesores = new Map();
  delMes.forEach((r) => {
    const k = r.dni_asesor || '—';
    const x = asesores.get(k) || { dni: k, monto: 0, creditos: 0 };
    x.monto += Number(r.monto) || 0;
    x.creditos += 1;
    asesores.set(k, x);
  });
  const top3 = [...asesores.values()].sort((a, b) => b.monto - a.monto || b.creditos - a.creditos).slice(0, 3);

  return { montoDesembolsado, creditosDesembolsados: delMes.length, prospectados: prospectados.length, porMes, top3 };
}

/* ---------- Render ---------- */
export function render(el) {
  let mes = mesActual();

  function pintar() {
    const c = calcular(store.listar(), mes);
    const meta = Number(leerMetas()[mes]) || 0;
    const avance = meta ? c.montoDesembolsado / meta : 0;
    const maxMes = Math.max(...c.porMes.map((x) => x.monto), 1);
    const subt = document.querySelector('[data-view-subtitle]');
    if (subt) subt.textContent = nombreMes(mes, true);

    el.innerHTML = `
      <section class="panel">
        <div class="panel__body">
          <form class="toolbar" data-meta-form>
            <label class="control"><span>Mes</span>
              <input type="month" value="${mes}" data-mes required /></label>
            <label class="control grow"><span>Meta del mes (S/)</span>
              <div class="input-prefix"><span>S/</span>
                <input type="number" min="0" step="0.01" inputmode="decimal" value="${meta || ''}" placeholder="Sin meta asignada" data-meta /></div></label>
            <button type="submit" class="btn btn--primary btn--sm"><i class="ri-save-3-line"></i> Guardar meta</button>
          </form>
          <p class="resumen-nota"><i class="ri-information-line"></i> Por ahora la meta se guarda en este navegador. Cuando se activen los roles, la asignarán el jefe, el gerente y el admin.</p>
        </div>
      </section>

      <section class="kpis">
        ${kpi({ icono: 'ri-money-dollar-circle-line', label: 'Monto desembolsado', valor: soles(c.montoDesembolsado), hint: `${num(c.creditosDesembolsados)} crédito(s) desembolsado(s)`, oscuro: true })}
        ${kpi({ icono: 'ri-flag-2-line', label: 'Meta del mes', valor: meta ? soles(meta) : '—', hint: meta ? (meta > c.montoDesembolsado ? `Faltan ${soles(meta - c.montoDesembolsado)}` : 'Meta cumplida') : 'Asigna la meta arriba' })}
        ${kpi({ icono: 'ri-percent-line', label: '% de avance', valor: meta ? pct(avance) : '—', extra: barra(avance, false) })}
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
          <div class="panel__head"><h2><i class="ri-trophy-line"></i> Top 3 asesores del mes</h2></div>
          <div class="panel__body">
            ${c.top3.length ? `
              <ol class="top3">
                ${c.top3.map((a, i) => `
                  <li class="top3__item top3__item--${i + 1}">
                    <span class="top3__pos">${i + 1}</span>
                    <div class="top3__info">
                      <small>DNI_Asesor</small>
                      <strong>${esc(a.dni)}</strong>
                      ${barra(a.monto / c.top3[0].monto, false)}
                    </div>
                    <div class="top3__monto">
                      <strong>${soles(a.monto)}</strong>
                      <small>${num(a.creditos)} crédito(s)</small>
                    </div>
                  </li>`).join('')}
              </ol>`
              : vacio('ri-trophy-line', 'Aún no hay desembolsos este mes', 'El ranking aparece cuando una prospección pasa a Desembolsado.')}
          </div>
        </section>
      </div>`;

    $('[data-mes]', el).addEventListener('change', (e) => {
      if (!e.target.value) return;
      mes = e.target.value;
      pintar();
    });
    $('[data-meta-form]', el).addEventListener('submit', (e) => {
      e.preventDefault();
      const valor = Number($('[data-meta]', el).value) || 0;
      try {
        guardarMeta(mes, Math.round(valor * 100) / 100);
        toast(valor > 0 ? `Meta de ${nombreMes(mes, true)} guardada.` : 'Meta eliminada.');
        pintar();
      } catch (err) {
        toast(err.message, 'bad');
      }
    });
  }

  pintar();
}

/** 1 250 000 -> '1.3M' · 45 000 -> '45K' */
function abreviar(v) {
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${Math.round(v / 1e3)}K`;
  return String(Math.round(v));
}
