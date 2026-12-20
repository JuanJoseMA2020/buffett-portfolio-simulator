// Cálculos financieros puros (sin DOM ni almacenamiento): se prueban en Node con `npm test`.
// Convenciones: montos en USD salvo que el nombre diga `Local`; fechas "AAAA-MM-DD"; tasas como fracción (0.15 = 15 %).

const DAY = 864e5;
export const toDate = s => new Date(`${String(s).slice(0, 10)}T00:00:00Z`);
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);
/** Plazo mínimo para que la venta tribute como ganancia ocasional en Colombia (activo poseído 2 años o más). */
export const LONG_TERM_DAYS = 730;

/**
 * Tasa interna de retorno anual para flujos con fecha (XIRR).
 * flows: [{date, amount}] (aportes negativos, retiros y valor final positivos). null si no converge.
 */
export function xirr(flows) {
  const fl = flows.filter(f => Number.isFinite(f.amount) && f.amount !== 0);
  if (fl.length < 2 || !fl.some(f => f.amount > 0) || !fl.some(f => f.amount < 0)) return null;
  const t0 = toDate(fl.reduce((m, f) => (f.date < m ? f.date : m), fl[0].date));
  const ts = fl.map(f => (toDate(f.date) - t0) / (365 * DAY));
  const npv = r => fl.reduce((s, f, i) => s + f.amount / Math.pow(1 + r, ts[i]), 0);
  let lo = -0.9999, hi = 10;
  let flo = npv(lo), fhi = npv(hi);
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2, fm = npv(mid);
    if (Math.abs(fm) < 1e-9) return mid;
    if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return (lo + hi) / 2;
}

/** Normaliza una transacción guardada. Las antiguas no tienen `type`: eran compras. */
export function normalizeTx(t) {
  return { ...t, type: t.type === "sell" ? "sell" : "buy", shares: Math.abs(+t.shares || 0), price: +t.price || 0, fee: Math.max(0, +t.fee || 0), fx: +t.fx > 0 ? +t.fx : null };
}

/**
 * Lotes por el método FIFO (primero en entrar, primero en salir), base para impuestos.
 * Cada compra abre un lote con su costo en USD y en moneda local (al dólar del día de compra).
 * fxFallback: dólar a usar si una transacción no guardó el suyo.
 */
export function buildLots(txs, fxFallback) {
  const sorted = txs.map(normalizeTx).filter(t => t.shares > 0 && t.price > 0).sort((a, b) => a.date.localeCompare(b.date) || (a.type === "buy" ? -1 : 1));
  const open = new Map(), realized = [];
  for (const t of sorted) {
    const fx = t.fx || fxFallback;
    const lots = open.get(t.ticker) || [];
    if (t.type === "buy") {
      const costUsd = t.shares * t.price + t.fee;
      lots.push({ ticker: t.ticker, date: t.date, shares: t.shares, costUsd, costLocal: costUsd * fx, fxApprox: !t.fx });
      open.set(t.ticker, lots);
      continue;
    }
    // venta: consume lotes antiguos primero
    let left = t.shares;
    const proceedsUsd = t.shares * t.price - t.fee;
    while (left > 1e-12 && lots.length) {
      const lot = lots[0], take = Math.min(left, lot.shares), frac = take / lot.shares;
      const part = take / t.shares;
      realized.push({
        ticker: t.ticker, buyDate: lot.date, sellDate: t.date, shares: take,
        costUsd: lot.costUsd * frac, costLocal: lot.costLocal * frac,
        proceedsUsd: proceedsUsd * part, proceedsLocal: proceedsUsd * part * fx,
        longTerm: daysBetween(lot.date, t.date) >= LONG_TERM_DAYS,
      });
      lot.shares -= take; lot.costUsd -= lot.costUsd * frac; lot.costLocal -= lot.costLocal * frac;
      if (lot.shares <= 1e-12) lots.shift();
      left -= take;
    }
    open.set(t.ticker, lots);
  }
  return { open, realized, txs: sorted };
}

