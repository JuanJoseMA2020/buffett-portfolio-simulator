// Deudas: en el orden en que mueren (bola de nieve), plan frente a real, y cambios de tasa.
import { center, saveRecords, state } from "../core/model.js";
import { DEBTS, DEBT_START, ymDiff } from "../core/ledger.js";
import { esc, pct, ymOf, shortMoney } from "../lib/format.js";
import { setHTML, icon, $, toast } from "../lib/dom.js";
import { lineChart, chartTable } from "../lib/charts.js";
import { COP, mm, ymLabel } from "./shared.js";
import { tile } from "./mes.js";

let showTable = false;

export function mount(el) {
  el.innerHTML = `<div class="tiles" id="dd-tiles"></div>
    <div id="dd-list" class="grid g2"></div>
    <article class="card"><div class="card-h"><div><h2>Deuda total mes a mes</h2><p>Punteada: tu plan. Sólida: lo que va pasando con tus registros.</p></div><button type="button" class="btn sm ghost" id="dd-tbl">Ver tabla</button></div>
      <div class="chart"><canvas id="ch-dd" aria-label="Deuda total real y del plan por mes"></canvas></div><div class="chart-tbl" id="dd-tbl-v" hidden></div></article>
    <article class="card" id="dd-bono"></article>`;
  el.addEventListener("click", e => {
    if (e.target.closest("#dd-tbl")) { showTable = !showTable; e.target.closest("#dd-tbl").textContent = showTable ? "Ver gráfico" : "Ver tabla"; render(); }
    const s = e.target.closest("[data-rate-save]");
    if (s) {
      const k = s.dataset.rateSave, f = s.closest("form"), ea = parseFloat(String(f.elements.ea.value).replace(",", ".")), from = f.elements.from.value;
      if (!(ea >= 0) || !/^\d{4}-\d{2}$/.test(from)) { toast("Escribe la tasa E.A. y desde qué mes"); return; }
      saveRecords(r => { r.rates[k] = { ea: ea / 100, from }; }); toast("Tasa actualizada: todo se recalculó"); render();
    }
    const x = e.target.closest("[data-rate-reset]");
    if (x) { saveRecords(r => { delete r.rates[x.dataset.rateReset]; }); toast("Tasa del plan restablecida"); render(); }
  });
}

