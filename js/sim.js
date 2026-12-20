// Motor de cálculo (sin DOM). Expuesto como window.Sim y module.exports para pruebas en Node.
(function (root) {
  "use strict";
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gaussian(rng) {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  // Crecimiento esperado por año (incluye dividendos). Mezcla el histórico con un valor prudente de largo plazo.
  function expectedReturn(market, p) {
    let hist = null;
    for (const k of ["cagr_10y", "cagr_5y", "cagr_3y"]) if (market && market[k] != null && isFinite(market[k])) { hist = market[k]; break; }
    if (hist == null) hist = p.anchor;
    hist = clamp(hist, -0.3, 0.45);
    return p.alpha * hist + (1 - p.alpha) * p.anchor;
  }

  function logReturns(series) {
    const out = new Map();
    for (let i = 1; i < series.length; i++) {
      const a = series[i - 1][1], b = series[i][1];
      if (a > 0 && b > 0) out.set(series[i][0], Math.log(b / a));
    }
    return out;
  }
  // Volatilidad mensual del portafolio a partir de la covarianza histórica de los activos.
  function portfolioSigmaMonthly(assets, seriesByTicker) {
    const rets = assets.map(a => logReturns(seriesByTicker[a.ticker] || []));
    let variance = 0;
    for (let i = 0; i < assets.length; i++) {
      for (let j = i; j < assets.length; j++) {
        const xs = [], ys = [];
        for (const [k, v] of rets[i]) if (rets[j].has(k)) { xs.push(v); ys.push(rets[j].get(k)); }
        if (xs.length < 12) continue;
        const mx = xs.reduce((s, x) => s + x, 0) / xs.length, my = ys.reduce((s, y) => s + y, 0) / ys.length;
        let c = 0;
        for (let k = 0; k < xs.length; k++) c += (xs[k] - mx) * (ys[k] - my);
        c /= xs.length - 1;
        variance += (i === j ? 1 : 2) * assets[i].w * assets[j].w * c;
      }
    }
    return Math.sqrt(Math.max(variance, 0));
  }

  // Comisión del bróker por orden. Soporta los esquemas de las apps comunes:
  //  · % del monto (Trii), · tarifa por acción con mínimo y tope (IBKR), · cargo fijo por orden (Hapi).
  function orderFee(amountUsd, price, p) {
    if (amountUsd <= 0) return 0;
    const byShare = (p.perShare || 0) * (amountUsd / (price || 1));
    let fee = Math.max(p.minFee || 0, byShare, (p.commPct || 0) * amountUsd);
    if (p.maxFeePct > 0) fee = Math.min(fee, p.maxFeePct * amountUsd);
    return Math.min(amountUsd, fee + (p.perOrder || 0));
  }
  // Dinero que llega al bróker: descuenta la diferencia en el cambio, el giro fijo y el cobro por depósito (% con mínimo).
  function transferNet(amountLocal, fx, p) {
    const usd = amountLocal / fx;
    if (!(usd > 0)) return { usd: 0, spread: 0, wire: 0 };
    const spread = usd * (p.fxSpread || 0);
    const dep = (p.depositPct || p.depositMin) ? Math.max(p.depositMin || 0, usd * (p.depositPct || 0)) : 0;
    const wire = Math.min((p.wireFee || 0) + dep, Math.max(0, usd - spread));
    return { usd: Math.max(0, usd - spread - wire), spread, wire };
  }

  // ---------------------------------------------------------------- apps (brókers)
  // Tarifas públicas revisadas en dic-2026 (fuentes en la Guía). Las marcadas "est." son estimaciones:
  // la app no publica ese dato y hay que verificarlo dentro de ella antes de depositar.
  const BROKERS = {
    trii: { name: "Trii", wireFee: 0, fxSpread: 0.01, depositPct: 0, depositMin: 0, commPct: 0.002, sellCommPct: 0.002, gmfPct: 0.004, divFeePct: 0.01, minFee: 0, perShare: 0, maxFeePct: 0, perOrder: 0, safety: 90, ease: 95, est: ["fxSpread", "gmfPct"] },
    xtb:  { name: "XTB", wireFee: 0, fxSpread: 0.005, depositPct: 0, depositMin: 0, commPct: 0, minFee: 0, perShare: 0, maxFeePct: 0, perOrder: 0, safety: 60, ease: 75, est: [] },
    hapi: { name: "Hapi", wireFee: 0, fxSpread: 0.005, depositPct: 0.0045, depositMin: 1.99, commPct: 0, minFee: 0, perShare: 0, maxFeePct: 0, perOrder: 0.15, withdrawFee: 4.99, safety: 85, ease: 85, est: ["fxSpread"] },
    ibkr: { name: "Interactive Brokers", wireFee: 25, fxSpread: 0.015, depositPct: 0, depositMin: 0, commPct: 0, minFee: 0.35, perShare: 0.0035, maxFeePct: 0.01, perOrder: 0, safety: 95, ease: 50, est: [] },
  };
  const COST_KEYS = ["wireFee", "fxSpread", "depositPct", "depositMin", "commPct", "minFee", "perShare", "maxFeePct", "perOrder", "withdrawFee", "sellCommPct", "gmfPct", "divFeePct"];

  // Costo de un año con una app: aporte mensual en US$, cada cuántos meses compras y qué compras (pesos + precios).
  function yearCost(b, monthlyUsd, everyMonths, assets) {
    const n = 12 / everyMonths, chunk = monthlyUsd * everyMonths;
    const tr = transferNet(chunk, 1, b);
    const fees = assets.reduce((s, a) => s + orderFee(tr.usd * a.w, a.price, b), 0);
    const cost = n * (tr.spread + tr.wire + fees);
    return { cost, pct: cost / (monthlyUsd * 12 || 1), perBuy: tr.spread + tr.wire + fees };
  }
  // Puntaje de afinidad (0–100): costo para TU monto, solidez/regulación y facilidad desde Colombia.
  // Entre más plata metes al año, más pesa la solidez frente al costo.
  function affinity(monthlyUsd, everyMonths, assets, brokers = BROKERS) {
    const annual = monthlyUsd * 12;
    const ws = 0.30 + 0.15 * Math.min(1, annual / 30000), we = 0.15, wc = 1 - ws - we;
    return Object.entries(brokers).map(([key, b]) => {
      const y = yearCost(b, monthlyUsd, everyMonths, assets);
      const costScore = 100 * Math.exp(-y.pct / 0.03);
      let best = null;
      for (const k of [1, 3, 6]) { const c = yearCost(b, monthlyUsd, k, assets); if (!best || c.pct < best.pct - 0.002) best = { every: k, ...c }; }
      return { key, name: b.name, score: Math.round(wc * costScore + ws * b.safety + we * b.ease), costScore: Math.round(costScore), ...y, best, weights: { wc, ws, we } };
    }).sort((a, b) => b.score - a.score);
  }

  // Calendario: ahorro mensual que se acumula y se transfiere/invierte cada `everyMonths` meses.
  function schedule(p) {
    const months = Math.round(p.years * 12), k = Math.max(1, Math.round(p.everyMonths || 1));
    const rows = [];
    let pocket = 0;
    for (let t = 1; t <= months; t++) {
      const income = p.income * Math.pow(1 + p.incomeGrowth, Math.floor((t - 1) / 12));
      const paused = p.pauseFrom != null && t >= p.pauseFrom && t < p.pauseFrom + (p.pauseMonths || 0);
      // Con `contribs` (aportes mes a mes del plan), savingsRate actúa como multiplicador (1 = tal cual).
      const base = Array.isArray(p.contribs) && p.contribs.length ? (p.contribs[t - 1] ?? p.contribs[p.contribs.length - 1]) : income;
      const save = paused ? 0 : base * p.savingsRate;
      pocket += save;
      const fx = p.fx0 * Math.pow(1 + p.devaluation, t / 12);
      const invest = t % k === 0 || t === months;
      rows.push({ t, income, save, fx, investLocal: invest ? pocket : 0 });
      if (invest) pocket = 0;
    }
    return rows;
  }

  // Retiro parcial: cuánto hay que vender (bruto, en moneda local) para recibir `net` limpio, apartando
  // el impuesto sobre la parte que es ganancia (costo promedio) y pagando el cambio a pesos y el cobro de la app.
  function withdrawCalc(valueLocal, basisLocal, net, fx, p) {
    if (!(net > 0) || !(valueLocal > 0)) return { gross: 0, net: 0, tax: 0, cost: 0, frac: 0, short: net > 0 };
    const g = Math.max(0, 1 - basisLocal / valueLocal);
    // Costos de salida proporcionales: cambio a pesos + comisión de venta + 4x1000 (si aplica).
    const fee = (p.withdrawFee || 0) * fx, sp = (p.fxSpread || 0) + (p.sellCommPct || 0) + (p.gmfPct || 0);
    let gross = (net + fee) / Math.max(0.05, 1 - g * p.cgt - sp), short = false;
    if (gross > valueLocal) { gross = valueLocal; short = true; }
    const tax = gross * g * p.cgt, cost = gross * sp + Math.min(fee, gross);
    return { gross, net: Math.max(0, gross - tax - cost), tax, cost, frac: gross / valueLocal, short };
  }
  // Retiros planeados indexados por mes del plan: [{t, net, id}]
  const wdByMonth = p => { const m = new Map(); for (const w of p.withdrawals || []) if (w.t >= 1 && w.net > 0) m.set(w.t, [...(m.get(w.t) || []), w]); return m; };

  function simulate(assets, p) {
    const months = Math.round(p.years * 12), sched = schedule(p);
    const st = assets.map(a => {
      const pgM = Math.pow(1 + (a.mu - a.y), 1 / 12) - 1;
      return { ...a, shares: 0, price: a.price || 1, pgM, divM: Math.pow(1 + a.mu, 1 / 12) / (1 + pgM) - 1 };
    });
    const costs = { commissions: 0, wire: 0, spread: 0, dividendTax: 0, withdraw: 0 };
    const wds = wdByMonth(p), wdEvents = [];
    let basis = p.initial, withdrawn = 0, withdrawnGross = 0, withdrawTax = 0;
    const buy = (usd) => {
      for (const a of st) {
        const amt = usd * a.w;
        const fee = orderFee(amt, a.price, p);
        costs.commissions += fee;
        a.shares += Math.max(0, amt - fee) / a.price;
      }
    };
    if (p.initial > 0) {
      const tr = transferNet(p.initial, p.fx0, p);
      costs.wire += tr.wire; costs.spread += tr.spread; buy(tr.usd);
    }
    const value = () => st.reduce((s, a) => s + a.shares * a.price, 0);
    let contributed = p.initial;
    const yearly = [{ year: 0, contribLocal: contributed, valueLocal: value() * p.fx0, fx: p.fx0, basisLocal: basis, withdrawnLocal: 0 }];
    let divYear = 0;
    for (let t = 1; t <= months; t++) {
      const s = sched[t - 1];
      const shock = p.shock && p.shock.month === t ? 1 - p.shock.drop : 1;
      for (const a of st) {
        a.price *= (1 + a.pgM) * shock;
        const gross = a.shares * a.price * a.divM;
        const divFee = gross * (1 - p.withholding) * (p.divFeePct || 0);
        costs.dividendTax += gross * p.withholding;
        costs.commissions += divFee;
        divYear += gross * (1 - p.withholding) - divFee;
        a.shares += (gross * (1 - p.withholding) - divFee) / a.price;
      }
      contributed += s.save; basis += s.save;
      if (s.investLocal > 0) {
        const tr = transferNet(s.investLocal, s.fx, p);
        costs.wire += tr.wire; costs.spread += tr.spread; buy(tr.usd);
      }
      for (const w of wds.get(t) || []) {
        const vL = value() * s.fx, r = withdrawCalc(vL, basis, w.net, s.fx, p);
        st.forEach(a => { a.shares *= 1 - r.frac; });
        basis *= 1 - r.frac;
        withdrawn += r.net; withdrawnGross += r.gross; withdrawTax += r.tax; costs.withdraw += r.cost / s.fx;
        wdEvents.push({ id: w.id, t, requested: w.net, ...r, valueBefore: vL, valueAfter: value() * s.fx });
      }
      if (p.rebalance && t % 12 === 0) { const v = value(); st.forEach(a => { a.shares = v * a.w / a.price; }); }
      if (t % 12 === 0 || t === months) {
        yearly.push({ year: t / 12, contribLocal: contributed, valueLocal: value() * s.fx, fx: s.fx, income: s.income, saveMonth: s.save, dividendsLocal: divYear * s.fx, basisLocal: basis, withdrawnLocal: withdrawn });
        divYear = 0;
      }
    }
    const last = yearly[yearly.length - 1];
    const gain = Math.max(0, last.valueLocal - last.basisLocal);
    const saleTax = gain * p.cgt;
    const afterTax = last.valueLocal - saleTax;
    const defl = Math.pow(1 + p.inflation, p.years);
    yearly.forEach(r => {
      const g = Math.max(0, r.valueLocal - r.basisLocal);
      r.afterTaxLocal = r.valueLocal - g * p.cgt;
      r.realLocal = r.afterTaxLocal / Math.pow(1 + p.inflation, r.year);
    });
    return {
      yearly, months, costs, saleTax, afterTax, withdrawn, withdrawnGross, withdrawTax, wdEvents, afterTaxReal: afterTax / defl, contributed: last.contribLocal, fxEnd: last.fx,
      holdings: st.map(a => ({ ticker: a.ticker, name: a.name, w: a.w, shares: a.shares, valueUsd: a.shares * a.price })),
      dividendsYearEndLocal: st.reduce((s, a) => s + a.shares * a.price * a.y, 0) * (1 - p.withholding) * last.fx,
    };
  }

  // Escenarios aleatorios (miles de futuros posibles) a nivel portafolio, con los mismos costos.
  function monteCarlo(assets, p, sigmaM, nSims, seed) {
    const months = Math.round(p.years * 12), sched = schedule(p), rng = mulberry32(seed || 42);
    const yP = assets.reduce((s, a) => s + a.w * a.y, 0), muP = assets.reduce((s, a) => s + a.w * a.mu, 0);
    const growth = muP - yP * p.withholding;
    const m = Math.log(1 + growth) / 12;
    const feeOn = usd => assets.reduce((s, a) => s + orderFee(usd * a.w, a.price, p), 0);
    const years = Math.ceil(months / 12);
    const byYear = Array.from({ length: years + 1 }, () => new Float64Array(nSims));
    const contribAt = [p.initial];
    { let c = p.initial; sched.forEach(r => { c += r.save; if (r.t % 12 === 0 || r.t === months) contribAt.push(c); }); }
    const wds = wdByMonth(p), wdTot = new Float64Array(nSims);
    for (let k = 0; k < nSims; k++) {
      let v = 0, basis = p.initial;
      if (p.initial > 0) { const u = transferNet(p.initial, p.fx0, p).usd; v = u - feeOn(u); }
      byYear[0][k] = v * p.fx0;
      for (let t = 1; t <= months; t++) {
        v *= Math.exp(m + sigmaM * gaussian(rng)) * (p.shock && p.shock.month === t ? 1 - p.shock.drop : 1);
        const s = sched[t - 1];
        basis += s.save;
        if (s.investLocal > 0) { const u = transferNet(s.investLocal, s.fx, p).usd; v += Math.max(0, u - feeOn(u)); }
        for (const w of wds.get(t) || []) { const r = withdrawCalc(v * s.fx, basis, w.net, s.fx, p); v *= 1 - r.frac; basis *= 1 - r.frac; wdTot[k] += r.net; }
        if (t % 12 === 0 || t === months) {
          const yi = Math.ceil(t / 12), val = v * s.fx;
          byYear[yi][k] = val - Math.max(0, val - basis) * p.cgt;
        }
      }
    }
    const pct = (arr, q) => { const s = Array.from(arr).sort((a, b) => a - b); return s[clamp(Math.floor(q * (s.length - 1)), 0, s.length - 1)]; };
    const bands = byYear.map((arr, i) => ({ year: i, p10: pct(arr, 0.1), p50: pct(arr, 0.5), p90: pct(arr, 0.9) }));
    const fin = byYear[years];
    return {
      bands,
      probGoal: p.goal > 0 ? Array.from(fin).filter(x => x >= p.goal).length / nSims : null,
      probLoss: Array.from(fin).filter((x, k) => x + wdTot[k] < contribAt[years]).length / nSims,
      sigmaAnnual: sigmaM * Math.sqrt(12),
    };
  }

  // Qué comprar ahora: reparte el presupuesto para acercar la cartera actual a los pesos objetivo.
  // targets: [{ticker, w, price}], current: {ticker: valorUSD}, budgetUsd: dinero disponible en el bróker.
  function buyPlan(targets, current, budgetUsd, p, minOrder) {
    minOrder = minOrder ?? 5;
    let active = targets.filter(a => a.w > 0 && a.price > 0);
    for (let iter = 0; iter < 50; iter++) {
      const curTotal = active.reduce((s, a) => s + (current[a.ticker] || 0), 0);
      const wsum = active.reduce((s, a) => s + a.w, 0);
      const total = curTotal + budgetUsd;
      const needs = active.map(a => Math.max(0, (a.w / wsum) * total - (current[a.ticker] || 0)));
      const needSum = needs.reduce((s, x) => s + x, 0) || 1;
      const alloc = needs.map(n => budgetUsd * n / needSum);
      const tooSmall = active.map((a, i) => alloc[i] > 0 && alloc[i] < minOrder);
      if (tooSmall.some(Boolean) && active.length > 1) {
        // descarta la orden más pequeña y vuelve a repartir
        let idx = -1, min = Infinity;
        alloc.forEach((x, i) => { if (tooSmall[i] && x < min) { min = x; idx = i; } });
        active = active.filter((_, i) => i !== idx);
        continue;
      }
      return active.map((a, i) => {
        const amt = alloc[i];
        const fee = orderFee(amt, a.price, p);
        return { ticker: a.ticker, name: a.name, amountUsd: amt, feeUsd: fee, shares: Math.max(0, amt - fee) / a.price, price: a.price, targetW: a.w / wsum };
      }).filter(o => o.amountUsd > 0.009).sort((x, y) => y.amountUsd - x.amountUsd);
    }
    return [];
  }

  // Prueba histórica: mismo plan aplicado a precios reales de los últimos `months` meses (antes de costos).
  function backtest(weights, seriesByTicker, p, months) {
    const usable = weights.filter(a => (seriesByTicker[a.ticker] || []).length > months);
    const wsum = usable.reduce((s, a) => s + a.w, 0);
    if (!usable.length || wsum <= 0) return null;
    const ws = usable.map(a => ({ w: a.w / wsum, s: seriesByTicker[a.ticker].slice(-months - 1) }));
    const sh = ws.map(() => 0);
    let contrib = 0;
    const pts = [];
    for (let t = 0; t <= months; t++) {
      if (t > 0) {
        const c = p.income * p.savingsRate / p.fx0;
        contrib += c;
        ws.forEach((a, i) => { sh[i] += c * a.w / a.s[t][1]; });
      }
      pts.push({ date: ws[0].s[t][0], value: ws.reduce((s, a, i) => s + sh[i] * a.s[t][1], 0), contrib });
    }
    return { points: pts, excluded: weights.filter(a => !usable.includes(a)).map(a => a.ticker) };
  }

  // ¿Qué % de ahorro hace falta para llegar a la meta (después de costos e impuestos)? null si no alcanza ni con 100 %.
  function solveSavings(assets, p, goal, maxRate = 1) {
    if (!(goal > 0)) return null;
    const f = r => simulate(assets, { ...p, savingsRate: r }).afterTax;
    if (f(maxRate) < goal) return null;
    let lo = 0, hi = maxRate;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (f(mid) >= goal) hi = mid; else lo = mid; }
    return hi;
  }
  // ¿En cuántos meses llegas a la meta con el plan actual? (máx. 50 años)
  function solveMonths(assets, p, goal) {
    if (!(goal > 0)) return null;
    for (let y = 1; y <= 50; y++) {
      const r = simulate(assets, { ...p, years: y });
      if (r.afterTax >= goal) {
        for (let m = (y - 1) * 12 + 1; m <= y * 12; m++) if (simulate(assets, { ...p, years: m / 12 }).afterTax >= goal) return m;
        return y * 12;
      }
    }
    return null;
  }

  const Sim = { withdrawCalc, BROKERS, COST_KEYS, yearCost, affinity, solveSavings, solveMonths, mulberry32, expectedReturn, portfolioSigmaMonthly, orderFee, transferNet, schedule, simulate, monteCarlo, buyPlan, backtest };
  if (typeof module !== "undefined" && module.exports) module.exports = Sim;
  root.Sim = Sim;
})(typeof window !== "undefined" ? window : globalThis);
