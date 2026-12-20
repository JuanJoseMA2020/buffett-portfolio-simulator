// Operar: comprar (con desglose de costos) y retirar (con impuestos por lote y lo que recibes limpio).
import { state, compute, portfolio, monthlyLocal, fxNow, STRATEGIES, center } from "../core/model.js";
import { esc, usd, pct, num, todayISO } from "../lib/format.js";
import { setHTML, icon, $, $$, toast } from "../lib/dom.js";
import { withdrawalTicket } from "../lib/finance.js";
import { store, uid } from "../lib/store.js";
import { M, cur, quotePurchase, waterfall, costSummary, ordersTable, notYet } from "./shared.js";

let tab = "buy", touched = false, lastQuote = null, lastTicket = null, mood = null;
const MOODS = [["calm", "Tranquilo"], ["doubt", "Con dudas"], ["nervous", "Con miedo"], ["euphoric", "Eufórico"]];
export { MOODS };

/** Horario de la bolsa de Nueva York en hora de Colombia (UTC−5, sin horario de verano). */
function marketHoursCO(d = new Date()) {
  // EE. UU. usa horario de verano del 2.º domingo de marzo al 1.er domingo de noviembre
  const y = d.getFullYear();
  const nthSunday = (m, n) => { const x = new Date(y, m, 1); x.setDate(1 + ((7 - x.getDay()) % 7) + 7 * (n - 1)); return x; };
  const dst = d >= nthSunday(2, 2) && d < nthSunday(10, 1);
  return dst ? "8:30 a. m. – 3:00 p. m." : "9:30 a. m. – 4:00 p. m.";
}

export function mount(el) {
  el.innerHTML = `<div id="op-gate"></div><p class="lead">Antes de operar, mira exactamente cuánto se va en costos e impuestos y cuánto queda trabajando para ti.</p>
    <div class="seg" role="tablist" aria-label="Tipo de operación">
      <button type="button" role="tab" data-tab="buy" aria-selected="true">${icon("down")} Comprar</button>
      <button type="button" role="tab" data-tab="sell" aria-selected="false">${icon("up")} Retirar</button>
    </div>
    <div id="op-buy"></div><div id="op-sell" hidden></div>`;
  el.addEventListener("click", e => {
    const t = e.target.closest("[data-tab]");
    if (t) { tab = t.dataset.tab; $$("[data-tab]", el).forEach(b => b.setAttribute("aria-selected", String(b === t))); render(); return; }
    const m = e.target.closest("[data-mood]");
    if (m) { mood = mood === m.dataset.mood ? null : m.dataset.mood; $$("[data-mood]", el).forEach(b => b.setAttribute("aria-checked", String(b.dataset.mood === mood))); return; }
    if (e.target.closest("#op-register")) registerBuy();
    if (e.target.closest("#op-register-sell")) registerSell();
    if (e.target.closest("#op-sell-all")) { $("#op-net").value = ""; $("#op-net").dataset.all = "1"; renderSell(); }
  });
  el.addEventListener("input", e => {
    if (e.target.id === "op-amount") { touched = true; debounce(renderBuyQuote); }
    if (e.target.id === "op-net") { delete e.target.dataset.all; debounce(renderSell); }
  });
}
let tmr; const debounce = fn => { clearTimeout(tmr); tmr = setTimeout(fn, 200); };

export function render() {
  $("#op-buy").hidden = tab !== "buy"; $("#op-sell").hidden = tab !== "sell";
  setHTML("#op-gate", tab === "buy" ? notYet("comprar") : "");
  if (tab === "buy") renderBuy(); else renderSellShell();
}

