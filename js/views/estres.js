// Pruebas de estrés: qué pasa con tu plan ante una caída, una pausa o un aporte extra.
import { state, compute, isFixed, Sim, monthDate, planMonths } from "../core/model.js";
import { journey } from "../core/journey.js";
import { esc, pct, shortMoney, tone, signed, fmtMonth } from "../lib/format.js";
import { setHTML, $, kpi } from "../lib/dom.js";
import { lineChart, chartTable } from "../lib/charts.js";
import { M, cur } from "./shared.js";

const CRISES = [
  { k: "2008", t: "Crisis financiera 2008", drop: 50 },
  { k: "2020", t: "Pandemia 2020", drop: 34 },
  { k: "2022", t: "Inflación 2022", drop: 25 },
];
let showTable = false;

export function mount(el) {
  el.innerHTML = `<p class="lead">Ensaya escenarios difíciles antes de que pasen. La pregunta no es si habrá caídas, sino qué harás cuando lleguen.</p>
    <div class="grid g-main">
      <article class="card"><div class="card-h"><div><h2>Escenario</h2></div></div>
        <div class="chips" role="group" aria-label="Caídas históricas">${CRISES.map(c => `<button type="button" class="btn sm ghost" data-crisis="${c.drop}">${c.t} (−${c.drop} %)</button>`).join("")}</div>
        <form class="form one" id="st-form" novalidate>
          <label class="field"><span>Caída del mercado <span class="out" id="o-drop"></span></span><input type="range" name="drop" min="0" max="60" step="5" value="35"></label>
          <label class="field"><span>Cuándo ocurre <span class="out" id="o-when"></span></span><input type="range" name="when" min="1" max="8" step="1" value="3"></label>
          <label class="field"><span>Meses sin aportar después de la caída <span class="out" id="o-pause"></span></span><input type="range" name="pause" min="0" max="24" step="1" value="0"></label>
          <label class="field"><span>Aporte adicional <span class="out" id="o-extra"></span></span><input type="range" name="extra" min="0" max="100" step="5" value="0"></label>
        </form>
      </article>
      <article class="card"><div class="card-h"><div><h2>Resultado al final del plan</h2></div><button type="button" class="btn sm ghost" id="st-tbl">Ver tabla</button></div>
        <div class="kpis fit" id="st-kpis"></div>
        <div class="chart"><canvas id="ch-stress" aria-label="Plan base frente al escenario"></canvas></div><div class="chart-tbl" id="st-tbl-v" hidden></div>
      </article>
    </div>
    <article class="card" id="st-lesson"></article>
    <article class="card"><div class="card-h"><div><h2>Si empiezas más tarde</h2><p id="st-delay-sub"></p></div></div>
      <form class="form one" id="st-delay-f" novalidate><label class="field"><span>Meses de retraso para empezar <span class="out" id="o-delay"></span></span><input type="range" name="delay" min="0" max="12" step="1" value="3"></label></form>
      <div id="st-delay"></div></article>`;
  $("#st-delay-f", el).addEventListener("input", drawDelay);
  const f = $("#st-form", el);
  f.addEventListener("input", draw);
  el.addEventListener("click", e => {
    const c = e.target.closest("[data-crisis]"); if (c) { f.elements.drop.value = c.dataset.crisis; draw(); }
    if (e.target.closest("#st-tbl")) { showTable = !showTable; e.target.closest("#st-tbl").textContent = showTable ? "Ver gráfico" : "Ver tabla"; draw(); }
  });
}

export function render() { draw(); drawDelay(); }

/** Costo de empezar tarde, medido en la misma fecha final del plan. Conecta con los riesgos de tu plan de deudas. */
function drawDelay() {
  const R = compute(); if (!R) return;
  const n = +$("#st-delay-f").elements.delay.value, p = R.p, J = journey();
  const end = fmtMonth(monthDate(planMonths()));
  $("#o-delay").textContent = n ? `${n} ${n === 1 ? "mes" : "meses"}` : "ninguno";
  $("#st-delay-sub").textContent = J.has
    ? `Hoy empiezas en ${fmtMonth(new Date(`${J.start}-15T00:00:00`))}. Esto pasa si salir de deudas se demora (por ejemplo, si el bono de marzo llega menor).`
    : "Qué pasa si tu primera compra se demora.";
  const late = n ? Sim.simulate(R.assets, { ...p, years: Math.max(1 / 12, p.years - n / 12) }) : R.det;
  const loss = R.det.afterTax - late.afterTax;
  setHTML("#st-delay", `<div class="rows">
      <div class="row"><span>Empiezas a tiempo<small>valor en ${esc(end)}</small></span><span class="v num">${M(R.det.afterTax)}</span></div>
      <div class="row"><span>Empiezas ${n} ${n === 1 ? "mes" : "meses"} tarde<small>misma fecha final</small></span><span class="v num">${M(late.afterTax)}</span></div>
      <div class="row total"><span>Lo que cuesta el retraso</span><span class="v num ${loss > 0 ? "neg" : ""}">${M(Math.max(0, loss))}</span></div>
    </div>
    <p class="note">${n ? `Cada mes de retraso son ≈ ${M(loss / n)} menos al final: el aporte que no hiciste más lo que habría crecido.` : "Mueve la barra para ver el efecto."} Aun así, pagar primero una deuda al 16–28 % vale más que empezar antes: el retraso solo se justifica si es por eso. <a href="#preparacion">Ver mis hitos</a></p>`);
}