/**
 * Valoración actual. priceOf(ticker) → precio USD actual (o null). fxNow: moneda local por USD hoy.
 * Devuelve posiciones, totales y la descomposición de la ganancia en "acciones" y "dólar".
 */
export function valuation(lotsResult, priceOf, fxNow) {
  const rows = [];
  for (const [ticker, lots] of lotsResult.open) {
    const shares = lots.reduce((s, l) => s + l.shares, 0);
    if (shares <= 1e-12) continue;
    const costUsd = lots.reduce((s, l) => s + l.costUsd, 0), costLocal = lots.reduce((s, l) => s + l.costLocal, 0);
    const price = priceOf(ticker) ?? (costUsd / shares);
    const valueUsd = shares * price;
    rows.push({ ticker, shares, price, valueUsd, valueLocal: valueUsd * fxNow, costUsd, costLocal, avgCost: costUsd / shares, lots, priced: priceOf(ticker) != null });
  }
  rows.sort((a, b) => b.valueUsd - a.valueUsd);
  const sum = k => rows.reduce((s, r) => s + r[k], 0);
  const valueUsd = sum("valueUsd"), costUsd = sum("costUsd"), costLocal = sum("costLocal");
  const valueLocal = valueUsd * fxNow;
  // Ganancia local = (valorUSD − costoUSD)·dólarHoy  +  Σ costoUSD_lote·(dólarHoy − dólarCompra)
  const stockEffect = (valueUsd - costUsd) * fxNow;
  const fxEffect = costUsd * fxNow - costLocal;
  const realizedLocal = lotsResult.realized.reduce((s, r) => s + r.proceedsLocal - r.costLocal, 0);
  rows.forEach(r => { r.weight = valueUsd ? r.valueUsd / valueUsd : 0; });
  return { rows, valueUsd, valueLocal, costUsd, costLocal, unrealizedLocal: valueLocal - costLocal, stockEffect, fxEffect, realizedLocal };
}

/** Flujos de caja para la TIR, en moneda local o en USD. */
export function cashFlows(lotsResult, val, fxFallback, today, inLocal) {
  const flows = lotsResult.txs.map(t => {
    const fx = t.fx || fxFallback, usd = t.type === "buy" ? -(t.shares * t.price + t.fee) : (t.shares * t.price - t.fee);
    return { date: t.date, amount: inLocal ? usd * fx : usd };
  });
  if (val.valueUsd > 0) flows.push({ date: today, amount: inLocal ? val.valueLocal : val.valueUsd });
  return flows;
}

/**
 * Rentabilidad con buenas prácticas: TIR anual solo si hay al menos 1 año de historia;
 * antes de eso, rentabilidad acumulada (anualizar periodos cortos exagera los resultados).
 */
export function performance(flows, today) {
  if (!flows.length) return null;
  const first = flows.reduce((m, f) => (f.date < m ? f.date : m), flows[0].date);
  const span = daysBetween(first, today);
  const invested = -flows.filter(f => f.amount < 0).reduce((s, f) => s + f.amount, 0);
  const back = flows.filter(f => f.amount > 0).reduce((s, f) => s + f.amount, 0);
  const simple = invested > 0 ? back / invested - 1 : null;
  return { span, annualized: span >= 365, rate: span >= 365 ? xirr(flows) : simple, simple };
}

/** Precio de cierre de un mes en una serie [[AAAA-MM, ajustado, cierre], …]; usa el último disponible si el mes no está. */
export function closeAt(series, ym) {
  if (!series?.length) return null;
  let best = null;
  for (const p of series) { if (p[0] <= ym) best = p; else break; }
  const pt = best || series[0];
  return pt[2] ?? pt[1];
}

/**
 * "¿Le ganas al índice?": replica tus mismos flujos (compras y ventas en USD) en otro activo (p. ej. SPY).
 * Usa cierres mensuales: es una aproximación honesta, sin dividendos en ninguno de los dos lados.
 */