// ------------------------------------------------------------------ comprar
function renderBuy() {
  const R = compute(); if (!R) return;
  const pf = portfolio();
  // Monto sugerido: lo que tu plan dice que toca invertir este mes (lo que sobra del 20 %).
  const L = center(), def = Math.round(L?.now.invest || monthlyLocal() * state.plan.everyMonths + (pf.tx.length ? 0 : state.plan.initial));
  if (!$("#op-amount")) {
    setHTML("#op-buy", `<div class="grid g-main">
      <article class="card">
        <div class="card-h"><div><h2>Desglose de la compra</h2><p id="op-app"></p></div></div>
        <div class="form"><label class="field">Monto a invertir (${esc(cur())})<input id="op-amount" type="number" min="0" step="any" inputmode="decimal"></label></div>
        <div id="op-quote"></div>
      </article>
      <article class="card">
        <h2>Antes de enviar la orden</h2>
        <ol class="prose">
          <li>Compra <b>por monto</b> (fracciones) o con <b>orden limitada</b>: fija el precio máximo que aceptas.</li>
          <li>Opera en horario de la bolsa de Nueva York: hoy <b id="op-hours"></b> (hora Colombia). Evita los primeros y últimos 15 minutos, cuando los precios saltan más.</li>
          <li>Verifica que firmaste el formulario <b>W-8BEN</b> en la app: así EE. UU. te trata como inversionista extranjero.</li>
          <li>Usa solo dinero que no vas a necesitar en 5 años o más. Nunca uses crédito para invertir.</li>
          <li>No compres productos apalancados (CFD, opciones): no son acciones reales.</li>
        </ol>
      </article>
    </div>
    <article class="card"><div class="card-h"><h2>Órdenes sugeridas</h2><span class="badge" id="op-n"></span></div><div id="op-orders"></div></article>
    <article class="card">
      <div class="card-h"><div><h2>Registrar la compra</h2><p>Escribe lo que te confirmó la app. Así tu portafolio, tu rentabilidad y tus impuestos quedan exactos.</p></div></div>
      <div id="op-reg"></div>
    </article>`);
  }
  if (!touched) $("#op-amount").value = def;
  $("#op-hours").textContent = marketHoursCO();
  renderBuyQuote();
}
function renderBuyQuote() {
  const R = compute(); if (!R) return;
  const pf = portfolio(), fx = R.p.fx0, amount = parseFloat($("#op-amount").value) || 0;
  const q = quotePurchase(R, amount, Object.fromEntries(pf.val.rows.map(r => [r.ticker, r.valueUsd])));
  lastQuote = q;
  $("#op-app").textContent = `${STRATEGIES[state.plan.strategy].name} · ${R.p.broker.name} · dólar de referencia ${M(fx)}`;
  setHTML("#op-quote", amount > 0 ? `${costSummary(q.bd)}<h3>De tus pesos a lo invertido</h3>${waterfall(q.bd, fx)}` : `<div class="empty">Escribe un monto.</div>`);
  $("#op-n").textContent = `${q.orders.length} ${q.orders.length === 1 ? "orden" : "órdenes"}`;
  setHTML("#op-orders", ordersTable(q.orders, fx));
  setHTML("#op-reg", q.orders.length ? `<div class="form">
      <label class="field">Fecha<input id="reg-date" type="date" value="${todayISO()}" max="${todayISO()}"></label>
      <label class="field">Dólar que te cobraron (${esc(cur())} por US$)<input id="reg-fx" type="number" step="any" min="0" value="${Math.round(fx * (1 + R.p.fxSpread) * 100) / 100}"><span class="hint">Incluye la diferencia de cambio de la app</span></label>
    </div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Acción</th><th scope="col" class="r">Acciones recibidas</th><th scope="col" class="r">Precio (US$)</th><th scope="col" class="r">Comisión (US$)</th></tr></thead><tbody>
      ${q.orders.map((o, i) => `<tr><td><span class="tk">${esc(o.ticker)}</span></td><td class="r"><input aria-label="Acciones de ${esc(o.ticker)}" data-reg="${i}" data-k="shares" type="number" step="any" min="0" value="${+o.shares.toFixed(6)}"></td><td class="r"><input aria-label="Precio de ${esc(o.ticker)}" data-reg="${i}" data-k="price" type="number" step="any" min="0" value="${o.price}"></td><td class="r"><input aria-label="Comisión de ${esc(o.ticker)}" data-reg="${i}" data-k="fee" type="number" step="any" min="0" value="${+o.feeUsd.toFixed(2)}"></td></tr>`).join("")}
    </tbody></table></div>
    <h3>¿Cómo te sentiste al comprar? <span class="muted">(opcional, para tu bitácora)</span></h3>
    <div class="moods" role="radiogroup" aria-label="Estado de ánimo">${MOODS.map(([k, t]) => `<button type="button" class="mood" data-mood="${k}" role="radio" aria-checked="${mood === k}">${t}</button>`).join("")}</div>
    <div class="form"><label class="field wide">Nota <textarea id="reg-note" maxlength="1200" placeholder="Por qué compraste hoy, qué estaba pasando en el mercado…"></textarea></label></div>
    <div class="actions"><button type="button" class="btn primary" id="op-register">${icon("check")} Registrar compra</button></div>` : "");
}
function registerBuy() {
  if (!lastQuote?.orders.length) return;
  const date = $("#reg-date").value, fx = parseFloat($("#reg-fx").value) || fxNow();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayISO()) { toast("Revisa la fecha"); return; }
  const batch = uid(), tx = store.tx();
  let n = 0;
  lastQuote.orders.forEach((o, i) => {
    const g = k => parseFloat($(`[data-reg="${i}"][data-k="${k}"]`).value);
    const shares = g("shares"), price = g("price"), fee = g("fee") || 0;
    if (shares > 0 && price > 0) { tx.push({ id: uid(), date, type: "buy", ticker: o.ticker, shares, price, fee, fx, batch }); n++; }
  });
  if (!n) { toast("No hay órdenes válidas para registrar"); return; }
  store.saveTx(tx);
  const log = store.log(); log.push({ id: uid(), kind: "buy", batch, date, mood, text: $("#reg-note").value.trim().slice(0, 1200) }); store.saveLog(log);
  mood = null; touched = false;
  toast(`Compra registrada (${n} ${n === 1 ? "orden" : "órdenes"})`);
  location.hash = "#portafolio";
}

