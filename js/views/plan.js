// Plan: aporte, estrategia, app, frecuencia, meta, retiros planeados y proyección detallada.
import { state, setPlan, compute, DEFAULT_PLAN, NUMERIC, STRATEGIES, isFixed, monthlyLocal, rateFor, planMonths, monthDate, assetsFor, Sim } from "../core/model.js";
import { esc, usd, pct, num, fmtMonth, ymOf, durationText, signed, tone, shortMoney } from "../lib/format.js";
import { setHTML, icon, $, $$, toast } from "../lib/dom.js";
import { uid } from "../lib/store.js";
import { center, syncInvestPlan } from "../core/model.js";
import { M, cur, every, brokerCards, horizon } from "./shared.js";

const field = (label, name, attrs = "", hint = "") => `<label class="field"><span>${label}</span><input name="${name}" ${attrs}>${hint ? `<span class="hint">${hint}</span>` : ""}</label>`;

export function mount(el) {
  el.innerHTML = `<form id="plan-form" autocomplete="off" novalidate class="grid">
    <article class="card"><div class="card-h"><div><h2>Aporte</h2><p>Cuánto, desde cuándo y por cuánto tiempo.</p></div></div>
      <div class="options" role="radiogroup" aria-label="Cómo defines tu aporte">
        <label class="opt"><input type="radio" name="contribMode" value="fixed"><span><b>Monto fijo mensual</b><small>Siempre el mismo valor.</small></span></label>
        <label class="opt"><input type="radio" name="contribMode" value="pct"><span><b>Porcentaje del ingreso</b><small>Crece cuando sube tu salario.</small></span></label>
      </div>
      <div class="form">
        <span data-mode="fixed">${field(`Aporte mensual (<span data-cur></span>)`, "monthly", `type="number" min="0" step="any" inputmode="decimal"`)}</span>
        <span data-mode="pct">${field(`Ingreso neto mensual (<span data-cur></span>)`, "income", `type="number" min="0" step="any" inputmode="decimal"`)}</span>
        <label class="field" data-mode="pct"><span>Porcentaje a invertir <span class="out" id="out-pct"></span></span><input name="savingsPct" type="range" min="1" max="50" step="1"></label>
        <label class="field"><span>Horizonte <span class="out" id="out-years"></span></span><input name="years" type="range" min="1" max="30" step="1"></label>
        ${field("Primera compra", "startMonth", `type="month"`, `<span id="pl-start-hint"></span>`)}
        ${field("Día de pago", "payday", `type="number" min="1" max="31" step="1" inputmode="numeric"`, "Compras el día siguiente")}
        ${field(`Monto inicial (<span data-cur></span>)`, "initial", `type="number" min="0" step="any" inputmode="decimal"`, "Opcional")}
        <label class="field">Moneda de tus ingresos<select name="currency" id="pl-currency"></select></label>
      </div>
    </article>

    <article class="card"><div class="card-h"><div><h2>Qué compras</h2><p>Para aportes pequeños, una sola acción (BRK-B) es lo más eficiente.</p></div></div>
      <div class="options" role="radiogroup" aria-label="Estrategia">${Object.entries(STRATEGIES).map(([k, s]) => `<label class="opt"><input type="radio" name="strategy" value="${k}"><span><b>${esc(s.name)}</b><small>${esc(s.desc)}</small></span></label>`).join("")}</div>
    </article>

    <article class="card"><div class="card-h"><div><h2>Con qué app</h2><p>Las tres mejores para tu aporte, con su costo real y un puntaje de afinidad.</p></div></div><div id="pl-brokers"></div></article>

    <article class="card"><div class="card-h"><div><h2>Frecuencia de compra</h2><p>Con apps sin cobro fijo por depósito, comprar cada mes no cuesta más.</p></div></div>
      <div class="options" role="radiogroup" aria-label="Frecuencia">
        <label class="opt"><input type="radio" name="everyMonths" value="1"><span><b>Cada mes</b><small>Recomendado en Trii o XTB.</small></span></label>
        <label class="opt"><input type="radio" name="everyMonths" value="3"><span><b>Cada 3 meses</b><small>Si la app cobra un mínimo por depósito.</small></span></label>
        <label class="opt"><input type="radio" name="everyMonths" value="6"><span><b>Cada 6 meses</b><small>Solo si cada giro es caro.</small></span></label>
      </div>
    </article>

    <article class="card"><div class="card-h"><div><h2>Meta</h2><p>Opcional. Monto después de costos e impuestos.</p></div></div>
      <div class="form">${field(`Meta (<span data-cur></span>)`, "goal", `type="number" min="0" step="any" inputmode="decimal"`)}${field("Para qué", "goalName", `type="text" maxlength="40" placeholder="Ej.: cuota inicial de vivienda"`)}</div>
      <div id="pl-goal"></div>
    </article>

    <article class="card"><div class="card-h"><div><h2>Retiros planeados</h2><p>Fecha y monto que quieres recibir limpio. Se descuentan de la proyección.</p></div><button type="button" class="btn sm" id="wd-add">${icon("plus")} Agregar retiro</button></div>
      <div class="list-rows" id="wd-list"></div><div id="wd-res"></div>
    </article>

    <details class="card adv"><summary>Ajustes avanzados</summary>
      <div class="form">
        ${field("Aumento anual del aporte o salario (%)", "incomeGrowth", `type="number" step="0.1"`)}
        ${field("Inflación anual en Colombia (%)", "inflation", `type="number" step="0.1"`)}
        ${field("Subida anual del dólar (%)", "devaluation", `type="number" step="0.1"`)}
        ${field("Dólar de hoy (pesos por US$)", "fx0", `type="number" step="any"`)}
        <label class="field"><span>Peso del historial en la proyección <span class="out" id="out-alpha"></span></span><input name="alpha" type="range" min="0" max="100" step="5"><span class="hint">50 % = mitad el rendimiento de los últimos años, mitad un rendimiento prudente de largo plazo</span></label>
        ${field("Rendimiento prudente de largo plazo (% anual en US$)", "anchor", `type="number" step="0.1"`)}
        ${field("Retención de EE. UU. a dividendos (%)", "withholding", `type="number" step="1"`)}
        ${field("Ganancia ocasional (%)", "cgt", `type="number" step="1"`, "Ventas de activos con 2 años o más")}
        ${field("Tu tarifa marginal de renta (%)", "incomeRate", `type="number" step="1"`, "Para ventas de menos de 2 años. Pregunta a tu contador")}
        <label class="check field wide"><input name="rebalance" type="checkbox"> Rebalancear una vez al año</label>
      </div>
      <div data-custom><h3>Costos de tu app (opción «Otra app»)</h3><div class="form">
        ${field("Cobro fijo por depósito o giro (US$)", "wireFee", `type="number" step="0.5" min="0"`)}
        ${field("Cobro por depósito (% del monto)", "depositPct", `type="number" step="0.05" min="0"`)}
        ${field("Mínimo por depósito (US$)", "depositMin", `type="number" step="0.01" min="0"`)}
        ${field("Diferencia al cambiar a dólares (%)", "fxSpread", `type="number" step="0.1" min="0"`)}
        ${field("Comisión por compra (% del monto)", "commPct", `type="number" step="0.05" min="0"`)}
        ${field("Comisión mínima por compra (US$)", "minFee", `type="number" step="0.01" min="0"`)}
        ${field("Cargo fijo por compra (US$)", "perOrder", `type="number" step="0.01" min="0"`)}
        ${field("Cobro por retiro (US$)", "withdrawFee", `type="number" step="0.01" min="0"`)}
        ${field("Comisión por venta (% del monto)", "sellCommPct", `type="number" step="0.05" min="0"`)}
        ${field("4x1000 al retirar (%)", "gmfPct", `type="number" step="0.1" min="0"`, "0,4 si el dinero pasa por una cuenta no exenta")}
      </div></div>
      <div class="actions"><button type="button" class="btn danger" id="pl-reset">Restablecer valores del plan</button></div>
    </details>
  </form>
  <article class="card"><div class="card-h"><div><h2>Proyección detallada</h2><p id="pl-proj-sub"></p></div></div><div id="pl-proj"></div></article>`;

  const form = $("#plan-form", el);
  form.addEventListener("input", e => {
    if (e.target.closest("#wd-list")) return;
    if (e.target.name === "currency") return;
    readForm(); syncOuts();
    clearTimeout(tmr); tmr = setTimeout(renderDynamic, 180);
  });
  $("#pl-currency", el).addEventListener("change", e => {
    const next = e.target.value, ratio = rateFor(next) / rateFor(state.plan.currency), P = { ...state.plan };
    ["monthly", "income", "initial", "goal"].forEach(k => { P[k] = Math.round(P[k] * ratio * 100) / 100; });
    P.withdrawals = P.withdrawals.map(w => ({ ...w, a: Math.round(w.a * ratio * 100) / 100 }));
    P.currency = next; P.fx0 = next === "USD" ? 1 : rateFor(next);
    setPlan(P); writeForm(); renderDynamic();
  });
  el.addEventListener("click", e => {
    const b = e.target.closest("[data-broker]");
    if (b) { setPlan({ ...state.plan, broker: b.dataset.broker }); syncOuts(); renderDynamic(); if (b.dataset.broker === "custom") { const d = $("details.adv", el); d.open = true; d.scrollIntoView({ behavior: "smooth" }); } }
    if (e.target.closest("#wd-add")) {
      const d = monthDate(Math.max(1, Math.round(planMonths() / 2)));
      setPlan({ ...state.plan, withdrawals: [...state.plan.withdrawals, { id: uid(), d: ymOf(d), a: Math.round(monthlyLocal() * 12) || 1000000, n: "" }] });
      renderWdList(); renderDynamic();
    }
    const del = e.target.closest("[data-del-wd]");
    if (del) { setPlan({ ...state.plan, withdrawals: state.plan.withdrawals.filter(w => w.id !== del.dataset.delWd) }); renderWdList(); renderDynamic(); }
    if (e.target.closest("#pl-reset") && confirm("¿Restablecer el plan a los valores iniciales? Tus movimientos no se borran.")) {
      setPlan({ ...DEFAULT_PLAN, fx0: rateFor("COP") }); syncInvestPlan(); writeForm(); renderWdList(); renderDynamic(); toast("Plan restablecido");
    }
  });
  $("#wd-list", el).addEventListener("input", e => {
    const row = e.target.closest("[data-wd]"), k = e.target.dataset.k; if (!row || !k) return;
    const ws = state.plan.withdrawals.map(w => (w.id === row.dataset.wd ? { ...w, [k]: k === "a" ? Math.max(0, parseFloat(e.target.value) || 0) : e.target.value.slice(0, 40) } : w));
    setPlan({ ...state.plan, withdrawals: ws });
    clearTimeout(tmr); tmr = setTimeout(renderDynamic, 250);
  });
  const codes = ["USD", ...Object.keys(state.data.fx?.rates || {})];
  $("#pl-currency", el).innerHTML = codes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  writeForm(); renderWdList();
}
let tmr;

