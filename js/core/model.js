// Estado de la app y reglas del dominio (plan, costos, portafolio). Las vistas solo leen de aquí.
import { store } from "../lib/store.js";
import { buildLots, valuation, cashFlows, performance, replicate, monthlyHistory, maxDrawdown } from "../lib/finance.js";
import { todayISO, ymOf } from "../lib/format.js";
import { run as runLedger, investSchedule } from "./ledger.js";

const Sim = globalThis.Sim;
export { Sim };

const nextMonth = () => { const d = new Date(); d.setMonth(d.getMonth() + 1, 1); return ymOf(d); };
// Primera compra recomendada tras revisar el plan de deudas del dueño (sin deudas en feb-2028 y fondo de
// emergencia de 3 meses completo en jun-2028). Si esa fecha ya pasó, se usa el mes siguiente.
const RECOMMENDED_START = "2028-07";
const defaultStart = () => (nextMonth() > RECOMMENDED_START ? nextMonth() : RECOMMENDED_START);

export const DEFAULT_PLAN = Object.freeze({
  currency: "COP", contribMode: "fixed", monthly: 120000, income: 0, savingsPct: 10, years: 8, initial: 0, goal: 0, goalName: "",
  strategy: "brk", everyMonths: 1, payday: 15, startMonth: defaultStart(), broker: "auto",
  incomeGrowth: 0, inflation: 5, devaluation: 3, fx0: null, alpha: 50, anchor: 8,
  wireFee: 0, fxSpread: 1, depositPct: 0, depositMin: 0, commPct: 0.2, minFee: 0, perOrder: 0, withdrawFee: 0, sellCommPct: 0.2, gmfPct: 0,
  withholding: 30, cgt: 15, incomeRate: 19, rebalance: false, withdrawals: [],
});
export const NUMERIC = ["monthly", "income", "savingsPct", "years", "initial", "goal", "everyMonths", "payday", "incomeGrowth", "inflation", "devaluation", "fx0", "alpha", "anchor", "wireFee", "fxSpread", "depositPct", "depositMin", "commPct", "minFee", "perOrder", "withdrawFee", "sellCommPct", "gmfPct", "withholding", "cgt", "incomeRate"];
const BROKER_KEYS = ["auto", "trii", "xtb", "hapi", "ibkr", "custom"];
export const STRATEGIES = {
  brk: { name: "Berkshire Hathaway (BRK-B)", short: "BRK-B", desc: "Una sola acción que contiene todo el portafolio y los negocios propios de Berkshire. Sin dividendos: no pierdes el 30 % de retención. Una sola comisión." },
  top5: { name: "Las 5 posiciones principales", short: "Top 5", desc: "Las 5 acciones más grandes del portafolio de Berkshire, en su misma proporción. Más comisiones y dividendos con retención del 30 %." },
  top10: { name: "Las 10 posiciones principales", short: "Top 10", desc: "Más diversificado. Conviene con aportes de varios cientos de dólares." },
  all: { name: "Portafolio completo", short: "Completo", desc: "Réplica de todas las posiciones. Muchas órdenes pequeñas: solo para montos grandes." },
};

export const state = { data: null, quotes: null, plan: null, planData: null, prefs: store.prefs(), rev: 0 };

