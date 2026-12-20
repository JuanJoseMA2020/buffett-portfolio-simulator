// Deudas y punto de partida: ¿cuándo empezar a invertir? Plan en 4 pasos con los datos que el usuario guarda en su equipo.
import { state, setPlan, monthlyLocal } from "../core/model.js";
import { esc, money, pct, ymOf, fmtMonth, durationText, shortMoney } from "../lib/format.js";
import { setHTML, icon, $, toast } from "../lib/dom.js";
import { store, uid } from "../lib/store.js";
import { debtPlan, toEA } from "../lib/finance.js";
import { lineChart, chartTable } from "../lib/charts.js";

const C = v => money(v, "COP");
const UNITS = { ea: "% efectivo anual (E.A.)", mv: "% mensual (M.V.)", nam: "% nominal anual mes vencido (N.A.M.V.)" };
const EXPECTED_RETURN = 0.11; // referencia prudente en pesos para comparar (estimación, no promesa)
let D, showTable = false;

const monthAt = m => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + m, 1); };
const idxOf = ym => { const [y, mo] = ym.split("-").map(Number), d = new Date(); return (y - d.getFullYear()) * 12 + (mo - 1 - d.getMonth()); };
const nextYM = () => ymOf(monthAt(1));

export function mount(el) {
  D = store.debts();
  el.innerHTML = `<div id="pp-mine" class="grid"></div>
    <details class="card adv" id="pp-sim" ${store.myplan() ? "" : "open"}><summary>Simular otro escenario (opcional)</summary><div class="grid">
    <p class="lead">Úsalo solo si tu situación cambia y quieres probar otra ruta. Lo que escribas se guarda solo en este equipo.</p>
    <div class="kpis" id="pp-kpis"></div>
    <article class="card"><div class="card-h"><div><h2>Antes de invertir</h2><p>Seis condiciones de una inversión sana.</p></div></div><div id="pp-checks"></div></article>
    <div class="grid g2">
      <article class="card"><div class="card-h"><div><h2>Tu mes</h2><p>Valores en pesos.</p></div></div>
        <form class="form" id="pp-form" novalidate autocomplete="off">
          <label class="field">Dinero disponible al mes para deudas y ahorro<input name="budget" type="number" min="0" step="any" inputmode="decimal"><span class="hint">Lo que queda después de tus gastos de vida</span></label>
          <label class="field">Gastos de vida al mes<input name="expenses" type="number" min="0" step="any" inputmode="decimal"><span class="hint">Base para el fondo de emergencia</span></label>
          <label class="field">Ahorro de emergencia que ya tienes<input name="savings" type="number" min="0" step="any" inputmode="decimal"></label>
          <label class="field">Meses de gastos en el fondo<input name="fundMonths" type="number" min="1" max="12" step="1" inputmode="numeric"><span class="hint">Entre 3 y 6 es lo habitual</span></label>
          <label class="field">Deuda «cara» desde (% E.A.)<input name="threshold" type="number" min="0" max="60" step="0.5"><span class="hint">Las deudas con tasa igual o mayor se pagan antes de invertir</span></label>
          <fieldset class="field wide"><legend>Orden de pago de las deudas caras</legend><div class="seg" role="radiogroup">
            <label><input type="radio" name="method" value="avalanche"> Tasa más alta primero</label>
            <label><input type="radio" name="method" value="snowball"> Saldo más pequeño primero</label></div></fieldset>
        </form>
      </article>
      <article class="card"><div class="card-h"><div><h2>Tus deudas</h2><p>Saldo, tasa y cuota mínima.</p></div><button type="button" class="btn sm" id="pp-add">${icon("plus")} Agregar deuda</button></div>
        <div class="list-rows" id="pp-debts"></div>
        <h3>Ingresos extra</h3><p class="muted">Primas, bonos o cesantías que irán a deudas o al fondo.</p>
        <div class="list-rows" id="pp-extras"></div><button type="button" class="btn sm ghost" id="pp-add-x">${icon("plus")} Agregar ingreso extra</button>
      </article>
    </div>
    <article class="card"><div class="card-h"><div><h2>Tu ruta</h2><p id="pp-sub"></p></div></div><div id="pp-res"></div></article>
    <article class="card"><div class="card-h"><div><h2>Deuda y fondo mes a mes</h2></div><button type="button" class="btn sm ghost" id="pp-tbl">Ver tabla</button></div>
      <div class="chart"><canvas id="ch-debt" aria-label="Saldo total de deudas y fondo de emergencia por mes"></canvas></div><div class="chart-tbl" id="pp-tbl-v" hidden></div></article></div></details>`;

  const form = $("#pp-form", el);
  for (const k of ["budget", "expenses", "savings", "fundMonths", "threshold"]) form.elements[k].value = D[k] || "";
  form.querySelectorAll('[name="method"]').forEach(r => { r.checked = r.value === D.method; });
  form.addEventListener("input", () => {
    for (const k of ["budget", "expenses", "savings", "fundMonths", "threshold"]) D[k] = parseFloat(form.elements[k].value) || 0;
    D.method = form.querySelector('[name="method"]:checked')?.value || "avalanche";
    save();
  });
  el.addEventListener("click", e => {
    if (e.target.closest("#pp-add")) { D.debts.push({ id: uid(), name: "", balance: 0, rate: 0, unit: "ea", minPay: 0 }); save(true); }
    if (e.target.closest("#pp-add-x")) { D.extras.push({ id: uid(), d: nextYM(), amount: 0, name: "" }); save(true); }
    const dd = e.target.closest("[data-del-debt]"); if (dd) { D.debts = D.debts.filter(x => x.id !== dd.dataset.delDebt); save(true); }
    const dx = e.target.closest("[data-del-x]"); if (dx) { D.extras = D.extras.filter(x => x.id !== dx.dataset.delX); save(true); }
    if (e.target.closest("#pp-tbl")) { showTable = !showTable; e.target.closest("#pp-tbl").textContent = showTable ? "Ver gráfico" : "Ver tabla"; renderResult(); }
    const use = e.target.closest("[data-use-start]");
    if (use) { setPlan({ ...state.plan, startMonth: use.dataset.useStart }); toast(`Primera compra: ${fmtMonth(new Date(`${use.dataset.useStart}-15T00:00:00`))}`); renderResult(); }
  });
  el.addEventListener("change", e => {
    const ck = e.target.closest("[data-check]");
    if (ck) { D.checks[ck.dataset.check] = ck.checked; save(); }
  });
  const onRow = (list, attr) => e => {
    const row = e.target.closest(`[${attr}]`), k = e.target.dataset.k; if (!row || !k) return;
    const item = D[list].find(x => x.id === row.getAttribute(attr)); if (!item) return;
    item[k] = ["name", "unit", "d"].includes(k) ? e.target.value : Math.max(0, parseFloat(e.target.value) || 0);
    save();
  };
  $("#pp-debts", el).addEventListener("input", onRow("debts", "data-debt"));
  $("#pp-debts", el).addEventListener("change", onRow("debts", "data-debt"));
  $("#pp-extras", el).addEventListener("input", onRow("extras", "data-x"));
  renderLists();
}