function writeForm() {
  const f = $("#plan-form");
  for (const [k, v] of Object.entries(state.plan)) {
    if (Array.isArray(v)) continue;
    f.querySelectorAll(`[name="${k}"]`).forEach(el => {
      if (el.type === "radio") el.checked = String(el.value) === String(v);
      else if (el.type === "checkbox") el.checked = !!v;
      else el.value = v ?? "";
    });
  }
  syncOuts();
}
function readForm() {
  const f = $("#plan-form"), next = { ...state.plan };
  for (const el of f.elements) {
    if (!el.name || el.disabled || el.closest("#wd-list")) continue;
    if (el.type === "radio") { if (el.checked) next[el.name] = NUMERIC.includes(el.name) ? +el.value : el.value; }
    else if (el.type === "checkbox") next[el.name] = el.checked;
    else next[el.name] = NUMERIC.includes(el.name) ? (parseFloat(el.value) || 0) : el.value;
  }
  setPlan(next);
}
function syncOuts() {
  const P = state.plan;
  $("#out-pct").textContent = `${P.savingsPct} % · ${M(P.income * P.savingsPct / 100)} al mes`;
  $("#out-years").textContent = `${P.years} ${P.years === 1 ? "año" : "años"}`;
  $("#out-alpha").textContent = `${P.alpha} %`;
  $$("[data-cur]").forEach(s => { s.textContent = P.currency; });
  $$("#plan-form [data-mode]").forEach(el => { el.hidden = el.dataset.mode !== (isFixed() ? "fixed" : "pct"); });
  $$("#plan-form [data-custom]").forEach(el => { el.hidden = P.broker !== "custom"; });
  // El aporte y la fecha de inicio no se editan aquí: salen de tu plan (lo que sobra del 20 %), mes a mes.
  const L = center(), locked = !!L && P.currency === "COP";
  for (const n of ["startMonth", "monthly", "contribMode", "everyMonths"]) $$(`#plan-form [name=${n}]`).forEach(i => { i.disabled = locked; });
  $("#plan-form [name=startMonth]").value = P.startMonth;
  $("#plan-form [name=monthly]").value = P.monthly;
  $("#pl-start-hint").innerHTML = locked ? `La fija tu plan: cuando no debas nada y el fondo esté completo. El aporte varía mes a mes; ver <a href="#bolsas">Bolsas y tu 20 %</a>.` : "";
}
function renderWdList() {
  const ws = state.plan.withdrawals, last = ymOf(monthDate(planMonths()));
  setHTML("#wd-list", ws.length ? ws.map(w => `<div class="edit-row" data-wd="${esc(w.id)}">
      <label class="field">Fecha<input type="month" data-k="d" value="${esc(w.d)}" min="${esc(state.plan.startMonth)}" max="${esc(last)}"></label>
      <label class="field">Recibir (${esc(cur())})<input type="number" data-k="a" min="0" step="any" inputmode="decimal" value="${w.a || ""}"></label>
      <label class="field">Para qué<input type="text" data-k="n" maxlength="40" value="${esc(w.n)}" placeholder="Ej.: viaje"></label>
      <button type="button" class="del" data-del-wd="${esc(w.id)}" aria-label="Quitar retiro">${icon("x")}</button></div>`).join("")
    : `<p class="muted">Sin retiros planeados.</p>`);
}