export function render() {
  const L = center(); if (!L) return;
  const now = L.now, today = ymOf(new Date()), rec = L.rec;
  const planRows = L.rows.filter(r => r.src === "plan");
  const paidOf = (k, real) => { const r = L.rows.find(x => (real ? x.bal[k] : x.plan?.bal[k] ?? 0) < 1); return r?.ym || null; };
  setHTML("#dd-tiles", [
    tile("Debes hoy", now.tot < 1 ? "0" : COP(now.tot), now.plan ? `plan: ${COP(now.plan.tot)}` : "", now.tot < 1 ? "pos" : "debt"),
    tile("Sin deudas", ymLabel(L.debtFree), L.shift ? `${L.shift > 0 ? "+" : "−"}${Math.abs(L.shift)} ${Math.abs(L.shift) === 1 ? "mes" : "meses"} vs plan (${ymLabel(L.planFree)})` : "según el plan", L.shift > 0 ? "debt" : "pos"),
    tile("Pagado", pct(Math.max(0, DEBT_START - now.tot) / DEBT_START), `de ${COP(DEBT_START)} (14 dic 2026)`),
    tile("Intereses del plan", `~${mm(state.planData.intr)}`, "estimado, en todo el plan"),
  ].join(""));

  // Orden real en que muere cada deuda (empates comparten puesto).
  const order = DEBTS.map((d, i) => ({ d, i, ym: paidOf(d.k, true) || "9999-99" })).sort((a, b) => a.ym.localeCompare(b.ym) || a.i - b.i);
  const months = [...new Set(order.map(o => o.ym))];
  setHTML("#dd-list", order.map(({ d, ym }) => {
    const i = months.indexOf(ym);
    const pPaid = paidOf(d.k, false), rPaid = paidOf(d.k, true), shift = pPaid && rPaid ? ymDiff(pPaid, rPaid) : 0;
    const bal = now.bal[d.k], pb = now.plan?.bal[d.k] ?? 0, prog = 1 - bal / d.start, rt = rec.rates[d.k];
    return `<article class="card debt"><div class="card-h"><div><span class="eyebrow">${i + 1}.º en morir</span><h2>${esc(d.name)}</h2><p>${rt ? `<b>${pct(rt.ea, 2)} E.A.</b> desde ${esc(ymLabel(rt.from))} (antes ${esc(d.rate)})` : esc(d.rate)}</p></div>
      <span class="badge ${bal < 1 ? "pos" : shift > 0 ? "warn" : "info"}">${bal < 1 ? `${icon("check")} pagada` : `se paga ${esc(ymLabel(rPaid))}`}</span></div>
      <div class="meter ${bal < 1 ? "pos" : ""}"><i data-w="${(Math.max(0, prog) * 100).toFixed(1)}"></i></div>
      <div class="rows">
        <div class="row"><span>Saldo hoy</span><span class="v num">${bal < 1 ? "0" : COP(bal)}</span></div>
        <div class="row"><span>Según el plan</span><span class="v num">${pb < 1 ? "0" : COP(pb)}</span></div>
        <div class="row"><span>Saldo al 14 dic 2026</span><span class="v num">${COP(d.start)}</span></div>
        <div class="row"><span>Queda en 0</span><span class="v">${esc(ymLabel(rPaid))}${shift ? ` <small class="${shift > 0 ? "neg" : "pos"}">${shift > 0 ? "+" : "−"}${Math.abs(shift)} m vs plan</small>` : ""}</span></div>
      </div>
      ${bal >= 1 ? `<details><summary>¿Te cambiaron la tasa?</summary><form class="form" novalidate>
        <label class="field">Tasa nueva (% E.A.)<input name="ea" type="number" inputmode="decimal" step="0.01" min="0" value="${rt ? (rt.ea * 100).toFixed(2) : ""}" placeholder="${(d.ea * 100).toFixed(2)}"></label>
        <label class="field">Desde<input name="from" type="month" value="${rt?.from || today}"></label>
        <div class="actions wide"><button type="button" class="btn sm primary" data-rate-save="${d.k}">Guardar tasa</button>${rt ? `<button type="button" class="btn sm ghost" data-rate-reset="${d.k}">Volver a la del plan</button>` : ""}</div></form>
        <p class="note">Si la tasa es mensual, conviértela: (1 + mensual)^12 − 1. Ej.: 2 % mensual ≈ 26,8 % E.A.</p></details>` : ""}
    </article>`;
  }).join(""));

  const labels = planRows.map(r => ymLabel(r.ym));
  const cols = [{ label: "Real", data: planRows.map(r => r.tot), color: "s2" }, { label: "Plan", data: planRows.map(r => r.plan.tot), color: "ref", dash: true }];
  $("#dd-tbl-v").hidden = !showTable; $("#ch-dd").parentElement.hidden = showTable;
  if (showTable) setHTML("#dd-tbl-v", chartTable(labels, cols, COP));
  else lineChart("ch-dd", labels, cols, COP, v => shortMoney(v));

  setHTML("#dd-bono", `<div class="card-h"><div><h2>Si el bono de marzo 2027 sale distinto</h2><p>Del plan original (supuesto: 37,5 M en total).</p></div></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Bono total</th><th scope="col">Sales de deudas</th></tr></thead><tbody>
    ${[["40 M", "30 ene 2028"], ["37,5 M (plan)", "15 feb 2028"], ["35 M", "30 ene 2028 con colchón de 2 M"], ["32,5 M", "28 feb 2028"], ["30 M", "30 mar 2028"]].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</tbody></table></div>
    <p class="note">Cuando llegue, regístralo en <a href="#mes">Mes a mes → marzo 2027</a> («¿Llegó otro monto?») y corrige los abonos: la fecha se recalcula sola con tu dato real.</p>`);
}
