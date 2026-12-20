// Componentes compartidos entre vistas.
import { state, Sim, priceStatus, dayChange, monthlyLocal, ranking, planMonths, monthDate, monthYM, planWithdrawals, nextPurchases, STRATEGIES, offHigh } from "../core/model.js";
import { esc, money, usd, pct, num, fmtMonth, fmtDate } from "../lib/format.js";
import { icon } from "../lib/dom.js";
import { purchaseBreakdown } from "../lib/finance.js";
import { store } from "../lib/store.js";
import { journey } from "../core/journey.js";

export const cur = () => state.plan.currency;

/** Barra de estado de precios: en vivo (intradía) o cierre diario, y variación del día de lo que tienes. */
export function liveBar(rows = []) {
  const st = priceStatus(), dc = dayChange(rows), fx = state.plan.currency === "USD" ? 1 : (state.plan.fx0 || state.data.fx?.rates?.[state.plan.currency] || 1);
  const today = st.at.toDateString() === new Date().toDateString();
  const t = st.live ? (today ? `hoy ${st.at.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" })}` : st.at.toLocaleString("es-CO", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })) : st.at.toLocaleDateString("es-CO", { day: "numeric", month: "short" });
  return `<div class="livebar" role="status"><span class="live ${st.fresh ? "on" : ""}"><i aria-hidden="true"></i>${st.live ? (st.fresh ? "En vivo" : "Último precio") : "Cierre"} · ${esc(t)}</span>
    ${dc ? `<span>Hoy: <b class="num ${dc.usd > 0 ? "pos" : dc.usd < 0 ? "neg" : ""}">${dc.usd > 0 ? "+" : dc.usd < 0 ? "−" : ""}${M(Math.abs(dc.usd) * fx)} (${dc.pct > 0 ? "+" : dc.pct < 0 ? "−" : ""}${pct(Math.abs(dc.pct), 2)})</b></span>` : ""}
    <small class="muted">${st.live ? "Precios intradía (IEX) cada ~20 min con la bolsa abierta. Pueden diferir unos centavos de tu app." : "Se actualiza en horario de bolsa de Nueva York."}</small></div>`;
}
export const M = v => money(v, cur());
export const every = k => (k === 1 ? "cada mes" : `cada ${k} meses`);

export function alertBox(a) {
  const ic = { info: "info", warn: "alert", neg: "alert", pos: "check" }[a.kind] || "info";
  return `<div class="alert ${a.kind}" role="${a.kind === "neg" ? "alert" : "status"}">${icon(ic)}<div>${a.html}</div>${a.id ? `<button type="button" class="x" data-dismiss="${esc(a.id)}" aria-label="Descartar aviso">${icon("x")}</button>` : ""}</div>`;
}
export function dismiss(id) {
  const p = store.prefs(); p.dismissed = [...new Set([...(p.dismissed || []), id])].slice(-200); store.savePrefs(p); state.prefs = p;
}
export const isDismissed = id => (state.prefs.dismissed || []).includes(id);

