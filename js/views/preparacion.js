// Mi plan de deudas: tu camino a invertir. Marca los hitos que cumples; si uno se atrasa, la fecha de inicio
// se corre y lo ven todas las secciones (Resumen, Plan, Operar, Estrés, Bitácora).
import { esc, money, pct, fmtMonth, durationText, shortMoney } from "../lib/format.js";
import { setHTML, icon, $ } from "../lib/dom.js";
import { lineChart, chartTable } from "../lib/charts.js";
import { journey, PHASES } from "../core/journey.js";
import { stepButton, fmtD } from "./shared.js";

const C = v => money(v, "COP");
const ymDate = ym => new Date(`${ym}-15T00:00:00`);
let showTable = false;

export function mount(el) {
  el.innerHTML = `<div id="pp-mine" class="grid"></div>`;
  el.addEventListener("click", e => { if (e.target.closest("#pp-tbl")) { showTable = !showTable; render(); } });
}

export function render() {
  const J = journey(), box = $("#pp-mine");
  if (!J.has) {
    setHTML(box, `<article class="card"><div class="empty">${icon("alert")}<p><b>No se pudo cargar tu plan</b>Revisa tu conexión y recarga la página.</p></div></article>`);
    return;
  }
  const P = J.P, S = P.series, start = ymDate(J.start);
  const late = J.lateSteps.length;

  setHTML(box, `
    ${late ? `<div class="alert warn" role="status">${icon("alert")}<div><b>${late === 1 ? "Un hito está atrasado" : `${late} hitos están atrasados`}:</b> «${esc(J.lateSteps[0].title)}» era para el ${esc(fmtD(J.lateSteps[0].iso))}.
      Por eso tu primera compra se corre a <b>${esc(fmtMonth(start))}</b> (estimado: ${J.delay} ${J.delay === 1 ? "mes" : "meses"} después). Si ya lo hiciste, márcalo abajo y la fecha vuelve sola.</div></div>` : ""}
    <div class="kpis">
      <div class="kpi hero"><span class="kpi-l">Empiezas a invertir</span><span class="kpi-v">${esc(fmtMonth(start))}</span><span class="kpi-s">${J.monthsToStart > 0 ? `faltan ${durationText(J.monthsToStart)} · ` : ""}${C(P.monthly)} al mes, de tu 30 % «para ti»</span></div>
      <div class="kpi"><span class="kpi-l">Deuda a fin de ${esc(fmtMonth(ymDate(J.debtYM)))}</span><span class="kpi-v num">${C(J.debtNow)}</span><span class="kpi-s">según el plan · pagado ${pct(J.paid)} de ${C(P.debtStart)}</span></div>
      <div class="kpi"><span class="kpi-l">Sin deudas</span><span class="kpi-v">${esc(fmtMonth(ymDate(J.freeYM)))}</span><span class="kpi-s">intereses del plan ≈ ${C(P.interest)}</span></div>
    </div>
    <article class="card"><div class="card-h"><div><h2>Tus 3 fases</h2><p>Estás en la fase ${J.phase.n}: ${esc(J.phase.label.toLowerCase())}.</p></div></div>
      <ol class="steps">${PHASES.map(ph => `<li class="step ${ph.n < J.phase.n ? "done" : ph.n === J.phase.n ? "now" : ""}"><span class="n">${ph.n}</span><div><b>${esc(ph.label)}</b><small>${ph.n === 1
        ? `Pagarlas «rinde» su tasa, garantizado: la tarjeta ≈ 28 % y el Crédito 2 16,2 % al año. Las acciones rinden quizá ~11 % al año en pesos, sin garantía (estimado). Terminas en ${esc(fmtMonth(ymDate(J.freeYM)))}.`
        : ph.n === 2 ? `3 meses de tu 50 % (≈ ${C(P.fund3)}) en la Fiducuenta. Hoy, según el plan: ${C(J.fundNow)}.`
        : `${C(P.monthly)} al mes desde ${esc(fmtMonth(start))} (${pct(P.monthly / (P.paraTi || 1), 1)} de tu 30 % «para ti»). Nunca del 20 % de ahorro ni del fondo de vivienda.`}</small></div></li>`).join("")}</ol>
      <div class="meter pos" aria-label="Deuda pagada"><i data-w="${(J.paid * 100).toFixed(1)}"></i></div>
    </article>
    <article class="card"><div class="card-h"><div><h2>Tus hitos</h2><p>Marca cada uno cuando lo hagas. Si uno pasa de su fecha sin marcar, tu inicio se corre en toda la app.</p></div></div>
      <ol class="steps">${J.steps.map((s, i) => `<li class="step ${s.status === "done" ? "done" : ""} ${J.next && s.iso === J.next.iso ? "now" : ""}"><span class="n">${i + 1}</span><div>
        <b>${esc(s.title)}</b> <span class="badge ${s.status === "late" ? "warn" : J.next && s.iso === J.next.iso ? "info" : ""}">${s.status === "late" ? "atrasado · " : ""}${esc(fmtD(s.iso))}</span>
        <small>${esc(s.detail)}</small>
        <div class="actions">${stepButton(s)}</div></div></li>`).join("")}</ol>
    </article>
    <article class="card"><div class="card-h"><div><h2>Deuda y ahorro mes a mes</h2><p>Saldos al cierre de cada mes según tu plan.</p></div><button type="button" class="btn sm ghost" id="pp-tbl">${showTable ? "Ver gráfico" : "Ver tabla"}</button></div>
      <div class="chart"><canvas id="ch-mine" aria-label="Deuda total, fondo de emergencias y fondo de vivienda por mes"></canvas></div><div class="chart-tbl" id="pp-mine-tv" hidden></div>
      <p class="note">El fondo de vivienda es para el apartamento: <b>no va a acciones</b>, porque lo necesitas en 2 a 3 años.</p></article>
    <article class="card"><div class="card-h"><div><h2>Tus deudas</h2></div></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Deuda</th><th scope="col" class="r">Saldo inicial</th><th scope="col">Tasa</th><th scope="col" class="r">Al año (E.A.)</th><th scope="col" class="r">Se paga</th></tr></thead>
      <tbody>${P.debts.map(d => `<tr><td>${esc(d[0])}</td><td class="r num">${C(d[4])}</td><td>${esc(d[1])}</td><td class="r num">${pct(d[2], 1)}</td><td class="r">${d[3] ? esc(fmtD(d[3])) : "—"}</td></tr>`).join("")}</tbody></table></div></article>
    ${P.risks.length ? `<article class="card"><div class="card-h"><div><h2>Qué puede mover la fecha</h2></div></div><ul class="plain">${P.risks.map(r => `<li>${icon("alert")} ${esc(r)}</li>`).join("")}</ul>
      <p class="note">Mira en <a href="#estres">Pruebas de estrés</a> cuánto cuesta empezar más tarde. Si cambia tu plan (bono, primas, deudas), pídeme actualizarlo.</p></article>` : ""}`);

  const labels = S.map(r => fmtMonth(ymDate(r[0])));
  const cols = [{ label: "Deuda total", data: S.map(r => r[1]), color: "s2" }, { label: "Fondo de emergencias", data: S.map(r => r[2]), color: "s1" }, { label: "Fondo de vivienda", data: S.map(r => r[3]), color: "s3", dash: true }];
  $("#pp-mine-tv").hidden = !showTable; $("#ch-mine").parentElement.hidden = showTable;
  if (showTable) setHTML("#pp-mine-tv", chartTable(labels, cols, C));
  else lineChart("ch-mine", labels, cols, C, v => shortMoney(v));
}