export function replicate(txs, series, lastPrice) {
  let units = 0;
  for (const t of txs.map(normalizeTx).sort((a, b) => a.date.localeCompare(b.date))) {
    const px = closeAt(series, t.date.slice(0, 7));
    if (!px) return null;
    const usd = t.shares * t.price + (t.type === "buy" ? t.fee : -t.fee);
    units += (t.type === "buy" ? 1 : -1) * usd / px;
  }
  return Math.max(0, units) * lastPrice;
}

/**
 * Historia mensual (USD): valor de tu portafolio, lo invertido neto y la réplica en el índice.
 * seriesOf(ticker) → serie mensual. Meses desde la primera transacción hasta el último dato.
 */
export function monthlyHistory(txs, seriesOf, benchSeries) {
  const ts = txs.map(normalizeTx).sort((a, b) => a.date.localeCompare(b.date));
  if (!ts.length || !benchSeries?.length) return [];
  const months = benchSeries.map(p => p[0]).filter(m => m >= ts[0].date.slice(0, 7));
  const out = [];
  const shares = new Map();
  let i = 0, invested = 0, benchUnits = 0;
  for (const m of months) {
    while (i < ts.length && ts[i].date.slice(0, 7) <= m) {
      const t = ts[i++], sign = t.type === "buy" ? 1 : -1;
      shares.set(t.ticker, (shares.get(t.ticker) || 0) + sign * t.shares);
      const usd = t.shares * t.price + (t.type === "buy" ? t.fee : -t.fee);
      invested += sign * usd;
      const bpx = closeAt(benchSeries, t.date.slice(0, 7));
      if (bpx) benchUnits += sign * usd / bpx;
    }
    let value = 0;
    for (const [tk, sh] of shares) { const px = closeAt(seriesOf(tk), m); if (px) value += sh * px; }
    out.push({ month: m, value, invested, bench: benchUnits * closeAt(benchSeries, m) });
  }
  return out;
}

/** Caída máxima desde un pico (en una lista de valores). */
export function maxDrawdown(values) {
  let peak = -Infinity, dd = 0;
  for (const v of values) { if (v > peak) peak = v; if (peak > 0) dd = Math.min(dd, v / peak - 1); }
  return dd;
}

// ---------------------------------------------------------------------------- tickets (lo que te cuesta cada operación)

/**
 * Desglose de una compra: de tus pesos a lo que queda invertido.
 * costs: {fxSpread, wireFee, depositPct, depositMin} (mismo formato que Sim.transferNet). orders: [{amountUsd, feeUsd}].
 */
export function purchaseBreakdown(amountLocal, fx, transfer, orders, exitSpread) {
  const grossUsd = amountLocal / fx;
  const fees = orders.reduce((s, o) => s + o.feeUsd, 0);
  const investedUsd = orders.reduce((s, o) => s + o.amountUsd - o.feeUsd, 0);
  const idle = Math.max(0, transfer.usd - orders.reduce((s, o) => s + o.amountUsd, 0));
  const costUsd = transfer.spread + transfer.wire + fees;
  return {
    grossUsd, spreadUsd: transfer.spread, depositUsd: transfer.wire, feesUsd: fees, idleUsd: idle, investedUsd, costUsd,
    costPct: grossUsd ? costUsd / grossUsd : 0,
    // cuánto tiene que subir lo invertido para recuperar lo que pagaste al entrar
    breakeven: investedUsd ? costUsd / investedUsd : 0,
    // costo de entrar y, algún día, salir (cambio de vuelta a pesos)
    roundTripPct: grossUsd ? (costUsd + investedUsd * (exitSpread || 0)) / grossUsd : 0,
  };
}