let tmr;
function save(redrawLists = false) {
  store.saveDebts(D);
  if (redrawLists) renderLists();
  clearTimeout(tmr); tmr = setTimeout(renderResult, 200);
}

function renderLists() {
  setHTML("#pp-debts", D.debts.length ? D.debts.map(d => `<div class="edit-row debt" data-debt="${esc(d.id)}">
      <label class="field">Nombre<input type="text" data-k="name" maxlength="40" value="${esc(d.name)}" placeholder="Ej.: tarjeta"></label>
      <label class="field">Saldo<input type="number" data-k="balance" min="0" step="any" inputmode="decimal" value="${d.balance || ""}"></label>
      <label class="field">Tasa<input type="number" data-k="rate" min="0" step="any" inputmode="decimal" value="${d.rate || ""}"></label>
      <label class="field">Tipo de tasa<select data-k="unit">${Object.entries(UNITS).map(([k, t]) => `<option value="${k}" ${d.unit === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label class="field">Cuota mínima<input type="number" data-k="minPay" min="0" step="any" inputmode="decimal" value="${d.minPay || ""}"></label>
      <button type="button" class="del" data-del-debt="${esc(d.id)}" aria-label="Quitar deuda">${icon("x")}</button></div>`).join("")
    : `<p class="muted">Sin deudas registradas. Si no tienes, solo necesitas el fondo de emergencia.</p>`);
  setHTML("#pp-extras", D.extras.map(x => `<div class="edit-row" data-x="${esc(x.id)}">
      <label class="field">Mes<input type="month" data-k="d" value="${esc(x.d)}" min="${nextYM()}"></label>
      <label class="field">Monto<input type="number" data-k="amount" min="0" step="any" inputmode="decimal" value="${x.amount || ""}"></label>
      <label class="field">Concepto<input type="text" data-k="name" maxlength="40" value="${esc(x.name)}" placeholder="Ej.: prima de junio"></label>
      <button type="button" class="del" data-del-x="${esc(x.id)}" aria-label="Quitar ingreso extra">${icon("x")}</button></div>`).join(""));
}

export function render() { renderMine(); renderResult(); }

// ------------------------------------------------------------------ tu plan (desde tu enlace personal)
let mineTable = false;
const ymDate = ym => new Date(`${ym}-15T00:00:00`);
const monthsBetween = (a, b) => (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();

function renderMine() {
  const P = store.myplan(), box = $("#pp-mine");
  if (!P) {
    setHTML(box, `<article class="card"><div class="empty">${icon("lock")}<p><b>Tu plan aún no está en este dispositivo</b>Ábrelo con tu enlace personal: se carga solo y no tienes que llenar nada. Tus datos no se publican en la página.</p></div></article>`);
    return;
  }
  const today = new Date(), nowYM = ymOf(today), S = P.series;
  const cur = [...S].reverse().find(r => r[0] <= nowYM) || S[0];
  const start = ymDate(P.start), freeRow = S.find(r => r[1] === 0), fundRow = S.find(r => r[2] >= P.fund3);
  const paid = Math.max(0, P.debtStart - cur[1]), prog = P.debtStart ? paid / P.debtStart : 0;
  const toStart = monthsBetween(today, start);
  const stepState = d => (d <= today.toISOString().slice(0, 10) ? "done" : "");
  const nextIdx = P.steps.findIndex(x => x[0] > today.toISOString().slice(0, 10));
  const fmtD = iso => new Date(`${iso}T00:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });

  setHTML(box, `
    <div class="kpis">
      <div class="kpi hero"><span class="kpi-l">Empiezas a invertir</span><span class="kpi-v">${esc(fmtMonth(start))}</span><span class="kpi-s">${toStart > 0 ? `faltan ${durationText(toStart)} · ` : ""}${C(P.monthly)} al mes, de tu 30 % «para ti»</span></div>
      <div class="kpi"><span class="kpi-l">Deuda según tu plan (${esc(fmtMonth(ymDate(cur[0])))})</span><span class="kpi-v num">${C(cur[1])}</span><span class="kpi-s">pagado ${pct(prog)} de ${C(P.debtStart)}</span></div>
      <div class="kpi"><span class="kpi-l">Sin deudas</span><span class="kpi-v">${freeRow ? esc(fmtMonth(ymDate(freeRow[0]))) : "—"}</span><span class="kpi-s">intereses del plan ≈ ${C(P.interest)}</span></div>
    </div>
    <article class="card"><div class="card-h"><div><h2>Por qué ${esc(fmtMonth(start))} y no antes</h2></div></div>
      <ol class="steps">
        <li class="step ${cur[1] === 0 ? "done" : "now"}"><span class="n">1</span><div><b>Primero las deudas</b><small>Pagarlas «rinde» su tasa, garantizado: la tarjeta ≈ 28 % y el Crédito 2 16,2 % al año. Las acciones rinden quizá ~11 % al año en pesos, sin garantía (estimado).</small></div></li>
        <li class="step ${fundRow && fundRow[0] <= nowYM ? "done" : cur[1] === 0 ? "now" : ""}"><span class="n">2</span><div><b>Luego el fondo de emergencias</b><small>3 meses de tu 50 % (≈ ${C(P.fund3)}) en la Fiducuenta. Tu plan lo completa en ${fundRow ? esc(fmtMonth(ymDate(fundRow[0]))) : "—"} con la prima.</small></div></li>
        <li class="step ${P.start <= nowYM ? "done now" : ""}"><span class="n">3</span><div><b>Después, invertir ${C(P.monthly)} al mes</b><small>Sale de tu 30 % «para ti» (≈ ${C(P.paraTi)} al mes en 2028, o sea ${pct(P.monthly / (P.paraTi || 1), 1)}). Nunca del 20 % de ahorro ni del fondo de vivienda.</small></div></li>
      </ol>
      <div class="meter pos" aria-label="Deuda pagada"><i data-w="${(prog * 100).toFixed(1)}"></i></div>
    </article>
    <article class="card"><div class="card-h"><div><h2>Tus hitos</h2><p>Del plan del ${P.asOf ? esc(fmtD(P.asOf)) : "—"}.</p></div></div>
      <ol class="steps">${P.steps.map((x, i) => `<li class="step ${stepState(x[0])} ${i === nextIdx ? "now" : ""}"><span class="n">${i + 1}</span><div><b>${esc(x[1])}</b> <span class="badge ${i === nextIdx ? "info" : ""}">${esc(fmtD(x[0]))}</span><small>${esc(x[2])}</small></div></li>`).join("")}</ol>
    </article>
    <article class="card"><div class="card-h"><div><h2>Deuda y ahorro mes a mes</h2><p>Saldos al cierre de cada mes según tu plan.</p></div><button type="button" class="btn sm ghost" id="pp-mine-tbl">${mineTable ? "Ver gráfico" : "Ver tabla"}</button></div>
      <div class="chart"><canvas id="ch-mine" aria-label="Deuda total, fondo de emergencias y fondo de vivienda por mes"></canvas></div><div class="chart-tbl" id="pp-mine-tv" hidden></div>
      <p class="note">El fondo de vivienda es para el apartamento: <b>no va a acciones</b>, porque lo necesitas en 2 a 3 años.</p></article>
    <article class="card"><div class="card-h"><div><h2>Tus deudas</h2></div></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Deuda</th><th scope="col" class="r">Saldo inicial</th><th scope="col">Tasa</th><th scope="col" class="r">Al año (E.A.)</th><th scope="col" class="r">Pagada</th></tr></thead>
      <tbody>${P.debts.map(d => `<tr><td>${esc(d[0])}</td><td class="r num">${C(d[4])}</td><td>${esc(d[1])}</td><td class="r num">${pct(d[2], 1)}</td><td class="r">${d[3] ? `${d[3] <= today.toISOString().slice(0, 10) ? `<span class="badge pos">${icon("check")} ${esc(fmtD(d[3]))}</span>` : esc(fmtD(d[3]))}` : "—"}</td></tr>`).join("")}</tbody></table></div></article>
    ${P.risks.length ? `<article class="card"><div class="card-h"><div><h2>Qué puede mover la fecha</h2></div></div><ul class="plain">${P.risks.map(r => `<li>${icon("alert")} ${esc(r)}</li>`).join("")}</ul>
      <p class="note">Si cambia tu plan, pídeme un enlace nuevo y ábrelo: reemplaza este.</p>
      <div class="actions"><button type="button" class="btn sm danger" id="pp-mine-del">Quitar mi plan de este dispositivo</button></div></article>` : ""}`);

  const labels = S.map(r => fmtMonth(ymDate(r[0])));
  const cols = [{ label: "Deuda total", data: S.map(r => r[1]), color: "s2" }, { label: "Fondo de emergencias", data: S.map(r => r[2]), color: "s1" }, { label: "Fondo de vivienda", data: S.map(r => r[3]), color: "s3", dash: true }];
  $("#pp-mine-tv").hidden = !mineTable; $("#ch-mine").parentElement.hidden = mineTable;
  if (mineTable) setHTML("#pp-mine-tv", chartTable(labels, cols, C));
  else lineChart("ch-mine", labels, cols, C, v => shortMoney(v));

  $("#pp-mine-tbl").onclick = () => { mineTable = !mineTable; renderMine(); };
  const del = $("#pp-mine-del");
  if (del) del.onclick = () => { if (confirm("¿Quitar tu plan de este dispositivo? Podrás cargarlo otra vez con tu enlace.")) { localStorage.removeItem("cp.myplan.v1"); renderMine(); } };
}

function compute() {
  const debts = D.debts.filter(d => d.balance > 0).map(d => ({ id: d.id, name: d.name || "Deuda", balance: d.balance, rate: toEA(d.rate / 100, d.unit), minPay: d.minPay }));
  const extras = D.extras.filter(x => x.amount > 0 && /^\d{4}-\d{2}$/.test(x.d)).map(x => ({ m: idxOf(x.d) + 1, amount: x.amount })).filter(x => x.m >= 1);
  const input = { debts, budget: D.budget, expenses: D.expenses, savings: D.savings, fundMonths: D.fundMonths, threshold: D.threshold / 100, method: D.method, extras };
  return { debts, input, plan: debtPlan(input), alt: debts.length > 1 ? debtPlan({ ...input, method: D.method === "avalanche" ? "snowball" : "avalanche" }) : null };
}

function renderResult() {
  const { debts, plan: R, alt } = compute(), filled = D.budget > 0 && D.expenses > 0;
  const at = m => (m == null ? null : monthAt(m));
  const label = m => (m == null ? "—" : m === 0 ? "Ya" : esc(fmtMonth(at(m))));
  const highDebt = debts.filter(d => d.rate >= D.threshold / 100);
  const startYM = R.steps.investAt != null ? ymOf(at(R.steps.investAt)) : null;
  const planStart = state.plan.startMonth;

  setHTML("#pp-kpis", [
    `<div class="kpi hero"><span class="kpi-l">Puedes empezar a invertir</span><span class="kpi-v">${!filled ? "Completa tus datos" : startYM ? esc(fmtMonth(new Date(`${startYM}-15T00:00:00`))) : "Revisa tu presupuesto"}</span><span class="kpi-s">${filled && R.steps.investAt != null ? `en ${durationText(R.steps.investAt)}` : "según tus deudas y tu fondo"}</span></div>`,
    `<div class="kpi"><span class="kpi-l">Deudas caras pagadas</span><span class="kpi-v">${filled ? label(R.steps.highPaidAt) : "—"}</span><span class="kpi-s">${highDebt.length} con tasa ≥ ${D.threshold} % E.A.</span></div>`,
    `<div class="kpi"><span class="kpi-l">Fondo de emergencia completo</span><span class="kpi-v">${filled ? label(R.steps.fundAt) : "—"}</span><span class="kpi-s">meta ${C(R.fundTarget)}</span></div>`,
  ].join(""));

  const checks = [
    { ok: filled && !highDebt.length, auto: true, t: "Sin deudas caras", d: highDebt.length ? `Tienes ${highDebt.length} deuda(s) con tasa de ${D.threshold} % E.A. o más. Pagarlas «rinde» esa tasa, garantizado. Una inversión en acciones rinde, en promedio, cerca de ${pct(EXPECTED_RETURN)} al año en pesos y sin garantía.` : filled ? "Ninguna deuda supera el umbral." : "Completa tus datos abajo." },
    { ok: filled && D.savings >= R.fundTarget && R.fundTarget > 0, auto: true, t: "Fondo de emergencia completo", d: `${C(D.savings)} de ${C(R.fundTarget)} (${D.fundMonths} meses de gastos), en una cuenta de ahorro o fiducia a la vista. No en acciones.` },
    { ok: state.plan.years >= 5, auto: true, t: "Dinero que no vas a necesitar en 5 años o más", d: `Tu plan tiene un horizonte de ${state.plan.years} años. Lo que necesites antes (vivienda, estudios) va en ahorro seguro, no aquí.` },
    { key: "risk", t: "Aceptas ver caídas del 30 % o más sin vender", d: "Ha pasado varias veces (2008, 2020, 2022). Quien vende en la caída convierte una pérdida temporal en definitiva." },
    { key: "account", t: "Tienes tu cuenta abierta y el formulario W-8BEN firmado", d: "El W-8BEN certifica ante EE. UU. que no eres residente allá; sin él la app no te deja operar. Colombia no tiene tratado tributario con EE. UU., así que los dividendos siguen con retención del 30 %." },
    { key: "policy", t: "Revisaste la política de inversiones personales de tu empleador", d: "Algunas empresas, sobre todo del sector financiero, piden reportar o limitan las inversiones personales." },
  ];
  setHTML("#pp-checks", `<ul class="checklist">${checks.map(c => {
    const ok = c.auto ? c.ok : D.checks[c.key];
    return `<li class="${ok ? "done" : ""}">${c.auto ? `<span class="st ${ok ? "pos" : "warn"}">${icon(ok ? "check" : "alert")}<span class="sr">${ok ? "Cumplido" : "Pendiente"}</span></span>` : `<input type="checkbox" data-check="${c.key}" id="ck-${c.key}" ${ok ? "checked" : ""}>`}
      <div><label ${c.auto ? "" : `for="ck-${c.key}"`}><b>${c.t}</b></label><small>${c.d}</small></div></li>`;
  }).join("")}</ul>`);

  if (!filled) {
    $("#pp-sub").textContent = "";
    setHTML("#pp-res", `<div class="empty">${icon("shield")}<p>Escribe cuánto te queda al mes, tus gastos de vida y tus deudas para calcular tu fecha de inicio.</p></div>`);
    $("#ch-debt").closest(".card").hidden = true; return;
  }
  const steps = [
    { m: R.steps.starterAt, t: "Fondo inicial", d: `Un mes de gastos (${C(R.starter)}) para no volver a endeudarte ante un imprevisto.` },
    { m: R.steps.highPaidAt, t: "Pagar deudas caras", d: highDebt.length ? `${D.method === "avalanche" ? "Primero la de tasa más alta" : "Primero la de menor saldo"}. Todo el dinero libre va aquí, además de las cuotas mínimas.` : "No tienes deudas caras." },
    { m: R.steps.fundAt, t: "Fondo de emergencia completo", d: `${D.fundMonths} meses de gastos: ${C(R.fundTarget)}.` },
    { m: R.steps.investAt, t: "Empezar a invertir", d: `Las deudas baratas siguen con su cuota normal. Disponible para invertir: hasta ${C(R.investable)} al mes; tu plan usa ${C(monthlyLocal())}.` },
  ];
  const nowIdx = steps.findIndex(s => s.m == null || s.m > 0);
  $("#pp-sub").textContent = `Intereses que pagarás en el camino: ${C(R.interestTotal)}.`;
  setHTML("#pp-res", `${!R.ok ? `<div class="alert neg" role="alert">${icon("alert")}<div>${R.budgetShort > 0 ? `Tu dinero disponible no cubre las cuotas mínimas: faltan <b>${C(R.budgetShort)}</b> al mes. Prioridad: renegociar plazos o recortar gastos.` : "Con estos valores no se terminan de pagar las deudas caras. Revisa el presupuesto."}</div></div>` : ""}
    <ol class="steps">${steps.map((s, i) => `<li class="step ${s.m === 0 || (s.m != null && i < nowIdx) ? "done" : i === nowIdx ? "now" : ""}"><span class="n">${i + 1}</span><div><b>${s.t}</b> <span class="badge ${s.m != null ? "info" : "warn"}">${label(s.m)}</span><small>${s.d}</small></div></li>`).join("")}</ol>
    ${R.debts.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Deuda</th><th scope="col" class="r">Tasa E.A.</th><th scope="col">Tipo</th><th scope="col" class="r">Pagada</th><th scope="col" class="r">Intereses</th></tr></thead>
      <tbody>${R.debts.map(d => `<tr><td>${esc(d.name)}</td><td class="r num">${pct(d.rate, 1)}</td><td>${d.high ? `<span class="badge neg">Cara</span>` : `<span class="badge">Normal</span>`}</td><td class="r">${d.paidAt ? esc(fmtMonth(at(d.paidAt))) : d.high ? "—" : "con su cuota"}</td><td class="r num">${C(d.interest)}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${alt ? `<p class="note">Con el otro orden (${D.method === "avalanche" ? "saldo más pequeño primero" : "tasa más alta primero"}) pagarías ${C(alt.interestTotal)} de intereses${alt.steps.investAt != null ? ` y empezarías en ${esc(fmtMonth(at(alt.steps.investAt)))}` : ""}. ${alt.interestTotal > R.interestTotal ? "Tu orden actual es más barato." : alt.interestTotal < R.interestTotal ? "Ese orden es más barato." : "Da igual."}</p>` : ""}
    ${debts.some(d => d.rate < D.threshold / 100 && d.rate >= EXPECTED_RETURN - 0.01) ? `<p class="note">Tienes deudas con tasa cercana a lo que rendiría la inversión (${pct(EXPECTED_RETURN)} estimado en pesos). Abonarles es igual de bueno y sin riesgo; invertir solo gana por diversificar.</p>` : ""}
    ${startYM ? `<div class="callout">${startYM === planStart ? `${icon("check")} Tu plan ya empieza en ${esc(fmtMonth(new Date(`${startYM}-15T00:00:00`)))}.` : `Tu plan arranca en ${esc(fmtMonth(new Date(`${planStart}-15T00:00:00`)))}. <button type="button" class="btn sm primary" data-use-start="${startYM}">Usar ${esc(fmtMonth(new Date(`${startYM}-15T00:00:00`)))} en mi plan</button>`}</div>` : ""}`);

  $("#ch-debt").closest(".card").hidden = false;
  const tl = R.timeline, labels = tl.map(r => fmtMonth(at(r.m)));
  $("#pp-tbl-v").hidden = !showTable; $("#ch-debt").parentElement.hidden = showTable;
  const cols = [{ label: "Deuda total", data: tl.map(r => r.debt) }, { label: "Fondo de emergencia", data: tl.map(r => r.fund) }];
  if (showTable) setHTML("#pp-tbl-v", chartTable(labels, cols, C));
  else lineChart("ch-debt", labels, [{ ...cols[0], color: "s2" }, { ...cols[1], color: "s1" }], C, v => shortMoney(v));
}