// ------------------------------------------------------------------ desglose de una compra
/** Calcula lo que pasa con un monto: cambio, depósito, órdenes y comisiones. current: {ticker: valorUSD}. */
export function quotePurchase(R, amountLocal, current = {}) {
  const p = R.p;
  const tr = Sim.transferNet(amountLocal, p.fx0, p);
  const orders = Sim.buyPlan(R.assets, current, tr.usd, p, 1);
  const bd = purchaseBreakdown(amountLocal, p.fx0, tr, orders, (p.fxSpread || 0) + (p.sellCommPct || 0) + (p.gmfPct || 0));
  return { tr, orders, bd };
}
export function waterfall(bd, fx) {
  const g = bd.grossUsd || 1;
  const row = (cls, label, sub, valUsd, w) => `<div class="wf-row ${cls}"><span>${label}${sub ? `<small>${sub}</small>` : ""}</span><span class="v num">${valUsd < 0 ? "−" : ""}${M(Math.abs(valUsd) * fx)}<small class="num">${usd(Math.abs(valUsd))}</small></span><span class="bar"><i data-w="${w}"></i></span></div>`;
  return `<div class="wf">
    ${row("start", "Lo que aportas", "", bd.grossUsd, 100)}
    ${row("", "Cambio de pesos a dólares", "diferencia frente a la tasa de referencia", -bd.spreadUsd, bd.spreadUsd / g * 100)}
    ${row("", "Depósito o giro", bd.depositUsd ? "cobro de la app o del banco" : "esta app no cobra por depositar", -bd.depositUsd, bd.depositUsd / g * 100)}
    ${row("", "Comisiones de compra", "", -bd.feesUsd, bd.feesUsd / g * 100)}
    ${bd.idleUsd > 0.009 ? row("", "Queda como saldo en la app", "montos muy pequeños para una orden", -bd.idleUsd, bd.idleUsd / g * 100) : ""}
    ${row("end", "Queda invertido", `${pct(bd.investedUsd / g, 1)} de lo que aportas`, bd.investedUsd, bd.investedUsd / g * 100)}
  </div>`;
}
export function costSummary(bd) {
  return `<div class="kpis k3">
    <div class="kpi"><span class="kpi-l">Costo de esta compra</span><span class="kpi-v num">${pct(bd.costPct, 2)}</span><span class="kpi-s num">${usd(bd.costUsd)}</span></div>
    <div class="kpi"><span class="kpi-l">Punto de equilibrio</span><span class="kpi-v num">+${pct(bd.breakeven, 2)}</span><span class="kpi-s">lo que debe subir para recuperar costos</span></div>
    <div class="kpi"><span class="kpi-l">Costo de entrar y salir</span><span class="kpi-v num">${pct(bd.roundTripPct, 2)}</span><span class="kpi-s">incluye vender y volver a pesos</span></div>
  </div>`;
}
export function ordersTable(orders, fx) {
  if (!orders.length) return `<div class="empty"><b>Monto insuficiente</b>Con ese monto no alcanza para una orden. Junta un poco más o compra cada 2–3 meses.</div>`;
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Acción</th><th scope="col">Empresa</th><th scope="col" class="r">Monto</th><th scope="col" class="r">Acciones aprox.</th><th scope="col" class="r">Precio ref.</th><th scope="col" class="r">Comisión</th></tr></thead>
    <tbody>${orders.map(o => { const d = offHigh(o.ticker); return `<tr><td><span class="tk">${esc(o.ticker)}</span></td><td>${esc(o.name || o.ticker)}${d != null && d <= -0.1 ? ` <span class="badge info" title="Precio actual frente a su máximo de 12 meses. No es una señal de compra.">${pct(d)} vs. máx. 12m</span>` : ""}</td><td class="r num"><b>${usd(o.amountUsd)}</b><br><small class="muted">${M(o.amountUsd * fx)}</small></td><td class="r num">${num(o.shares, 4)}</td><td class="r num">${usd(o.price)}</td><td class="r num">${usd(o.feeUsd)}</td></tr>`; }).join("")}</tbody></table></div>`;
}

// ------------------------------------------------------------------ línea de tiempo del horizonte
export function horizon(R, extra = {}) {
  const months = R.det.months, evs = R.det.wdEvents;
  const ticks = [];
  for (let y = 0; y <= state.plan.years; y++) ticks.push(`<span class="hz-tick${y === 0 ? " first" : y === state.plan.years ? " last" : ""}" data-left="${(y * 12 / months * 100).toFixed(2)}"><i></i><small>${y === 0 ? fmtMonth(monthDate(1)) : `Año ${y}`}</small></span>`);
  const pins = evs.map((e, i) => `<span class="hz-pin ${e.short ? "bad" : ""}" data-left="${(e.t / months * 100).toFixed(2)}" title="Retiro ${i + 1}: ${esc(fmtMonth(monthDate(e.t)))}"><b>${i + 1}</b></span>`);
  if (extra.goalT && extra.goalT <= months) pins.push(`<span class="hz-pin goal" data-left="${(extra.goalT / months * 100).toFixed(2)}" title="Meta"><b>Meta</b></span>`);
  const nowYM = new Date().toISOString().slice(0, 7);
  let tNow = 0;
  for (let t = 1; t <= months; t++) if (monthYM(t) <= nowYM) tNow = t;
  if (tNow > 0) pins.push(`<span class="hz-pin now" data-left="${(tNow / months * 100).toFixed(2)}" title="Hoy"><b>Hoy</b></span>`);
  return `<div class="hz" role="img" aria-label="Línea de tiempo del plan de ${fmtMonth(monthDate(1))} a ${fmtMonth(monthDate(months))}"><div class="hz-track"><span class="hz-fill" data-w="${(tNow / months * 100).toFixed(2)}"></span>${ticks.join("")}${pins.join("")}</div></div>`;
}

// ------------------------------------------------------------------ apps (brókers)
export const BROKER_INFO = {
  trii: { tag: "Colombiana · Superfinanciera", pros: ["La vigila la Superintendencia Financiera de Colombia (opera con Acciones & Valores)", "Depósito en pesos por PSE gratis (mínimo $1.000) y retiro gratis si ya operaste", "0,2 % por compra y 0,2 % por venta, sin cobro fijo: eficiente con montos pequeños"], cons: ["No publica cuánto cobra por pasar pesos a dólares (aquí se asume ~1 %)", "Al volver de dólares a pesos puede aplicar el 4x1000 (aquí se incluye 0,4 %)", "Cobra 1 % de cada dividendo (BRK-B no paga dividendos)"], note: "No contrates triiPro: solo se paga con más de ~$14 millones operados al mes en acciones de EE. UU. Con $120.000 al mes ahorrarías unos $240." },
  xtb: { tag: "Menor costo publicado", pros: ["0 % de comisión en acciones reales (hasta €100.000 al mes)", "0,5 % por cambio de moneda", "Fracciones de acción"], cons: ["Para Colombia opera XTB International, regulada en Belice: menor protección", "Ofrece CFD (productos apalancados). No los uses: compra solo acciones reales", "Depositar con SafetyPay/PSE puede costar ~1,5 % (tarjeta o giro: gratis)"], note: "" },
  hapi: { tag: "Cuenta en EE. UU. · SIPC", pros: ["Regulada en EE. UU. (SEC/FINRA) con protección SIPC", "Fracciones de acción", "App en español con depósito desde Colombia"], cons: ["Depósito por PSE: 0,45 % con mínimo ~US$2. Con montos pequeños pesa mucho", "US$0,15 por cada compra de fracción y US$4,99 por retiro", "US$1,99 al mes si tienes menos de US$1.000 y 60 días sin movimientos"], note: "" },
  ibkr: { tag: "Mayor solidez", pros: ["De los brókers más grandes del mundo, regulado en EE. UU. con SIPC", "Comisiones por orden muy bajas", "Acceso a casi todos los mercados"], cons: ["Solo recibe giro internacional: ~US$25 por giro + 1–2 % de cambio del banco", "Conviene solo si transfieres varios miles de dólares por vez"], note: "" },
};
export function brokerCards(R, interactive) {
  const p = R.p, fx = p.fx0, rk = ranking(p), active = p.broker.key, w = rk[0].weights;
  if (!(monthlyLocal() > 0)) return `<div class="empty"><b>Falta tu aporte mensual</b>Defínelo en Plan para comparar las apps.</div>`;
  const card = (r, i) => {
    const info = BROKER_INFO[r.key], b = Sim.BROKERS[r.key];
    const better = r.best.every !== state.plan.everyMonths && r.pct - r.best.pct >= 0.002 ? `<p class="note">Con esta app conviene comprar ${every(r.best.every)}: el costo baja a ${pct(r.best.pct, 1)}.</p>` : "";
    return `<article class="broker ${r.key === active ? "on" : ""}">
      <div class="broker-h"><span class="rk">${i + 1}</span><div><b>${esc(r.name)}</b><small>${esc(info.tag)}</small></div><div class="score"><b class="num">${r.score}</b><small>afinidad</small></div></div>
      <div class="meter"><i data-w="${r.score}"></i></div>
      <div class="rows">
        <div class="row"><span>Costo al año<small>${pct(r.pct, 2)} de lo que aportas${b.est.length ? " · incluye un estimado" : ""}</small></span><span class="v num">${M(r.cost * fx)}</span></div>
        <div class="row"><span>Por cada compra</span><span class="v num">${usd(r.perBuy)}</span></div>
      </div>
      <ul class="pc">${info.pros.map(x => `<li class="y">${esc(x)}</li>`).join("")}${info.cons.map(x => `<li class="n">${esc(x)}</li>`).join("")}</ul>
      ${info.note ? `<p class="note">${esc(info.note)}</p>` : ""}${better}
      ${interactive ? `<button type="button" class="btn ${state.plan.broker === r.key ? "primary" : ""}" data-broker="${r.key}">${state.plan.broker === r.key ? "Seleccionada" : "Usar esta app"}</button>` : ""}
    </article>`;
  };
  return `<p class="muted">Con <b class="num">${M(monthlyLocal())}</b> al mes (${usd(monthlyLocal() / fx)}) en ${esc(STRATEGIES[state.plan.strategy].name)}, comprando ${every(state.plan.everyMonths)}:</p>
    <div class="brokers">${rk.slice(0, 3).map(card).join("")}</div>
    ${rk.slice(3).map(r => `<p class="note">Fuera del podio: <b>${esc(r.name)}</b> (afinidad ${r.score}) costaría <span class="num">${M(r.cost * fx)}</span> al año, ${pct(r.pct, 1)} de lo que aportas. ${esc(BROKER_INFO[r.key].cons[0])}.</p>`).join("")}
    ${interactive ? `<div class="actions"><button type="button" class="btn sm ${state.plan.broker === "auto" ? "primary" : ""}" data-broker="auto">Usar siempre la de mayor afinidad</button><button type="button" class="btn sm ${state.plan.broker === "custom" ? "primary" : ""}" data-broker="custom">Otra app (costos manuales)</button></div>` : ""}
    <details class="disc"><summary>Cómo se calcula el puntaje</summary>
      <ul class="prose">
        <li><b>Costo para tu monto (${pct(w.wc)}):</b> depósitos, cambio de moneda y comisiones de un año, como porcentaje de lo que aportas.</li>
        <li><b>Solidez y regulación (${pct(w.ws)}):</b> IBKR 95, Trii 90, Hapi 85, XTB 60. Criterio propio basado en quién la vigila y desde qué país. Pesa más cuanto más dinero inviertes.</li>
        <li><b>Facilidad desde Colombia (${pct(w.we)}):</b> depósito en pesos, idioma, sin giros.</li>
      </ul>
      <p class="note">Tarifas tomadas de las páginas de cada app y de comparadores (dic. 2026). Las no publicadas van estimadas: confírmalas antes de depositar. Compuesto no recibe comisiones de ninguna app.</p>
    </details>`;
}

/** Próximas fechas de compra en texto corto. */
export const nextDatesText = n => nextPurchases(n).map(d => fmtDate(d)).join(" · ");
export { planMonths, planWithdrawals };

// ------------------------------------------------------------------ tu camino (piezas que usan varias secciones)
export const fmtD = iso => new Date(`${iso}T00:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
const ymDate = ym => new Date(`${ym}-15T00:00:00`);

/** Botón para marcar o desmarcar un hito. Lo atiende app.js, que actualiza todas las secciones. */
export const stepButton = s => s.doneOn
  ? `<button type="button" class="btn sm ghost" data-step="${esc(s.iso)}" data-on="0">${icon("check")} Hecho el ${esc(fmtD(s.doneOn))} · deshacer</button>`
  : `<button type="button" class="btn sm ${s.status === "late" || s.due ? "primary" : ""}" data-step="${esc(s.iso)}" data-on="1">Ya lo hice</button>`;

/** Aviso para cuando aún no toca comprar: en qué fase vas y qué haces este mes. Vacío si ya estás invirtiendo. */
export function notYet(where) {
  const J = journey();
  if (!J.has || J.investing) return "";
  const n = J.next;
  return `<article class="card gate"><div class="card-h"><div><h2>Todavía no toca ${where}</h2><p>Fase ${J.phase.n} de 3 · ${esc(J.phase.label)}. Tu primera compra: <b>${esc(fmtMonth(ymDate(J.start)))}</b>${J.monthsToStart ? ` (faltan ${J.monthsToStart} ${J.monthsToStart === 1 ? "mes" : "meses"})` : ""}.</p></div></div>
    ${n ? `<div class="nextstep"><span class="kpi-l">Lo que toca ahora</span><b>${esc(n.title)}</b> <span class="badge ${n.status === "late" ? "warn" : "info"}">${n.status === "late" ? "atrasado · " : ""}${esc(fmtD(n.iso))}</span><small>${esc(n.detail)}</small></div>
    <div class="actions">${stepButton(n)}<a class="btn sm ghost" href="#preparacion">Ver mi plan de deudas</a></div>` : ""}
    <p class="note">Abajo puedes ver cómo será, como simulación.</p></article>`;
}

// Versión visible de la app: sirve para saber si el teléfono ya tiene la última.
export const APP_VERSION = "2026.12.20b";