/**
 * Retiro desde tu portafolio real: vende la misma proporción de cada posición (mantiene tu mezcla),
 * consume lotes FIFO, separa la ganancia de más y de menos de 2 años y calcula lo que te llega limpio.
 * opts: {fxNow, fxSpread, withdrawFee (USD), cgt (ganancia ocasional), incomeRate (renta, para < 2 años), today}
 */
export function withdrawalTicket(val, netLocal, opts) {
  const { fxNow, fxSpread = 0, withdrawFee = 0, sellCommPct = 0, gmfPct = 0, cgt = 0.15, incomeRate = 0.19, today } = opts;
  const total = val.valueUsd;
  if (!(total > 0) || !(netLocal > 0)) return null;
  const evalAt = f => {
    const lines = [];
    let grossUsd = 0, gainLong = 0, gainShort = 0, costLocal = 0;
    for (const r of val.rows) {
      const sellShares = r.shares * f;
      if (sellShares <= 0) continue;
      let left = sellShares;
      const proceedsUsd = sellShares * r.price;
      grossUsd += proceedsUsd;
      for (const lot of r.lots) {
        if (left <= 1e-12) break;
        const take = Math.min(left, lot.shares), frac = take / lot.shares;
        const pLocal = take * r.price * fxNow, cLocal = lot.costLocal * frac;
        costLocal += cLocal;
        const g = pLocal - cLocal;
        if (daysBetween(lot.date, today) >= LONG_TERM_DAYS) gainLong += g; else gainShort += g;
        left -= take;
      }
      lines.push({ ticker: r.ticker, shares: sellShares, price: r.price, proceedsUsd });
    }
    const grossLocal = grossUsd * fxNow;
    const spreadLocal = grossLocal * fxSpread, feeLocal = withdrawFee * fxNow, sellFeeLocal = grossLocal * sellCommPct;
    const gmfLocal = Math.max(0, grossLocal - spreadLocal - sellFeeLocal - feeLocal) * gmfPct;
    // Las pérdidas no generan impuesto (simplificación prudente: no se compensan aquí).
    const taxLong = Math.max(0, gainLong) * cgt, taxShort = Math.max(0, gainShort) * incomeRate;
    const net = grossLocal - spreadLocal - sellFeeLocal - gmfLocal - feeLocal - taxLong - taxShort;
    return { f, lines, grossUsd, grossLocal, spreadLocal, sellFeeLocal, gmfLocal, feeLocal, gainLong, gainShort, taxLong, taxShort, costLocal, net };
  };
  const all = evalAt(1);
  if (all.net <= netLocal) return { ...all, short: all.net < netLocal - 1, remainingLocal: 0 };
  let lo = 0, hi = 1;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (evalAt(mid).net >= netLocal) hi = mid; else lo = mid; }
  const r = evalAt(hi);
  return { ...r, short: false, remainingLocal: (total - r.grossUsd) * fxNow };
}

// ---------------------------------------------------------------------------- plan de deudas

/** Tasa mensual equivalente a una tasa efectiva anual. */
export const monthlyRate = ea => Math.pow(1 + Math.max(0, ea), 1 / 12) - 1;
/**
 * Convierte la tasa como la muestra el banco a efectiva anual (E.A.).
 * unit: "ea" (efectiva anual), "mv" (mensual vencida, típica de tarjetas), "nam" (nominal anual mes vencido, "N.A.").
 */
export function toEA(rate, unit) {
  const r = Math.max(0, +rate || 0);
  if (unit === "mv") return Math.pow(1 + r, 12) - 1;
  if (unit === "nam") return Math.pow(1 + r / 12, 12) - 1;
  return r;
}

/**
 * Plan para salir de deudas y saber cuándo empezar a invertir, en 4 pasos (buena práctica de finanzas personales):
 *  1) fondo de emergencia inicial (1 mes de gastos), 2) pagar deudas caras (tasa ≥ umbral) con el método elegido,
 *  3) completar el fondo de emergencia, 4) invertir. Las deudas baratas (tasa < umbral) siguen con su cuota normal.
 * input: {debts:[{id,name,balance,rate,minPay}], budget (lo que puedes destinar al mes a deudas+ahorro),
 *         expenses (gastos fijos al mes), savings (ahorro actual), fundMonths, threshold, method: "avalanche"|"snowball",
 *         extras: [{m, amount}] ingresos extra (primas, bonos) en el mes m (1 = este mes)}
 */