// ------------------------------------------------------------------ retirar
function renderSellShell() {
  const pf = portfolio();
  if (!pf.val.rows.length) {
    setHTML("#op-sell", `<article class="card"><div class="empty"><b>Aún no tienes posiciones</b>Cuando registres compras podrás simular un retiro real: qué vender, impuestos por lote y lo que recibes. Para planear retiros futuros usa <a href="#plan">Plan → Retiros planeados</a>.</div></article>`);
    return;
  }
  if (!$("#op-net")) {
    setHTML("#op-sell", `<div class="grid g-main">
      <article class="card">
        <div class="card-h"><div><h2>Simulador de retiro</h2><p>Con tu portafolio real, a precios y dólar de hoy.</p></div></div>
        <div class="form"><label class="field">¿Cuánto necesitas recibir? (${esc(cur())})<input id="op-net" type="number" min="0" step="any" inputmode="decimal" placeholder="Ej.: 1000000"><span class="hint">Monto limpio, después de costos e impuestos</span></label>
          <div class="field"><span>&nbsp;</span><button type="button" class="btn" id="op-sell-all">Simular venta total</button></div></div>
        <div id="op-ticket"></div>
      </article>
      <article class="card">
        <h2>Cómo retirar bien</h2>
        <ol class="prose">
          <li>Vende primero lo que esté <b>por encima de tu mezcla objetivo</b>: retiras y rebalanceas al mismo tiempo.</li>
          <li>Si puedes, espera a que lo comprado cumpla <b>2 años</b>: la ganancia paga ganancia ocasional (15 %) y no se suma a tu renta.</li>
          <li><b>Aparta el impuesto</b> el mismo día que vendes: se paga en la declaración de renta del año siguiente.</li>
          <li>Pide el retiro a tu cuenta en Colombia a tu nombre. Guarda el comprobante de venta y del giro para tu contador.</li>
        </ol>
        <p class="note">Las ventas se asignan por lotes FIFO (primero lo más antiguo), el método que usa esta app para tu costo fiscal.</p>
      </article>
    </div>
    <article class="card" id="op-sell-reg" hidden></article>`);
  }
  renderSell();
}
function renderSell() {
  const R = compute(); if (!R) return;
  const pf = portfolio(), p = R.p, fx = p.fx0;
  const inp = $("#op-net"), all = inp.dataset.all === "1";
  const want = all ? Infinity : parseFloat(inp.value) || 0;
  if (!(want > 0)) { setHTML("#op-ticket", `<div class="empty">Escribe cuánto necesitas o simula la venta total.</div>`); $("#op-sell-reg").hidden = true; return; }
  const t = withdrawalTicket(pf.val, all ? 1e15 : want, { fxNow: fx, fxSpread: p.fxSpread, withdrawFee: p.withdrawFee, sellCommPct: p.sellCommPct, gmfPct: p.gmfPct, cgt: state.plan.cgt / 100, incomeRate: state.plan.incomeRate / 100, today: pf.today });
  lastTicket = t;
  if (!t) return;
  const totalTax = t.taxLong + t.taxShort;
  setHTML("#op-ticket", `${t.short && !all ? `<div class="alert warn">${icon("alert")}<div>Tu portafolio no alcanza: vendiendo todo recibirías ${M(t.net)}.</div></div>` : ""}
    <div class="kpis">
      <div class="kpi"><span class="kpi-l">Vendes</span><span class="kpi-v num">${M(t.grossLocal)}</span><span class="kpi-s num">${usd(t.grossUsd)} · ${pct(t.f, 1)} del portafolio</span></div>
      <div class="kpi"><span class="kpi-l">Impuesto a apartar</span><span class="kpi-v num">${M(totalTax)}</span><span class="kpi-s">se paga en la declaración</span></div>
      <div class="kpi"><span class="kpi-l">Costos de salida</span><span class="kpi-v num">${M(t.spreadLocal + t.sellFeeLocal + t.gmfLocal + t.feeLocal)}</span><span class="kpi-s">cambio, comisión y 4x1000</span></div>
      <div class="kpi hero"><span class="kpi-l">Recibes limpio</span><span class="kpi-v num">${M(t.net)}</span><span class="kpi-s">${all ? "venta total" : `te queda invertido ${M(t.remainingLocal)}`}</span></div>
    </div>
    <h3>Detalle</h3>
    <div class="rows">
      <div class="row"><span>Venta bruta</span><span class="v num">${M(t.grossLocal)}</span></div>
      <div class="row"><span>Cambio de dólares a pesos (${pct(p.fxSpread, 1)})</span><span class="v num neg">−${M(t.spreadLocal)}</span></div>
      <div class="row"><span>Comisión de venta (${pct(p.sellCommPct || 0, 1)})</span><span class="v num neg">−${M(t.sellFeeLocal)}</span></div>
      <div class="row"><span>4x1000 al pasar a pesos (${pct(p.gmfPct || 0, 1)})<small>${p.gmfPct ? "Estimado: confirma con tu app si te lo cobran" : "Esta app no lo cobra en el retiro"}</small></span><span class="v num neg">−${M(t.gmfLocal)}</span></div>
      <div class="row"><span>Cobro por retiro de ${esc(p.broker.name)}</span><span class="v num neg">−${M(t.feeLocal)}</span></div>
      <div class="row"><span>Ganancia de lotes con 2 años o más: ${M(t.gainLong)}<small>Ganancia ocasional ${pct(state.plan.cgt / 100)}</small></span><span class="v num neg">−${M(t.taxLong)}</span></div>
      <div class="row"><span>Ganancia de lotes con menos de 2 años: ${M(t.gainShort)}<small>Se suma a tu renta. Estimado con tu tarifa marginal de ${pct(state.plan.incomeRate / 100)} (ajústala en Plan → Ajustes avanzados)</small></span><span class="v num neg">−${M(t.taxShort)}</span></div>
      <div class="row total"><span>Recibes</span><span class="v num">${M(t.net)}</span></div>
    </div>
    <h3>Qué vender</h3>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Acción</th><th scope="col" class="r">Acciones</th><th scope="col" class="r">Precio</th><th scope="col" class="r">Monto</th></tr></thead>
    <tbody>${t.lines.map(l => `<tr><td><span class="tk">${esc(l.ticker)}</span></td><td class="r num">${num(l.shares, 6)}</td><td class="r num">${usd(l.price)}</td><td class="r num">${usd(l.proceedsUsd)}</td></tr>`).join("")}</tbody></table></div>
    <p class="note">Las pérdidas no se compensan en este cálculo (criterio prudente). Montos con el dólar de hoy: ${M(fx)}.</p>`);
  const reg = $("#op-sell-reg"); reg.hidden = false;
  setHTML(reg, `<div class="card-h"><div><h2>Registrar la venta</h2><p>Cuando la app confirme la venta, guarda los valores reales.</p></div></div>
    <div class="form"><label class="field">Fecha<input id="sell-date" type="date" value="${todayISO()}" max="${todayISO()}"></label>
      <label class="field">Dólar que te pagaron (${esc(cur())} por US$)<input id="sell-fx" type="number" step="any" min="0" value="${Math.round(fx * (1 - p.fxSpread) * 100) / 100}"></label></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Acción</th><th scope="col" class="r">Acciones vendidas</th><th scope="col" class="r">Precio (US$)</th><th scope="col" class="r">Comisión (US$)</th></tr></thead><tbody>
    ${t.lines.map((l, i) => `<tr><td><span class="tk">${esc(l.ticker)}</span></td><td class="r"><input aria-label="Acciones vendidas de ${esc(l.ticker)}" data-sreg="${i}" data-k="shares" type="number" step="any" min="0" value="${+l.shares.toFixed(6)}"></td><td class="r"><input aria-label="Precio de ${esc(l.ticker)}" data-sreg="${i}" data-k="price" type="number" step="any" min="0" value="${l.price}"></td><td class="r"><input aria-label="Comisión de ${esc(l.ticker)}" data-sreg="${i}" data-k="fee" type="number" step="any" min="0" value="0"></td></tr>`).join("")}
    </tbody></table></div>
    <div class="actions"><button type="button" class="btn primary" id="op-register-sell">${icon("check")} Registrar venta</button></div>`);
}
function registerSell() {
  if (!lastTicket?.lines.length) return;
  const date = $("#sell-date").value, fx = parseFloat($("#sell-fx").value) || fxNow();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayISO()) { toast("Revisa la fecha"); return; }
  const pf = portfolio(), held = Object.fromEntries(pf.val.rows.map(r => [r.ticker, r.shares]));
  const batch = uid(), tx = store.tx();
  let n = 0;
  for (const [i, l] of lastTicket.lines.entries()) {
    const g = k => parseFloat($(`[data-sreg="${i}"][data-k="${k}"]`).value);
    const shares = Math.min(g("shares"), held[l.ticker] || 0), price = g("price"), fee = g("fee") || 0;
    if (shares > 0 && price > 0) { tx.push({ id: uid(), date, type: "sell", ticker: l.ticker, shares, price, fee, fx, batch }); n++; }
  }
  if (!n) { toast("No hay ventas válidas"); return; }
  store.saveTx(tx);
  const log = store.log(); log.push({ id: uid(), kind: "sell", batch, date, mood: null, text: "" }); store.saveLog(log);
  toast("Venta registrada");
  location.hash = "#portafolio";
}