// ------------------------------------------------------------------ centro: tu plan real (deudas, ahorro, inversión)
let lcache = { rev: -1, L: null };
/** Compras registradas por mes, en pesos (para que el plan sepa cuánto invertiste de verdad). */
function investedByMonth() {
  const out = {}, fx = state.data?.fx?.rates?.COP || 4000;
  for (const t of store.tx()) if (t.type === "buy") { const ym = t.date.slice(0, 7); out[ym] = (out[ym] || 0) + (t.shares * t.price + t.fee) * (t.fx || fx); }
  return out;
}
/** Resultado del motor del plan (en caché por versión). null si el plan no cargó. */
export function center() {
  if (!state.planData) return null;
  if (lcache.rev === state.rev && lcache.L) return lcache.L;
  lcache = { rev: state.rev, L: runLedger(state.planData, store.ledger(), { today: ymOf(new Date()), invested: investedByMonth() }) };
  return lcache.L;
}
/** El mismo motor con otro escenario o fecha de entrega (para probar «¿y si sale peor?»). No cambia nada guardado. */
let scache = {};
export function centerWith(o = {}) {
  if (!state.planData) return null;
  const k = `${state.rev}|${o.scenario || "b"}|${o.entrega || ""}|${o.pause ?? ""}|${o.share ?? ""}`;
  if (scache.k === k) return scache.L;
  const rec = store.ledger();
  if (o.pause != null) rec.params.pause = o.pause;
  if (o.share != null) rec.params.investShare = o.share;
  scache = { k, L: runLedger(state.planData, rec, { today: ymOf(new Date()), invested: investedByMonth(), scenario: o.scenario, entrega: o.entrega }) };
  return scache.L;
}
/** El motor con tus registros cambiados por `mut`, sin guardar nada: para comparar opciones antes de elegir. */
let wcache = { rev: -1, m: new Map() };
export function whatIf(key, mut) {
  if (!state.planData) return null;
  if (wcache.rev !== state.rev) wcache = { rev: state.rev, m: new Map() };
  if (!wcache.m.has(key)) { const rec = store.ledger(); mut(rec); wcache.m.set(key, runLedger(state.planData, rec, { today: ymOf(new Date()), invested: investedByMonth() })); }
  return wcache.m.get(key);
}
/** Guarda cambios en tus registros del plan y recalcula todo. */
export function saveRecords(mut) { const r = store.ledger(); mut(r); store.saveLedger(r); state.rev++; syncInvestPlan(); }
/** El plan de inversión (fecha de inicio y aporte) sale del motor: lo que sobra del 20 %. */
export function syncInvestPlan() {
  const L = center(); if (!L || !state.plan) return;
  const start = L.investStart || state.plan.startMonth;
  const first = L.byYM[start]?.planInvest || L.byYM[start]?.invest || state.plan.monthly;
  if (state.plan.startMonth !== start || state.plan.monthly !== Math.round(first) || state.plan.contribMode !== "fixed" || state.plan.everyMonths !== 1) {
    state.plan = { ...state.plan, startMonth: start, monthly: Math.round(first), contribMode: "fixed", everyMonths: 1 };
    store.savePlan(state.plan); state.rev++;
  }
}

// ------------------------------------------------------------------ plan
export function sanitizePlan(o) {
  const src = o && typeof o === "object" ? o : {};
  const out = { ...DEFAULT_PLAN };
  for (const k of Object.keys(DEFAULT_PLAN)) {
    if (!(k in src) || k === "withdrawals") continue;
    out[k] = NUMERIC.includes(k) ? (Number.isFinite(parseFloat(src[k])) ? Math.max(0, parseFloat(src[k])) : DEFAULT_PLAN[k]) : k === "rebalance" ? !!src[k] : String(src[k]).slice(0, 60);
  }
  if (!STRATEGIES[out.strategy]) out.strategy = DEFAULT_PLAN.strategy;
  if (!BROKER_KEYS.includes(out.broker)) out.broker = "auto";
  if (!["fixed", "pct"].includes(out.contribMode)) out.contribMode = "fixed";
  if (![1, 3, 6].includes(+out.everyMonths)) out.everyMonths = 1;
  if (!/^\d{4}-\d{2}$/.test(out.startMonth)) out.startMonth = defaultStart();
  out.years = Math.min(30, Math.max(1, Math.round(out.years)));
  out.payday = Math.min(31, Math.max(1, Math.round(out.payday)));
  out.savingsPct = Math.min(90, out.savingsPct);
  out.withdrawals = (Array.isArray(src.withdrawals) ? src.withdrawals : []).slice(0, 24).map((w, i) => ({
    id: String(w.id || `w${i}`).slice(0, 24), d: /^\d{4}-\d{2}$/.test(w.d) ? w.d : "", a: Math.max(0, parseFloat(w.a) || 0), n: String(w.n || "").slice(0, 40),
  }));
  return out;
}
export function setPlan(next) { state.plan = sanitizePlan(next); store.savePlan(state.plan); state.rev++; }