export function debtPlan(input, maxMonths = 600) {
  const { budget = 0, expenses = 0, fundMonths = 3, threshold = 0.12, method = "avalanche" } = input;
  const debts = (input.debts || []).filter(d => d.balance > 0).map(d => ({ ...d, bal: +d.balance, r: monthlyRate(+d.rate || 0), min: Math.max(0, +d.minPay || 0), paidAt: null, interest: 0 }));
  let fund = Math.max(0, +input.savings || 0);
  const starter = expenses, target = expenses * fundMonths;
  const isHigh = d => (+d.rate || 0) >= threshold;
  const minTotal = debts.reduce((s, d) => s + d.min, 0);
  const steps = { starterAt: fund >= starter ? 0 : null, highPaidAt: debts.some(isHigh) ? null : 0, fundAt: null, investAt: null };
  const timeline = [];
  let interestTotal = 0, stuck = false;
  for (let m = 1; m <= maxMonths; m++) {
    // intereses del mes
    for (const d of debts) if (d.bal > 0) { const i = d.bal * d.r; d.bal += i; d.interest += i; interestTotal += i; }
    let cash = budget + (input.extras || []).filter(x => x.m === m).reduce((s, x) => s + Math.max(0, +x.amount || 0), 0);
    // cuotas mínimas
    for (const d of debts) if (d.bal > 0) { const pay = Math.min(d.min, d.bal, cash); d.bal -= pay; cash -= pay; }
    // paso 1: fondo inicial
    if (steps.starterAt == null) { const add = Math.min(cash, starter - fund); fund += add; cash -= add; if (fund >= starter - 1e-6) steps.starterAt = m; }
    // paso 2: deudas caras
    if (steps.starterAt != null && steps.highPaidAt == null) {
      const queue = debts.filter(d => d.bal > 0.5 && isHigh(d)).sort(method === "snowball" ? (a, b) => a.bal - b.bal : (a, b) => (+b.rate) - (+a.rate) || a.bal - b.bal);
      for (const d of queue) { if (cash <= 0) break; const pay = Math.min(cash, d.bal); d.bal -= pay; cash -= pay; }
    }
    for (const d of debts) if (d.bal <= 0.5 && d.paidAt == null) { d.bal = 0; d.paidAt = m; }
    if (steps.highPaidAt == null && steps.starterAt != null && !debts.some(d => d.bal > 0 && isHigh(d))) steps.highPaidAt = m;
    // paso 3: fondo completo
    if (steps.highPaidAt != null && steps.fundAt == null) { const add = Math.min(cash, target - fund); fund += add; cash -= add; if (fund >= target - 1e-6) steps.fundAt = m; }
    const debtLeft = debts.reduce((s, d) => s + d.bal, 0);
    timeline.push({ m, debt: debtLeft, fund });
    if (steps.fundAt != null && steps.investAt == null) { steps.investAt = cash > 0 ? m : m + 1; }
    if (steps.investAt != null && debts.every(d => d.bal <= 0 || !isHigh(d))) break;
    if (m === maxMonths) stuck = true;
  }
  const lowMins = debts.filter(d => d.bal > 0 && !isHigh(d)).reduce((s, d) => s + d.min, 0);
  return {
    ok: budget >= minTotal && !stuck,
    budgetShort: Math.max(0, minTotal - budget),
    steps, timeline, interestTotal, fundTarget: target, starter,
    investable: Math.max(0, budget - lowMins),
    debts: debts.map(d => ({ id: d.id, name: d.name, rate: +d.rate, high: isHigh(d), paidAt: d.paidAt, interest: d.interest })),
  };
}
