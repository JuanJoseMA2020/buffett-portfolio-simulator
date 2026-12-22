// Mando: tu centro de operaciones. Todo sale del motor del plan (center) y de tu portafolio real.
import { center, portfolio } from "../core/model.js";
import { DEBTS, ymDiff, ymAdd, pendingAdjust } from "../core/ledger.js";
import { journey, PHASES } from "../core/journey.js";
import { esc, pct, ymOf, shortMoney } from "../lib/format.js";
import { setHTML, icon, $ } from "../lib/dom.js";
import { lineChart, chartTable } from "../lib/charts.js";
import { COP, mm, ymLabel, pendingItems } from "./shared.js";
import { tile } from "./mes.js";
import { aptoStatus } from "./apto.js";

let showTable = false, range = "plan";

export function mount(el) {
  el.innerHTML = `<div id="md-status"></div>
    <div class="tiles six" id="md-tiles"></div>
    <div class="grid g-main">
      <article class="card" id="md-month"></article>
      <article class="card" id="md-hitos"></article>
    </div>
    <article class="card"><div class="card-h"><div><h2>Plan frente a real</h2><p id="md-ch-sub"></p></div>
      <div class="actions"><div class="seg" role="group" aria-label="Periodo"><button type="button" data-range="plan" aria-pressed="true">2026–2028</button><button type="button" data-range="long" aria-pressed="false">Hasta 2030</button></div>
      <button type="button" class="btn sm ghost" id="md-tbl">Ver tabla</button></div></div>
      <div class="chart"><canvas id="ch-md" aria-label="Deuda real y del plan, Fiducuenta e inversión por mes"></canvas></div><div class="chart-tbl" id="md-tbl-v" hidden></div></article>
    <div class="grid g2"><article class="card" id="md-20"></article><article class="card" id="md-alerts"></article></div>`;
  el.addEventListener("click", e => {
    const r = e.target.closest("[data-range]");
    if (r) { range = r.dataset.range; el.querySelectorAll("[data-range]").forEach(b => b.setAttribute("aria-pressed", String(b === r))); chart(center()); }
    if (e.target.closest("#md-tbl")) { showTable = !showTable; e.target.closest("#md-tbl").textContent = showTable ? "Ver gráfico" : "Ver tabla"; chart(center()); }
  });
}

