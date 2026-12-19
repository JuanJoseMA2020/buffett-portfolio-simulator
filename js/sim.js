// Motor de simulación: funciones puras, sin DOM. Se exporta a window.Sim y a module.exports (tests en Node).
(function (root) {
  "use strict";

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  // ------------------------------------------------------------------ RNG reproducible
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

  // ------------------------------------------------------------------ retornos esperados
  // hist: CAGR histórico (retorno total, incluye dividendos). alpha: peso del histórico. anchor: retorno ancla.
  function expectedReturn(market, p) {
    if (p.returnSource === "custom") return p.customReturn;
    const order = { "10y": ["cagr_10y", "cagr_5y", "cagr_3y"], "5y": ["cagr_5y", "cagr_10y", "cagr_3y"], "3y": ["cagr_3y", "cagr_5y", "cagr_10y"] }[p.returnSource] || ["cagr_10y", "cagr_5y", "cagr_3y"];
    let hist = null;
    for (const k of order) if (market && market[k] != null && isFinite(market[k])) { hist = market[k]; break; }
    if (hist == null) hist = p.anchor;
    hist = clamp(hist, -0.3, 0.45);
    return p.alpha * hist + (1 - p.alpha) * p.anchor;
  }

  // ------------------------------------------------------------------ covarianza mensual (log-retornos)
  function logReturns(series) {
    const out = new Map();
    for (let i = 1; i < series.length; i++) {
      const a = series[i - 1][1], b = series[i][1];
      if (a > 0 && b > 0) out.set(series[i][0], Math.log(b / a));
    }
    return out;
  }
  function portfolioSigmaMonthly(assets, seriesByTicker) {
    const rets = assets.map(a => logReturns(seriesByTicker[a.ticker] || []));
    const n = assets.length;
    let variance = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i; j < n; j++) {
        const ri = rets[i], rj = rets[j];
        const xs = [], ys = [];
        for (const [k, v] of ri) if (rj.has(k)) { xs.push(v); ys.push(rj.get(k)); }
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

  // ------------------------------------------------------------------ TIR (money-weighted), flujos mensuales
  function irrMonthly(flows) {
    const npv = r => flows.reduce((s, f, t) => s + f / Math.pow(1 + r, t), 0);
    let lo = -0.99, hi = 1;
    if (npv(lo) * npv(hi) > 0) return null;
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2;
      if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid;
    }
    return Math.pow(1 + (lo + hi) / 2, 12) - 1;
  }

  // ------------------------------------------------------------------ calendario de aportes (común a todo)
  function schedule(p) {
    const months = Math.round(p.years * 12);
    const rows = [];
    for (let t = 1; t <= months; t++) {
      const yearIdx = Math.floor((t - 1) / 12);
      const income = p.income * Math.pow(1 + p.incomeGrowth, yearIdx);
      const contribLocal = income * p.savingsRate;
      const fx = p.fx0 * Math.pow(1 + p.devaluation, t / 12);
      rows.push({ t, income, contribLocal, fx, contribUsd: contribLocal / fx });
    }
    return rows;
  }

  // ------------------------------------------------------------------ simulación determinista por activo
  function simulate(assets, p) {
    const months = Math.round(p.years * 12);
    const sched = schedule(p);
    const wh = p.withholding, fee = p.buyFee;
    const costM = Math.pow(1 - p.annualCost, 1 / 12);
    const st = assets.map(a => {
      const priceGrowth = a.mu - a.y; // retorno de precio = total - dividendo
      const pgM = Math.pow(1 + priceGrowth, 1 / 12) - 1;
      // tasa mensual de dividendo tal que precio + dividendo reinvertido compongan exactamente a.mu
      const divM = Math.pow(1 + a.mu, 1 / 12) / (1 + pgM) - 1;
      return { ...a, shares: 0, price: a.price || 1, pgM, divM };
    });
    let cash = 0, dividendsCum = 0;
    const initialUsd = p.initial / p.fx0;
    st.forEach(a => { a.shares += (initialUsd * a.w * (1 - fee)) / a.price; });

    const yearly = [];
    let contribLocalCum = p.initial, contribUsdCum = initialUsd;
    const flows = [-p.initial];
    const value = () => st.reduce((s, a) => s + a.shares * a.price, 0);
    yearly.push({ year: 0, contribLocal: contribLocalCum, valueUsd: value(), valueLocal: value() * p.fx0, realLocal: value() * p.fx0, cashLocal: 0, fx: p.fx0, dividendsYearUsd: 0 });
    let divYear = 0;

    for (let t = 1; t <= months; t++) {
      const s = sched[t - 1];
      for (const a of st) {
        a.price *= 1 + a.pgM;
        const div = a.shares * a.price * a.divM * (1 - wh);
        divYear += div;
        dividendsCum += div;
        if (p.reinvest) a.shares += div / a.price; else cash += div;
        a.shares *= costM;
        a.shares += (s.contribUsd * a.w * (1 - fee)) / a.price;
      }
      contribLocalCum += s.contribLocal;
      contribUsdCum += s.contribUsd;
      flows.push(-s.contribLocal);
      if (p.rebalance && t % 12 === 0) {
        const total = value();
        st.forEach(a => { a.shares = (total * a.w) / a.price; });
      }
      if (t % 12 === 0 || t === months) {
        const v = value();
        yearly.push({
          year: t / 12, contribLocal: contribLocalCum, contribUsd: contribUsdCum, valueUsd: v + cash,
          valueLocal: (v + cash) * s.fx, realLocal: (v + cash) * s.fx / Math.pow(1 + p.inflation, t / 12),
          cashLocal: cash * s.fx, fx: s.fx, dividendsYearUsd: divYear, income: s.income, contribMonthLocal: s.contribLocal,
        });
        divYear = 0;
      }
    }
    const last = yearly[yearly.length - 1];
    flows[flows.length - 1] += last.valueLocal;
    const holdings = st.map(a => ({
      ticker: a.ticker, name: a.name, w: a.w, mu: a.mu, y: a.y, shares: a.shares, priceEnd: a.price,
      valueUsd: a.shares * a.price, divYearUsd: a.shares * a.price * a.y * (1 - wh),
      monthlyContribUsd0: (sched[0] ? sched[0].contribUsd : 0) * a.w,
    }));
    return { yearly, holdings, irr: irrMonthly(flows), dividendsCumUsd: dividendsCum, cashUsd: cash, months };
  }

  // ------------------------------------------------------------------ Monte Carlo a nivel portafolio
  function monteCarlo(assets, p, sigmaM, nSims, seed) {
    const months = Math.round(p.years * 12);
    const sched = schedule(p);
    const rng = mulberry32(seed || 42);
    const wh = p.withholding, fee = p.buyFee;
    const yP = assets.reduce((s, a) => s + a.w * a.y, 0);
    const muP = assets.reduce((s, a) => s + a.w * a.mu, 0);
    const netTotal = (1 + muP - yP * wh) * (1 - p.annualCost) - 1;
    const netPrice = (1 + muP - yP) * (1 - p.annualCost) - 1;
    const growth = p.reinvest ? netTotal : netPrice;
    // la mediana del valor crece a "growth": log-retorno mensual ~ N(ln(1+g)/12, sigma)
    const m = Math.log(1 + growth) / 12;
    const years = Math.ceil(months / 12);
    const byYear = Array.from({ length: years + 1 }, () => new Float64Array(nSims));
    const finals = new Float64Array(nSims);
    const initialUsd = p.initial / p.fx0 * (1 - fee);
    for (let k = 0; k < nSims; k++) {
      let v = initialUsd, cash = 0;
      byYear[0][k] = (v) * p.fx0;
      for (let t = 1; t <= months; t++) {
        const r = Math.exp(m + sigmaM * gaussian(rng));
        v *= r;
        if (!p.reinvest) cash += v * yP / 12 * (1 - wh);
        v += sched[t - 1].contribUsd * (1 - fee);
        if (t % 12 === 0 || t === months) byYear[Math.ceil(t / 12)][k] = (v + cash) * sched[t - 1].fx;
      }
      finals[k] = byYear[years][k];
    }
    const pct = (arr, q) => { const s = Array.from(arr).sort((a, b) => a - b); return s[clamp(Math.floor(q * (s.length - 1)), 0, s.length - 1)]; };
    const bands = byYear.map((arr, i) => ({ year: i, p10: pct(arr, 0.1), p25: pct(arr, 0.25), p50: pct(arr, 0.5), p75: pct(arr, 0.75), p90: pct(arr, 0.9) }));
    const probGoal = p.goal > 0 ? Array.from(finals).filter(x => x >= p.goal).length / nSims : null;
    const probLoss = (() => {
      const contrib = p.initial + sched.reduce((s, r) => s + r.contribLocal, 0);
      return Array.from(finals).filter(x => x < contrib).length / nSims;
    })();
    return { bands, probGoal, probLoss, growth, sigmaAnnual: sigmaM * Math.sqrt(12) };
  }

  // ------------------------------------------------------------------ backtest histórico
  // Aporta cada mes (USD constantes al tipo de cambio inicial) con los pesos actuales. Usa precios ajustados (dividendos brutos reinvertidos).
  function backtest(weights, seriesByTicker, p, months) {
    const usable = weights.filter(a => (seriesByTicker[a.ticker] || []).length > months);
    const wsum = usable.reduce((s, a) => s + a.w, 0);
    if (!usable.length || wsum <= 0) return null;
    const ws = usable.map(a => ({ ...a, w: a.w / wsum, s: seriesByTicker[a.ticker].slice(-months - 1) }));
    const dates = ws[0].s.map(x => x[0]);
    const sched = schedule({ ...p, devaluation: 0 });
    const shares = ws.map(() => 0);
    const initialUsd = p.initial / p.fx0;
    ws.forEach((a, i) => { shares[i] += initialUsd * a.w * (1 - p.buyFee) / a.s[0][1]; });
    const out = [];
    let contrib = initialUsd;
    for (let t = 0; t <= months; t++) {
      if (t > 0) {
        const c = (sched[Math.min(t - 1, sched.length - 1)] || { contribUsd: 0 }).contribUsd;
        contrib += c;
        ws.forEach((a, i) => { shares[i] += c * a.w * (1 - p.buyFee) / a.s[t][1]; });
      }
      out.push({ date: dates[t], value: ws.reduce((s, a, i) => s + shares[i] * a.s[t][1], 0), contrib });
    }
    return { points: out, used: ws.map(a => a.ticker), excluded: weights.filter(a => !usable.includes(a)).map(a => a.ticker) };
  }

  const Sim = { mulberry32, gaussian, expectedReturn, portfolioSigmaMonthly, irrMonthly, schedule, simulate, monteCarlo, backtest };
  if (typeof module !== "undefined" && module.exports) module.exports = Sim;
  root.Sim = Sim;
})(typeof window !== "undefined" ? window : globalThis);