export const isFixed = () => state.plan.contribMode !== "pct";
export const monthlyLocal = () => (isFixed() ? state.plan.monthly : state.plan.income * state.plan.savingsPct / 100);
export const rateFor = cur => (cur === "USD" ? 1 : (state.data?.fx?.rates?.[cur] || 1));
export const fxNow = () => (state.plan.currency === "USD" ? 1 : (state.plan.fx0 || rateFor(state.plan.currency)));

// meses del plan: 1 = mes de la primera compra
const startYM = () => (state.plan.startMonth || defaultStart()).split("-").map(Number);
export const planMonths = () => Math.round(state.plan.years * 12);
export function planMonth(ym) { const [sy, sm] = startYM(), [y, m] = String(ym).split("-").map(Number); return (y - sy) * 12 + (m - sm) + 1; }
export function monthDate(t) { const [sy, sm] = startYM(); return new Date(sy, sm - 1 + t - 1, 15); }
export const monthYM = t => ymOf(monthDate(t));
export function planWithdrawals() {
  return state.plan.withdrawals.filter(w => w.d && w.a > 0).map(w => ({ id: w.id, t: planMonth(w.d), net: w.a, n: w.n }))
    .filter(w => w.t >= 1 && w.t <= planMonths()).sort((a, b) => a.t - b.t);
}

/** Fechas de compra programadas (el día después del pago) entre dos fechas. */
export function scheduledDates(from, to, limit = 1200) {
  const [y, m] = startYM(), k = Math.max(1, state.plan.everyMonths | 0), out = [];
  for (let i = 0; i < limit; i++) {
    const mm = m - 1 + i * k, last = new Date(y, mm + 1, 0).getDate();
    const d = new Date(y, mm, Math.min(state.plan.payday || 1, last - 1) + 1);
    if (to && d > to) break;
    if (!from || d >= from) out.push(d);
    if (!to && out.length >= limit) break;
  }
  return out;
}
export function nextPurchases(n) { const now = new Date(); now.setHours(0, 0, 0, 0); return scheduledDates(now, null, 600).slice(0, n); }

// ------------------------------------------------------------------ datos de mercado
export const NAMES = { AAPL: "Apple", AXP: "American Express", KO: "Coca-Cola", GOOGL: "Alphabet", GOOG: "Alphabet", BAC: "Bank of America", CVX: "Chevron", OXY: "Occidental Petroleum", MCO: "Moody's", CB: "Chubb", KHC: "Kraft Heinz", DVA: "DaVita", SIRI: "SiriusXM", LEN: "Lennar", "LEN-B": "Lennar", KR: "Kroger", VRSN: "VeriSign", NYT: "The New York Times", NUE: "Nucor", COF: "Capital One", ALLY: "Ally Financial", DHI: "D.R. Horton", NVR: "NVR", LPX: "Louisiana-Pacific", JEF: "Jefferies", LLYVK: "Liberty Live", LLYVA: "Liberty Live", "BRK-B": "Berkshire Hathaway", V: "Visa", MA: "Mastercard", AMZN: "Amazon", UNH: "UnitedHealth", DPZ: "Domino's Pizza", POOL: "Pool Corp", STZ: "Constellation Brands", SPY: "S&P 500 (SPY)" };
const titleCase = s => String(s || "").toLowerCase().replace(/\b([a-záéíóúñ])/g, c => c.toUpperCase()).replace(/\b(Inc|Corp|Co|Ltd|Plc|Spa|Del|New|Com|Cl [abc])\b\.?/gi, "").replace(/\s+/g, " ").trim();
export const nameOf = (ticker, issuer) => NAMES[ticker] || titleCase(issuer || ticker);