function draw() {
  const R = compute(); if (!R) return;
  const f = $("#st-form"), P = state.plan, p = R.p;
  f.elements.when.max = String(P.years);
  if (+f.elements.when.value > P.years) f.elements.when.value = String(Math.max(1, Math.ceil(P.years / 2)));
  const drop = +f.elements.drop.value / 100, y = +f.elements.when.value, pause = +f.elements.pause.value, extra = +f.elements.extra.value / 100;
  $("#o-drop").textContent = drop ? `−${pct(drop)}` : "sin caída";
  $("#o-when").textContent = `año ${y}`;
  $("#o-pause").textContent = pause ? `${pause} meses` : "ninguno: sigues comprando";
  $("#o-extra").textContent = extra ? `+${pct(extra)} sobre tu aporte` : "ninguno";

  const month = (y - 1) * 12 + 6, shock = drop > 0 ? { month, drop } : null;
  const boost = p.contribs ? { savingsRate: p.savingsRate * (1 + extra) } : isFixed() ? { income: p.income * (1 + extra) } : { savingsRate: Math.min(1, p.savingsRate * (1 + extra)) };
  const scen = { ...p, ...boost, shock, pauseFrom: pause ? month + 1 : null, pauseMonths: pause };
  const base = R.det, sc = Sim.simulate(R.assets, scen);
  const keep = Sim.simulate(R.assets, { ...p, shock });
  const panic = Sim.simulate(R.assets, { ...p, shock, pauseFrom: month + 1, pauseMonths: Math.max(pause, 12) });
  const diff = sc.afterTax - base.afterTax;

  setHTML("#st-kpis", [
    kpi("Plan sin sorpresas", M(base.afterTax), `aportas ${M(base.contributed)}`),
    kpi("Con el escenario", M(sc.afterTax), `aportas ${M(sc.contributed)}`),
    kpi("Diferencia", `<span class="${tone(diff)}">${signed(diff, cur())}</span>`, `${diff >= 0 ? "+" : "−"}${pct(Math.abs(diff) / (base.afterTax || 1), 1)}`),
  ].join(""));

  const labels = base.yearly.map(r => (r.year === 0 ? "Inicio" : `Año ${r.year}`));
  const cols = [
    { label: "Plan base", data: base.yearly.map(r => r.afterTaxLocal), color: "s1" },
    { label: "Escenario", data: sc.yearly.map(r => r.afterTaxLocal), color: "s2" },
    { label: "Aportado (escenario)", data: sc.yearly.map(r => r.contribLocal), color: "s3", dash: true },
  ];
  $("#st-tbl-v").hidden = !showTable; $("#ch-stress").parentElement.hidden = showTable;
  if (showTable) setHTML("#st-tbl-v", chartTable(labels, cols, M));
  else lineChart("ch-stress", labels, cols, M, v => shortMoney(v));

  const panicCost = keep.afterTax - panic.afterTax;
  setHTML("#st-lesson", drop > 0
    ? `<h2>Qué enseña este escenario</h2>
      <div class="rows">
        <div class="row"><span>Sigues comprando durante la caída</span><span class="v num">${M(keep.afterTax)}</span></div>
        <div class="row"><span>Te asustas y dejas de comprar ${Math.max(pause, 12)} meses</span><span class="v num">${M(panic.afterTax)}</span></div>
        <div class="row total"><span>Lo que cuesta el miedo</span><span class="v num neg">${M(Math.max(0, panicCost))}</span></div>
      </div>
      <p>En una caída compras las mismas empresas más baratas. Lo que convierte una caída en pérdida es vender o dejar de comprar.</p>
      <p class="note">Simulación con una caída única y recuperación al ritmo esperado. Las crisis reales pueden tardar más en recuperarse (el S&P 500 tardó entre 4 y 5 años en recuperar su máximo de 2007).</p>`
    : `<h2>Qué enseña este escenario</h2><p>Sube la caída del mercado o elige una crisis histórica para ver su efecto y cuánto costaría dejar de aportar por miedo.</p>`);
}