export function render() { syncOuts(); renderDynamic(); }

function renderDynamic() {
  const R = compute(); if (!R) return;
  const { det, mc, p, assets } = R, last = mc.bands.at(-1);
  setHTML("#pl-brokers", brokerCards(R, true));

  // meta
  const P = state.plan;
  if (P.goal > 0) {
    const m = Sim.solveMonths(assets, p, P.goal), r = Sim.solveSavings(assets, p, P.goal, isFixed() ? 100 : 1);
    const need = r == null ? null : (isFixed() ? P.monthly * r : P.income * r);
    setHTML("#pl-goal", `<div class="callout">Con tu plan llegas a ${P.goalName ? `«${esc(P.goalName)}»` : "tu meta"} en <b>${m ? durationText(m) : "más de 50 años"}</b>${m ? ` (${esc(fmtMonth(monthDate(m)))})` : ""}. Probabilidad de lograrlo en ${P.years} años: <b>${pct(mc.probGoal)}</b>.
      ${need == null ? "Ni multiplicando el aporte se logra en este plazo: amplía el horizonte o ajusta la meta." : `Para lograrlo en ${P.years} años necesitas aportar <b class="num">${M(need)}</b> al mes${need > monthlyLocal() ? ` (${M(need - monthlyLocal())} más que hoy)` : " (ya lo cumples)"}.`}</div>`);
  } else setHTML("#pl-goal", "");

  // retiros
  const evs = det.wdEvents, valid = new Set(evs.map(e => e.id));
  const outside = P.withdrawals.filter(w => w.a > 0 && w.d && !valid.has(w.id));
  setHTML("#wd-res", (evs.length ? `${horizon(R)}<div class="rows">${evs.map((e, i) => `<div class="row"><span><span class="dot-n">${i + 1}</span>${esc(fmtMonth(monthDate(e.t)))}<small>vendes ${M(e.gross)} · impuesto a apartar ${M(e.tax)} · costos ${M(e.cost)} · queda invertido ${M(e.valueAfter)}${e.short ? " · <b class='neg'>no alcanza</b>" : ""}${e.t <= 24 ? " · lo comprado hace menos de 2 años tributa como renta" : ""}</small></span><span class="v num">${M(e.net)}</span></div>`).join("")}</div>
      <p class="note">El impuesto no se descuenta al vender: lo pagas en la declaración del año siguiente. Apártalo ese mismo día.</p>` : "")
    + outside.map(w => `<p class="note neg">El retiro de ${esc(w.d)} está fuera del horizonte y no se tiene en cuenta.</p>`).join(""));

  // proyección detallada
  const avgFx = (p.fx0 + det.fxEnd) / 2, c = det.costs;
  const items = [
    ["Comisiones de compra", c.commissions * avgFx], ["Depósitos y giros", c.wire * avgFx], ["Cambio de pesos a dólares", c.spread * avgFx],
    ["Retención de EE. UU. a dividendos", c.dividendTax * avgFx], ["Costos de tus retiros", c.withdraw * avgFx], ["Impuesto al vender", det.saleTax + det.withdrawTax],
  ];
  const tot = items.reduce((s, x) => s + x[1], 0);
  const altKey = P.strategy === "brk" ? "top5" : "brk", altAssets = assetsFor(altKey, p), alt = altAssets.length ? Sim.simulate(altAssets, p) : null;
  const swr = det.afterTax * 0.04 / 12;
  // En pantallas angostas la tabla usa cifras compactas para que quepa sin desplazarse.
  const YM = matchMedia("(max-width: 560px)").matches ? v => `$ ${shortMoney(v)}` : M;
  $("#pl-proj-sub").textContent = `${STRATEGIES[P.strategy].name} · ${p.broker.name} · ${every(P.everyMonths)} · ${fmtMonth(monthDate(1))} a ${fmtMonth(monthDate(planMonths()))}`;
  setHTML("#pl-proj", `<div class="kpis">
      <div class="kpi hero"><span class="kpi-l">Valor estimado al final</span><span class="kpi-v num">${M(det.afterTax)}</span><span class="kpi-s">≈ ${M(det.afterTaxReal)} en pesos de hoy</span></div>
      <div class="kpi"><span class="kpi-l">Aportas</span><span class="kpi-v num">${M(det.contributed)}</span><span class="kpi-s">${det.withdrawn ? `retiras ${M(det.withdrawn)}` : "sin retiros"}</span></div>
      <div class="kpi"><span class="kpi-l">Rango probable</span><span class="kpi-v num">${M(last.p10)}</span><span class="kpi-s">a ${M(last.p90)} · prob. de perder ${pct(mc.probLoss)}</span></div>
    </div>
    <div class="grid g2">
      <div><h3>Costos e impuestos en todo el plan</h3><div class="rows">${items.map(([k, v]) => `<div class="row"><span>${k}</span><span class="v num">${M(v)}</span></div>`).join("")}
        <div class="row total"><span>Total</span><span class="v num">${M(tot)} <small>${pct(tot / (det.contributed || 1), 1)} de lo que aportas</small></span></div></div></div>
      <div><h3>Año por año</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Año</th><th scope="col" class="r">Aportado</th><th scope="col" class="r">Valor neto</th><th scope="col" class="r">En pesos de hoy</th></tr></thead>
        <tbody>${det.yearly.filter(r => r.year > 0).map(r => `<tr><td>${num(r.year, 1)}</td><td class="r num">${YM(r.contribLocal)}</td><td class="r num">${YM(r.afterTaxLocal)}</td><td class="r num">${YM(r.realLocal)}</td></tr>`).join("")}</tbody></table></div></div>
    </div>
    ${alt ? `<h3>Comparación de estrategia</h3><div class="rows">
      <div class="row"><span>${esc(STRATEGIES[P.strategy].name)} (tu plan)</span><span class="v num">${M(det.afterTax)}</span></div>
      <div class="row"><span>${esc(STRATEGIES[altKey].name)}</span><span class="v num">${M(alt.afterTax)}</span></div>
      <div class="row total"><span>Diferencia</span><span class="v num ${tone(det.afterTax - alt.afterTax)}">${signed(det.afterTax - alt.afterTax, cur())}</span></div></div>` : ""}
    <h3>Ingreso que podría generar</h3>
    <p>Al final del plan, retirando el 4 % al año (referencia histórica para no agotar el capital): <b class="num">${M(swr)}</b> al mes.</p>
    <p class="note">Supuestos: rendimiento esperado en dólares = ${P.alpha} % historial + ${100 - P.alpha} % rendimiento prudente (${P.anchor} %), inflación ${P.inflation} %, dólar +${P.devaluation} % al año. Volatilidad histórica del portafolio: ${pct(R.mc.sigmaAnnual, 1)} anual. Las proyecciones no son promesas.</p>`);
}