export function render() {
  const L = center(); if (!L) return;
  const J = journey(), now = L.now, today = ymOf(new Date()), pf = portfolio(), inv = pf.val.valueLocal || 0;
  const net = now.fidu + now.mutuo + now.fv + now.feb + now.ces + now.sva + inv - now.tot;

  // línea de estado
  const shiftTxt = L.shift > 0 ? `<b class="neg">${L.shift} ${L.shift === 1 ? "mes" : "meses"} tarde</b>` : L.shift < 0 ? `<b class="pos">${-L.shift} ${L.shift === -1 ? "mes" : "meses"} antes</b>` : `<b class="pos">a tiempo</b>`;
  setHTML("#md-status", `<div class="status-line">
    <span class="phase">${PHASES.map(p => `<i class="${p.n < L.phase ? "done" : p.n === L.phase ? "now" : ""}"></i>`).join("")}<b>Fase ${L.phase}/3</b> ${esc(J.phase.label)}</span>
    <span>Sin deudas: <b>${esc(ymLabel(L.debtFree))}</b> · ${shiftTxt}</span>
    <span>Inviertes desde: <b>${esc(ymLabel(L.investStart))}</b></span></div>`);

  setHTML("#md-tiles", [
    tile("Patrimonio neto", COP(net), "todo lo tuyo menos lo que debes", "hero"),
    tile("Deuda", now.tot < 1 ? "0" : COP(now.tot), now.plan ? deltaTxt(now.tot - now.plan.tot, true) : "", now.tot < 1 ? "pos" : "debt"),
    tile("Fiducuenta", COP(now.fidu), `meta ${mm(now.T)} · ${pct(Math.min(1, now.fidu / (now.T || 1)))}`),
    tile("Mutuo", COP(now.mutuo), today >= "2029-04" ? "libre" : "libre desde abr 2029"),
    tile("Fondo de vivienda", COP(now.fv), "solo para el apto"),
    tile("Inversión", inv ? COP(inv) : "—", inv ? `${pf.val.rows.length} ${pf.val.rows.length === 1 ? "posición" : "posiciones"}` : `empieza ${ymLabel(L.investStart)}`, "inv"),
  ].join(""));

  // este mes
  const loose = pendingAdjust(now);
  setHTML("#md-month", `<div class="card-h"><div><span class="eyebrow">Este mes</span><h2>${esc(now.lab || ymLabel(now.ym))}</h2></div>
      ${now.total ? `<span class="badge ${now.checked === now.total ? "pos" : "info"}">${now.checked}/${now.total} tachados</span>` : ""}</div>
    ${now.total ? `<div class="meter"><i data-w="${(now.checked / now.total * 100).toFixed(1)}"></i></div>` : ""}
    <div class="rows">
      <div class="row"><span>Para ti</span><span class="v num">${COP(now.ti + now.tiX)}</span></div>
      ${now.invest ? `<div class="row"><span>Toca invertir<small>lo que sobra de tu 20 %</small></span><span class="v num">${COP(now.invest)}</span></div>` : ""}
    </div>
    ${loose ? `<p class="note neg">${icon("alert")} Hay ajustes por confirmar este mes.</p>` : ""}
    <h3>Pendiente</h3>${pendingItems(now, 5)}
    <div class="actions"><a class="btn sm primary" href="#mes">Abrir el mes</a>${now.invest ? `<a class="btn sm" href="#operar">Invertir ${COP(now.invest)}</a>` : ""}</div>`);

  // hitos calculados
  const fund6 = L.rows.find(r => r.ym >= "2029-01" && r.fidu >= r.T)?.ym;
  const hitos = [
    ["Sin deudas", L.debtFree, L.planFree],
    ["Fondo de emergencias (3 meses)", L.fundReady, "2028-06"],
    ["Primera inversión", L.investStart, "2028-07"],
    ["Mutuo se puede retirar", "2029-04", "2029-04"],
    ["Fondo de emergencias (6 meses)", fund6, null],
    ["Entregan el apto (tu fecha)", L.apt.entrega, null],
    ["Te mudas y termina el arriendo", L.rows.find(r => r.ph === "apto")?.ym, null],
    ["Primera parte de la SVA libre", "2030-03", "2030-03"],
  ].sort((x, y) => String(x[1] || "9").localeCompare(String(y[1] || "9")));
  const [at, am] = aptoStatus(L);
  setHTML("#md-hitos", `<div class="card-h"><div><h2>Hitos</h2><p>Calculados con lo que registras. Cambian solos.</p></div></div>
    <ol class="steps">${hitos.map(([t, ym, p]) => {
      const done = ym && ym <= today, d = ym && p ? ymDiff(p, ym) : 0;
      return `<li class="step ${done ? "done" : ""}"><span class="n">${done ? "✓" : ""}</span><div><b>${esc(t)}</b> <span class="badge ${d > 0 ? "warn" : d < 0 ? "pos" : ""}">${esc(ymLabel(ym))}</span>${d ? `<small>${d > 0 ? `${d} ${d === 1 ? "mes" : "meses"} después` : `${-d} ${d === -1 ? "mes" : "meses"} antes`} que el plan</small>` : ""}</div></li>`;
    }).join("")}</ol>
    <div class="alert ${at}" role="status">${icon(at === "pos" ? "check" : "alert")}<div><b>Apto:</b> ${am} <a href="#vivienda">Ver en Vivienda</a></div></div>`);

  // tu 20 %
  const r20 = now.N ? now : L.rows.find(r => r.N) || now, a = r20.mutOwn, f = Math.max(0, 0.2 * r20.N - a - r20.planInvest), i = r20.planInvest;
  const tot20 = a + f + i || 1;
  setHTML("#md-20", `<div class="card-h"><div><h2>Tu 20 % de ahorro</h2><p>${r20.ym === now.ym ? "Este mes" : `Desde ${esc(ymLabel(r20.ym))}`}: primero el Mutuo, luego el fondo de emergencias; lo que sobra se invierte.</p></div></div>
    <div class="sbar" aria-hidden="true"><i class="g-mut" data-w="${(a / tot20 * 100).toFixed(2)}"></i><i class="g-ahorro" data-w="${(f / tot20 * 100).toFixed(2)}"></i><i class="g-inv" data-w="${(i / tot20 * 100).toFixed(2)}"></i></div>
    <div class="rows legend-rows">
      <div class="row"><span><i class="sw g-mut"></i>Mutuo<small>el banco pone 50 % encima</small></span><span class="v num">${COP(a)}</span></div>
      <div class="row"><span><i class="sw g-ahorro"></i>Fiducuenta<small>fondo de emergencias</small></span><span class="v num">${COP(f)}</span></div>
      <div class="row"><span><i class="sw g-inv"></i>Inversión<small>${i ? "el fondo ya está completo" : "cuando el fondo esté completo"}</small></span><span class="v num">${COP(i)}</span></div>
    </div><div class="actions"><a class="btn sm ghost" href="#bolsas">Ver todas tus bolsas</a></div>`);

  // avisos
  const al = [];
  const looseMonths = L.rows.filter(r => r.status !== "future" && pendingAdjust(r));
  if (looseMonths.length) al.push(["warn", `Ajustes automáticos por confirmar en ${looseMonths.map(r => r.short).join(", ")}. <a href="#mes">Revisar</a>`]);
  const behind = L.rows.filter(r => r.status === "past" && r.total && r.checked < r.total);
  if (behind.length) al.push(["info", `${behind.length === 1 ? "Un mes pasado" : `${behind.length} meses pasados`} con ítems sin tachar (${behind.map(r => r.short).join(", ")}). Si los hiciste, táchalos; si no, corrige el monto.`]);
  if (L.shift > 0) al.push(["warn", `Sales de deudas ${L.shift} ${L.shift === 1 ? "mes" : "meses"} después que el plan. Un abono extra lo corrige: mira <a href="#deudas">Deudas</a>.`]);
  if (L.shift < 0) al.push(["pos", `Vas ${-L.shift} ${L.shift === -1 ? "mes" : "meses"} adelantado: sales de deudas en ${esc(ymLabel(L.debtFree))}.`]);
  if (now.invest) al.push(["info", `Este mes toca invertir ${COP(now.invest)}. <a href="#operar">Ir a comprar</a>`]);
  if (!al.length) al.push(["pos", "Todo en orden: vas según el plan."]);
  setHTML("#md-alerts", `<div class="card-h"><div><h2>Avisos</h2></div></div><div class="alerts">${al.map(([k, h]) => `<div class="alert ${k}">${icon(k === "pos" ? "check" : k === "warn" ? "alert" : "info")}<div>${h}</div></div>`).join("")}</div>`);
  chart(L);
}