/** Cotización intradía si es más reciente que el cierre diario; si no, null. */
export function quoteOf(t) {
  const q = state.quotes, d = state.data;
  if (!q?.quotes?.[t] || !d) return null;
  return new Date(q.updated_at) > new Date(d.updated_at) ? q.quotes[t] : null;
}
/** Estado de los precios: en vivo (intradía) o cierre diario. */
export function priceStatus() {
  const q = state.quotes, d = state.data;
  const live = !!q && new Date(q.updated_at) > new Date(d.updated_at);
  // Hora de la última operación real (no la de descarga): el fin de semana muestra el viernes.
  const ts = live ? Object.values(q.quotes).map(x => Date.parse(x.ts)).filter(Number.isFinite) : [];
  const at = new Date(ts.length ? Math.max(...ts) : live ? q.updated_at : d.updated_at);
  return { live, at, fresh: live && (Date.now() - at) / 6e4 < 45, source: live ? q.source : "cierre diario" };
}
export function priceOf(t) {
  const lq = quoteOf(t); if (lq) return lq.price;
  const d = state.data; if (!d) return null;
  const h = d.holdings.find(x => x.ticker === t && x.market);
  if (h) return h.market.price;
  return d.benchmarks?.[t]?.price ?? null;
}
export const seriesOf = t => state.data?.series?.[t] || null;
export function marketOf(t) { const d = state.data; return d.holdings.find(x => x.ticker === t && x.market)?.market || d.benchmarks?.[t] || null; }

/** Posiciones de Berkshire agrupadas por empresa (une clases como GOOGL y GOOG). */
export function universe() {
  const d = state.data; if (!d) return [];
  const byName = new Map();
  for (const h of d.holdings) {
    if (!h.ticker || !(h.market?.price > 0)) continue;
    const key = h.issuer.toUpperCase().replace(/[^A-Z]/g, "");
    const cur = byName.get(key);
    if (!cur) byName.set(key, { ticker: h.ticker, name: nameOf(h.ticker, h.issuer), value: h.value_usd, weight: h.weight, market: h.market, change: h.change, change_pct: h.change_pct, also: [] });
    else { cur.value += h.value_usd; cur.weight += h.weight; cur.also.push(h.ticker); }
  }
  return [...byName.values()].sort((a, b) => b.value - a.value);
}
export function assetsFor(strategy, p) {
  let picked;
  if (strategy === "brk") {
    const m = state.data?.benchmarks?.["BRK-B"]; if (!m) return [];
    picked = [{ ticker: "BRK-B", name: "Berkshire Hathaway", value: 1, market: m }];
  } else {
    const u = universe();
    picked = strategy === "top5" ? u.slice(0, 5) : strategy === "top10" ? u.slice(0, 10) : u;
  }
  const sum = picked.reduce((s, a) => s + a.value, 0) || 1;
  return picked.map(a => ({ ticker: a.ticker, name: a.name, w: a.value / sum, price: a.market.price, y: Math.max(0, a.market.div_yield || 0), mu: Sim.expectedReturn(a.market, p), market: a.market }));
}

// ------------------------------------------------------------------ costos por app
export const customBroker = () => {
  const P = state.plan;
  return { name: "Otra app", wireFee: P.wireFee, fxSpread: P.fxSpread / 100, depositPct: P.depositPct / 100, depositMin: P.depositMin, commPct: P.commPct / 100, minFee: P.minFee, perShare: 0, maxFeePct: 0, perOrder: P.perOrder, withdrawFee: P.withdrawFee, sellCommPct: P.sellCommPct / 100, gmfPct: P.gmfPct / 100, divFeePct: 0, safety: 50, ease: 50, est: [] };
};
export function ranking(p) {
  const assets = assetsFor(state.plan.strategy, p);
  return Sim.affinity(monthlyLocal() / (p.fx0 || 1), state.plan.everyMonths, assets.length ? assets : [{ w: 1, price: 100 }]);
}
export function activeBroker(p) {
  const b = state.plan.broker;
  if (b === "custom") return { key: "custom", ...customBroker() };
  const key = b === "auto" || !Sim.BROKERS[b] ? ranking(p)[0].key : b;
  return { key, ...Sim.BROKERS[key] };
}

/** Parámetros del motor de simulación a partir del plan. */
export function simParams() {
  const P = state.plan, isUsd = P.currency === "USD";
  const base = {
    income: isFixed() ? P.monthly : P.income, savingsRate: isFixed() ? 1 : P.savingsPct / 100, years: P.years, initial: P.initial, goal: P.goal,
    everyMonths: P.everyMonths, incomeGrowth: P.incomeGrowth / 100, inflation: P.inflation / 100,
    devaluation: isUsd ? 0 : P.devaluation / 100, fx0: fxNow(),
    alpha: P.alpha / 100, anchor: P.anchor / 100, withholding: P.withholding / 100, cgt: P.cgt / 100,
    rebalance: !!P.rebalance, withdrawals: planWithdrawals(),
  };
  // Aportes mes a mes desde el motor del plan (varían: pausas para completar el fondo, aumentos de sueldo).
  const L = center();
  if (L && P.currency === "COP") base.contribs = investSchedule(L, P.startMonth, Math.round(P.years * 12));
  const b = activeBroker(base);
  for (const k of Sim.COST_KEYS) base[k] = b[k] || 0;
  if (isUsd) base.fxSpread = 0;
  base.broker = b;
  return base;
}

// ------------------------------------------------------------------ cálculo principal (en caché por versión)
let cache = { rev: -1, R: null };
export function compute() {
  if (cache.rev === state.rev && cache.R) return cache.R;
  const p = simParams(), assets = assetsFor(state.plan.strategy, p);
  if (!assets.length) return null;
  const det = Sim.simulate(assets, p);
  const sigma = Sim.portfolioSigmaMonthly(assets, state.data.series || {});
  const mc = Sim.monteCarlo(assets, p, sigma, 1000, 42);
  cache = { rev: state.rev, R: { p, assets, det, mc, sigma } };
  return cache.R;
}
export const invalidate = () => { state.rev++; };

/** Variación del día de lo que tienes, con cotizaciones intradía (null si no hay). */
export function dayChange(rows) {
  let usdNow = 0, usdPrev = 0, n = 0;
  for (const r of rows) { const q = quoteOf(r.ticker); if (q?.prev) { usdNow += r.shares * q.price; usdPrev += r.shares * q.prev; n++; } }
  return n ? { usd: usdNow - usdPrev, pct: usdPrev ? usdNow / usdPrev - 1 : 0 } : null;
}

// ------------------------------------------------------------------ portafolio real
export function portfolio() {
  const tx = store.tx(), fx = fxNow(), today = todayISO();
  const lots = buildLots(tx, fx);
  const val = valuation(lots, priceOf, fx);
  const perfLocal = performance(cashFlows(lots, val, fx, today, true), today);
  const perfUsd = performance(cashFlows(lots, val, fx, today, false), today);
  const spy = seriesOf("SPY"), spyPx = priceOf("SPY");
  const bench = spy && spyPx && lots.txs.length ? replicate(lots.txs, spy, spyPx) : null;
  const history = monthlyHistory(lots.txs, seriesOf, spy);
  const dd = history.length ? maxDrawdown(history.map(h => h.value / (h.invested || 1))) : 0;
  const fees = lots.txs.reduce((s, t) => s + t.fee, 0);
  return { tx: lots.txs, lots, val, perfLocal, perfUsd, bench, history, dd, fees, fx, today };
}

/** Disciplina: compras programadas que ya vencieron vs. compras registradas. */
export function discipline(txs) {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const [sy, sm] = startYM();
  const due = scheduledDates(new Date(sy, sm - 1, 1), now);
  const buyDates = [...new Set(txs.filter(t => t.type === "buy").map(t => t.date))].map(d => new Date(`${d}T00:00:00`));
  const DAY = 864e5;
  const matched = due.map(d => buyDates.some(b => b >= new Date(d - 20 * DAY) && b <= new Date(+d + 30 * DAY)));
  const lastDue = due.at(-1), grace = !!lastDue && (now - lastDue) / DAY <= 10 && !matched.at(-1);
  let streak = 0;
  for (let i = matched.length - 1 - (grace ? 1 : 0); i >= 0 && matched[i]; i--) streak++;
  const missed = matched.filter((x, i) => !x && !(grace && i === matched.length - 1)).length;
  return { due, matched, grace, streak, missed };
}

/** Precio actual frente al máximo de 12 meses (cierres mensuales). Solo informativo. */
export function offHigh(ticker) {
  const s = seriesOf(ticker), price = priceOf(ticker);
  if (!s || s.length < 6 || !price) return null;
  const max = Math.max(...s.slice(-12).map(x => x[2] ?? x[1]), price);
  return price / max - 1;
}