const deltaTxt = (d, invert) => (Math.abs(d) < 100 ? "según el plan" : `<span class="${(invert ? d > 0 : d < 0) ? "neg" : "pos"}">${d > 0 ? "+" : "−"}${mm(Math.abs(d))} vs plan</span>`);

function chart(L) {
  const end = range === "plan" ? "2028-12" : "2030-12";
  const rows = L.rows.filter(r => r.ym <= end);
  let cum = 0; const inv = rows.map(r => (cum += r.invest));
  const labels = rows.map(r => ymLabel(r.ym));
  const cols = [
    { label: "Deuda real", data: rows.map(r => r.tot), color: "s2" },
    { label: "Deuda del plan", data: rows.map(r => r.plan ? r.plan.tot : 0), color: "ref", dash: true },
    { label: "Fiducuenta", data: rows.map(r => r.fidu), color: "s1" },
    { label: "Invertido (aportes)", data: inv, color: "s3" },
  ];
  $("#md-ch-sub").textContent = `La deuda punteada es tu plan original; la sólida, lo que va pasando con tus registros.${range === "long" ? " Desde 2029 es proyección." : ""}`;
  $("#md-tbl-v").hidden = !showTable; $("#ch-md").parentElement.hidden = showTable;
  if (showTable) setHTML("#md-tbl-v", chartTable(labels, cols, COP));
  else lineChart("ch-md", labels, cols, COP, v => shortMoney(v));
}
