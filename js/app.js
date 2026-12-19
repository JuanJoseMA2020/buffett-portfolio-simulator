(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const LS_PLAN = "fb.plan.v3", LS_TX = "fb.tx.v1", LS_LOG = "fb.log.v1", LS_SEEN = "fb.seen.v1", LS_DISMISS = "fb.dismiss.v1";
  const nextMonth = () => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d.toISOString().slice(0, 7); };
  const DEFAULT_PLAN = {
    currency: "COP", contribMode: "fixed", monthly: 120000, income: 0, savingsPct: 10, years: 8, initial: 0, goal: 0, goalName: "",
    strategy: "brk", everyMonths: 1, payday: 30, startMonth: nextMonth(), broker: "auto",
    incomeGrowth: 5, inflation: 5, devaluation: 3, fx0: null, alpha: 50, anchor: 8,
    // costos de la opción "Personalizada" (en Mi plan → Ajustes avanzados)
    wireFee: 0, fxSpread: 1, depositPct: 0, depositMin: 0, commPct: 0.2, minFee: 0, perOrder: 0, withdrawFee: 0,
    withdrawals: [], // [{id, d: "AAAA-MM", a: monto limpio en moneda local, n: "para qué"}]
    withholding: 30, cgt: 15, rebalance: false,
  };
  const NUMERIC = ["monthly", "income", "savingsPct", "years", "initial", "goal", "everyMonths", "payday", "incomeGrowth", "inflation", "devaluation", "fx0", "alpha", "anchor", "wireFee", "fxSpread", "depositPct", "depositMin", "commPct", "minFee", "perOrder", "withdrawFee", "withholding", "cgt"];
  const BROKER_KEYS = ["auto", "trii", "xtb", "hapi", "ibkr", "custom"];

  let DATA = null, plan = null, units = "nominal", charts = {};

  // ---------------------------------------------------------------- utilidades
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* modo privado */ } };
  const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function money(v, cur, digits) {
    if (v == null || !isFinite(v)) return "—";
    const d = digits ?? ((cur === "COP" || cur === "CLP" || cur === "ARS" || Math.abs(v) >= 1000) ? 0 : 2);
    try { return new Intl.NumberFormat("es-CO", { style: "currency", currency: cur, maximumFractionDigits: d, minimumFractionDigits: d }).format(v); }
    catch { return v.toFixed(d) + " " + cur; }
  }
  const usd = (v, d) => money(v, "USD", d);
  const pct = (v, d = 0) => (v == null || !isFinite(v)) ? "—" : (v * 100).toLocaleString("es-CO", { maximumFractionDigits: d, minimumFractionDigits: d }) + " %";
  const num = (v, d = 2) => (v == null || !isFinite(v)) ? "—" : v.toLocaleString("es-CO", { maximumFractionDigits: d });
  const title = s => String(s || "").toLowerCase().replace(/\b([a-záéíóúñ])/g, m => m.toUpperCase())
    .replace(/\b(Inc|Corp|Co|Ltd|Plc|Spa|Mtn Be|Cl [abc]|Com|New|Del)\b\.?/gi, "").replace(/\s+/g, " ").trim();
  const NAMES = { AAPL: "Apple", AXP: "American Express", KO: "Coca-Cola", GOOGL: "Alphabet (Google)", GOOG: "Alphabet (Google)", BAC: "Bank of America", CVX: "Chevron", OXY: "Occidental Petroleum", MCO: "Moody's", CB: "Chubb", KHC: "Kraft Heinz", DAL: "Delta Air Lines", DVA: "DaVita", SIRI: "SiriusXM", LEN: "Lennar", "LEN-B": "Lennar", KR: "Kroger", VRSN: "VeriSign", NYT: "The New York Times", NUE: "Nucor", COF: "Capital One", ALLY: "Ally Financial", M: "Macy's", DHI: "D.R. Horton", NVR: "NVR", LPX: "Louisiana-Pacific", JEF: "Jefferies", LLYVK: "Liberty Live", LLYVA: "Liberty Live", "BRK-B": "Berkshire Hathaway", V: "Visa", MA: "Mastercard", AMZN: "Amazon", UNH: "UnitedHealth", DPZ: "Domino's Pizza", POOL: "Pool Corp", STZ: "Constellation Brands" };
  const nameOf = (ticker, issuer) => NAMES[ticker] || title(issuer || ticker);
  const fmtDate = d => d.toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" });
  const today = () => new Date().toISOString().slice(0, 10);

  // ---------------------------------------------------------------- navegación
  const VIEWS = ["inicio", "comprar", "cartera", "bitacora", "buffett", "lab", "plan", "guia", "mas", "ayuda"];
  function route() {
    const v = (location.hash.replace("#", "") || "inicio").split("?")[0];
    if (v.startsWith("h-")) { const t = document.getElementById(v); if (t) { if ($("#view-ayuda").hidden) { VIEWS.forEach(x => { $("#view-" + x).hidden = x !== "ayuda"; }); } t.scrollIntoView({ behavior: "smooth" }); } return; }
    const view = VIEWS.includes(v) ? v : "inicio";
    VIEWS.forEach(x => { $("#view-" + x).hidden = x !== view; });
    $$(".nav a").forEach(a => a.classList.toggle("on", a.dataset.view === view || (a.dataset.view === "mas" && ["buffett", "lab", "plan", "guia", "ayuda"].includes(view))));
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    render();
  }
  window.addEventListener("hashchange", route);

  // ---------------------------------------------------------------- plan
  const rateFor = cur => cur === "USD" ? 1 : (DATA?.fx?.rates?.[cur] || 1);
  const isFixed = () => plan.contribMode !== "pct";
  // Lo que inviertes cada mes en tu moneda (monto fijo o % del ingreso).
  const monthlyLocal = () => isFixed() ? plan.monthly : plan.income * plan.savingsPct / 100;
  const customBroker = () => ({ name: "Personalizada", wireFee: plan.wireFee, fxSpread: plan.fxSpread / 100, depositPct: plan.depositPct / 100, depositMin: plan.depositMin, commPct: plan.commPct / 100, minFee: plan.minFee, perShare: 0, maxFeePct: 0, perOrder: plan.perOrder, withdrawFee: plan.withdrawFee, safety: 50, ease: 50, est: [] });
  // Ranking de apps para el aporte y la estrategia actuales (sin costos de "Personalizada").
  function ranking(p) {
    const assets = assetsFor(plan.strategy, p);
    const fx = p.fx0 || 1;
    return Sim.affinity(monthlyLocal() / fx, plan.everyMonths, assets.length ? assets : [{ w: 1, price: 100 }]);
  }
  // App que usa el cálculo: la elegida, o la de mayor afinidad si está en "auto".
  function activeBroker(p) {
    if (plan.broker === "custom") return { key: "custom", ...customBroker() };
    const key = plan.broker === "auto" || !Sim.BROKERS[plan.broker] ? ranking(p)[0].key : plan.broker;
    return { key, ...Sim.BROKERS[key] };
  }
  // Mes del plan (1 = mes de la primera compra) para una fecha "AAAA-MM", y al revés.
  const planMonth = ym => { const [sy, sm] = (plan.startMonth || nextMonth()).split("-").map(Number), [y, m] = String(ym).split("-").map(Number); return (y - sy) * 12 + (m - sm) + 1; };
  const monthDate = t => { const [sy, sm] = (plan.startMonth || nextMonth()).split("-").map(Number); return new Date(sy, sm - 1 + t - 1, 15); };
  const monthLabel = t => monthDate(t).toLocaleDateString("es-CO", { month: "short", year: "numeric" });
  const planWithdrawals = () => (plan.withdrawals || []).filter(w => w.d && w.a > 0).map(w => ({ id: w.id, t: planMonth(w.d), net: w.a, n: w.n })).filter(w => w.t >= 1 && w.t <= Math.round(plan.years * 12)).sort((a, b) => a.t - b.t);
  function simParams() {
    const P = plan, isUsd = P.currency === "USD";
    const base = {
      income: isFixed() ? P.monthly : P.income, savingsRate: isFixed() ? 1 : P.savingsPct / 100, years: P.years, initial: P.initial, goal: P.goal,
      everyMonths: P.everyMonths, incomeGrowth: P.incomeGrowth / 100, inflation: P.inflation / 100,
      devaluation: isUsd ? 0 : P.devaluation / 100, fx0: isUsd ? 1 : (P.fx0 || rateFor(P.currency)),
      alpha: P.alpha / 100, anchor: P.anchor / 100, withholding: P.withholding / 100, cgt: P.cgt / 100,
      rebalance: !!P.rebalance, withdrawals: planWithdrawals(),
    };
    const b = activeBroker(base);
    for (const k of Sim.COST_KEYS) base[k] = b[k] || 0;
    if (isUsd) base.fxSpread = 0;
    base.broker = b;
    return base;
  }
  function writeForm() {
    const f = $("#plan");
    for (const [k, v] of Object.entries(plan)) {
      if (Array.isArray(v)) continue;
      const els = f.querySelectorAll(`[name="${k}"]`);
      els.forEach(el => {
        if (el.type === "radio") el.checked = String(el.value) === String(v);
        else if (el.type === "checkbox") el.checked = !!v;
        else el.value = v ?? "";
      });
    }
    syncOuts();
  }
  function readForm() {
    const f = $("#plan"), fd = new FormData(f);
    const next = { ...plan };
    for (const [k, v] of fd.entries()) next[k] = NUMERIC.includes(k) ? (parseFloat(v) || 0) : v;
    next.rebalance = f.elements.rebalance.checked;
    return next;
  }
  function syncOuts() {
    $$("[data-out]").forEach(o => {
      const k = o.dataset.out, v = plan[k];
      o.textContent = k === "years" ? `${v} años` : `${v} %`;
    });
    $$("[data-cur]").forEach(s => { s.textContent = `(${plan.currency})`; });
    $("[data-out=savingsPct]").textContent = `${plan.savingsPct} % · ${money(plan.income * plan.savingsPct / 100, plan.currency)} al mes`;
    $$("[data-mode]").forEach(el => { el.hidden = el.dataset.mode !== (isFixed() ? "fixed" : "pct"); });
    $$("[data-custom]").forEach(el => { el.hidden = plan.broker !== "custom"; });
  }

  // ---------------------------------------------------------------- universo / estrategia
  function universe() {
    if (!DATA) return [];
    // une clases de la misma empresa (p. ej. GOOGL + GOOG) bajo el ticker de mayor valor
    const byName = new Map();
    for (const h of DATA.holdings) {
      if (!h.ticker || !h.market || !(h.market.price > 0)) continue;
      const key = h.issuer.toUpperCase().replace(/[^A-Z]/g, "");
      const cur = byName.get(key);
      if (!cur) byName.set(key, { ticker: h.ticker, name: nameOf(h.ticker, h.issuer), value: h.value_usd, weight: h.weight, market: h.market, change: h.change, change_pct: h.change_pct, also: [] });
      else { cur.value += h.value_usd; cur.weight += h.weight; cur.also.push(h.ticker); }
    }
    return [...byName.values()].sort((a, b) => b.value - a.value);
  }
  function assetsFor(strategy, p) {
    let picked;
    if (strategy === "brk") {
      const m = DATA.benchmarks?.["BRK-B"];
      if (!m) return [];
      picked = [{ ticker: "BRK-B", name: "Berkshire Hathaway", value: 1, market: m }];
    } else {
      const uni = universe();
      picked = strategy === "top5" ? uni.slice(0, 5) : strategy === "top10" ? uni.slice(0, 10) : uni;
    }
    const sum = picked.reduce((s, a) => s + a.value, 0) || 1;
    return picked.map(a => ({ ticker: a.ticker, name: a.name, w: a.value / sum, price: a.market.price, y: Math.max(0, a.market.div_yield || 0), mu: Sim.expectedReturn(a.market, p), market: a.market }));
  }
  const STRAT_NAME = { top5: "las 5 favoritas", top10: "las 10 favoritas", brk: "Berkshire directo (BRK-B)", all: "todo el portafolio" };

  // ---------------------------------------------------------------- cartera
  function priceOf(t) {
    const h = DATA?.holdings.find(x => x.ticker === t && x.market);
    if (h) return h.market.price;
    if (DATA?.benchmarks?.[t]) return DATA.benchmarks[t].price;
    return null;
  }
  function portfolio() {
    const tx = load(LS_TX, []);
    const map = new Map();
    for (const t of tx) {
      const r = map.get(t.ticker) || { ticker: t.ticker, shares: 0, cost: 0, lastPrice: t.price };
      r.shares += t.shares; r.cost += t.shares * t.price + (t.fee || 0); r.lastPrice = t.price;
      map.set(t.ticker, r);
    }
    const rows = [...map.values()].map(r => {
      const px = priceOf(r.ticker) ?? r.lastPrice;
      const name = DATA?.holdings.find(h => h.ticker === r.ticker)?.issuer || (r.ticker === "BRK-B" ? "Berkshire Hathaway" : r.ticker);
      return { ...r, price: px, value: r.shares * px, name: nameOf(r.ticker, name) };
    }).sort((a, b) => b.value - a.value);
    const value = rows.reduce((s, r) => s + r.value, 0), cost = rows.reduce((s, r) => s + r.cost, 0);
    return { rows, value, cost, tx };
  }

  // ---------------------------------------------------------------- calendario
  function purchaseDates(n) {
    const [y, m] = (plan.startMonth || nextMonth()).split("-").map(Number);
    const k = Math.max(1, plan.everyMonths | 0), out = [];
    const now = new Date(); now.setHours(0, 0, 0, 0);
    for (let i = 0; out.length < n && i < 600; i++) {
      const mm = m - 1 + i * k;
      const last = new Date(y, mm + 1, 0).getDate();
      const d = new Date(y, mm, Math.min(plan.payday || 1, last) + 1); // el día después del pago
      if (d >= now) out.push(d);
    }
    return out;
  }

  // ---------------------------------------------------------------- cálculo principal
  function compute() {
    const p = simParams();
    const assets = assetsFor(plan.strategy, p);
    if (!assets.length) return null;
    const det = Sim.simulate(assets, p);
    const sigma = Sim.portfolioSigmaMonthly(assets, DATA.series || {});
    const mc = Sim.monteCarlo(assets, p, sigma, 1000, 42);
    const altKey = plan.strategy === "brk" ? "top5" : "brk";
    const altAssets = assetsFor(altKey, p);
    const alt = altAssets.length ? Sim.simulate(altAssets, p) : null;
    return { p, assets, det, mc, alt, altKey };
  }

  // ---------------------------------------------------------------- render
  function render() {
    if (!DATA || !plan) return;
    const view = (location.hash.replace("#", "") || "inicio").split("?")[0];
    const R = compute();
    if (!R) return;
    if (view === "inicio" || !VIEWS.includes(view)) renderHome(R);
    if (view === "comprar") renderBuy(R);
    if (view === "cartera") renderPortfolio();
    if (view === "buffett") renderBuffett(R);
    if (view === "bitacora") renderLog();
    if (view === "lab") renderLab(R);
    if (view === "plan") { renderGoal(R); renderBrokers(R, "#broker-box", true); renderWithdrawals(R); }
    if (view === "guia") renderBrokers(R, "#broker-guide", false);
  }

  function renderHome(R) {
    const { p, det, mc, alt, altKey } = R, cur = plan.currency, last = mc.bands.at(-1);
    $("#hero-k").textContent = `En ${plan.years} ${plan.years === 1 ? "año" : "años"}, comprando ${STRAT_NAME[plan.strategy]}, podrías tener`;
    $("#hero-v").textContent = money(det.afterTax, cur);
    $("#hero-s").innerHTML = `Eso equivale a <b>${money(det.afterTaxReal, cur)}</b> en plata de hoy. Ya le restamos comisiones, giros e impuestos${det.withdrawn > 0 ? `, y <b>además</b> habrás retirado ${money(det.withdrawn, cur)} en el camino` : ""}.`;
    $("#hero-range").innerHTML = `
      <div><span>Si le va mal</span><b>${money(last.p10, cur)}</b></div>
      <div><span>Lo más probable</span><b>${money(last.p50, cur)}</b></div>
      <div><span>Si le va bien</span><b>${money(last.p90, cur)}</b></div>`;

    const pf = portfolio();
    const fx = p.fx0;
    const gain = det.afterTax + det.withdrawn - det.contributed;
    const tiles = [
      ["Inviertes cada mes", money(monthlyLocal(), cur), isFixed() ? `monto fijo${plan.incomeGrowth ? `, sube ${num(plan.incomeGrowth, 1)} % cada año` : ""} · app: ${esc(p.broker.name)}` : `${plan.savingsPct} % de tu ingreso · app: ${esc(p.broker.name)}`],
      ["Vas a meter en total", money(det.contributed, cur), `en ${plan.years} años`],
      ["Ganancia estimada", money(gain, cur), `×${num((det.afterTax + det.withdrawn) / (det.contributed || 1), 2)} lo que metes${det.withdrawn > 0 ? " (contando retiros)" : ""}`],
      ["Tu cartera hoy", pf.rows.length ? money(pf.value * fx, cur) : "—", pf.rows.length ? `${pf.value >= pf.cost ? "+" : ""}${pct(pf.value / (pf.cost || 1) - 1, 1)} · ${usd(pf.value)}` : "Registra tu primera compra"],
    ];
    if (plan.goal > 0) tiles.push(["Probabilidad de llegar a tu meta", pct(mc.probGoal), `meta ${money(plan.goal, cur)}`]);
    renderAlerts(R);
    renderHorizon(R);
    renderTrack(R);
    renderPassive(R);
    if (plan.goal > 0) {
      const m = Sim.solveMonths(R.assets, p, plan.goal);
      tiles.splice(4, 1, ["Llegas a tu meta", m ? whenText(m) : "Más de 50 años", `${plan.goalName ? esc(plan.goalName) + " · " : ""}${money(plan.goal, cur)} · prob. ${pct(mc.probGoal)} en ${plan.years} años`]);
    }
    $("#tiles").innerHTML = tiles.map(([k, v, d]) => `<div class="card tile"><div class="k"><i></i>${k}</div><div class="v">${v}</div><div class="d">${d}</div></div>`).join("");

    // gráfico
    const real = units === "real", defl = y => real ? Math.pow(1 + p.inflation, y) : 1;
    const c1 = cssVar("--series-1"), c2 = cssVar("--series-2"), txt = cssVar("--text-2"), grid = "rgba(255,255,255,0.06)";
    const ctx = $("#chart-growth").getContext("2d");
    const g = ctx.createLinearGradient(0, 0, 0, 320); g.addColorStop(0, "rgba(51,140,237,0.28)"); g.addColorStop(1, "rgba(51,140,237,0.02)");
    draw("chart-growth", {
      type: "line",
      data: {
        labels: det.yearly.map(r => r.year === 0 ? "Hoy" : `Año ${r.year}`),
        datasets: [
          { label: "p90", data: mc.bands.map((b, i) => b.p90 / defl(i)), borderWidth: 0, pointRadius: 0, fill: "+1", backgroundColor: g },
          { label: "p10", data: mc.bands.map((b, i) => b.p10 / defl(i)), borderWidth: 0, pointRadius: 0, fill: false },
          { label: "Lo que tendrías", data: det.yearly.map(r => r.afterTaxLocal / defl(r.year)), borderColor: c1, backgroundColor: c1, borderWidth: 2.5, pointRadius: 3, pointHoverRadius: 6, tension: 0.3 },
          { label: "Lo que metes", data: det.yearly.map(r => r.contribLocal / defl(r.year)), borderColor: c2, backgroundColor: c2, borderWidth: 2, borderDash: [6, 5], pointRadius: 0, tension: 0.3 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 400 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { labels: { color: txt, usePointStyle: true, boxWidth: 8, filter: i => !i.text.startsWith("p") } },
          tooltip: { backgroundColor: "rgba(10,15,31,.95)", borderColor: "rgba(255,255,255,.15)", borderWidth: 1, padding: 10,
            filter: i => !i.dataset.label.startsWith("p"),
            callbacks: { label: c => ` ${c.dataset.label}: ${money(c.parsed.y, cur)}` } },
        },
        scales: {
          x: { ticks: { color: txt }, grid: { display: false }, border: { color: grid } },
          y: { ticks: { color: txt, callback: v => shortMoney(v, cur) }, grid: { color: grid }, border: { display: false } },
        },
      },
    });

    // próxima compra
    const dates = purchaseDates(4);
    const budgetLocal = monthlyLocal() * plan.everyMonths;
    const assets = R.assets.slice().sort((a, b) => b.w - a.w);
    $("#next-card").innerHTML = `
      <div class="when">Próxima compra</div>
      <div class="big">${dates[0] ? fmtDate(dates[0]) : "—"}</div>
      <div class="muted">Pasa <b>${money(budgetLocal, cur)}</b> y reparte así:</div>
      <div class="chips">${assets.slice(0, 6).map(a => `<span class="chip">${esc(a.ticker)}<b>${pct(a.w)}</b></span>`).join("")}${assets.length > 6 ? `<span class="chip">+${assets.length - 6} más</span>` : ""}</div>
      <a class="btn primary" href="#comprar">Ver exactamente qué comprar →</a>
      <p class="note">Siguientes: ${dates.slice(1).map(d => d.toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" })).join(" · ")}</p>`;

    // comparación
    if (alt) {
      const diff = det.afterTax - alt.afterTax;
      const better = diff >= 0 ? STRAT_NAME[plan.strategy] : STRAT_NAME[altKey];
      const bt = backtestLine(R);
      $("#compare-card").innerHTML = `
        <h2>¿Y si compraras ${altKey === "brk" ? "solo Berkshire (BRK-B)" : "las 5 favoritas"}?</h2>
        <div class="rows">
          <div class="row"><span>${cap(STRAT_NAME[plan.strategy])} (tu plan)</span><span class="r">${money(det.afterTax, cur)}</span></div>
          <div class="row"><span>${cap(STRAT_NAME[altKey])}</span><span class="r">${money(alt.afterTax, cur)}</span></div>
        </div>
        <p class="note">Con estos supuestos gana <b>${esc(better)}</b> por ${money(Math.abs(diff), cur)}. BRK-B no paga dividendos (te ahorras el 30 % de impuesto) y es una sola comisión, pero concentra todo en una empresa.</p>
        ${bt ? `<p class="note">📜 ${bt}</p>` : ""}`;
    }

    // costos
    const avgFx = (p.fx0 + det.fxEnd) / 2, c = det.costs;
    const items = [
      ["Comisiones del bróker", c.commissions * avgFx],
      ["Depósitos y giros", c.wire * avgFx],
      ["Diferencia al cambiar pesos a dólares", c.spread * avgFx],
      ["Impuesto de EE. UU. a dividendos", c.dividendTax * avgFx],
      ["Cambio a pesos y cobros en tus retiros", c.withdraw * avgFx],
      ["Impuesto al vender (ganancia ocasional)", det.saleTax + det.withdrawTax],
    ];
    const tot = items.reduce((s, x) => s + x[1], 0), max = Math.max(...items.map(x => x[1])) || 1;
    $("#costs-card").innerHTML = `
      <h2>A dónde se va tu plata en costos</h2>
      <p class="muted" style="margin:0 0 8px">Estimado para los ${plan.years} años con <b>${esc(p.broker.name)}</b>, comprando ${plan.everyMonths === 1 ? "cada mes" : `cada ${plan.everyMonths} meses`}. <a href="#plan">Cambiar app</a></p>
      <div class="rows">${items.map(([k, v]) => `<div class="row" style="flex-direction:column;align-items:stretch;gap:0"><div style="display:flex;justify-content:space-between"><span>${k}</span><span class="r">${money(v, cur)}</span></div><div class="bar"><span style="width:${(v / max * 100).toFixed(1)}%"></span></div></div>`).join("")}
        <div class="row total"><span>Total</span><span class="r">${money(tot, cur)} <span class="muted">(${pct(tot / (det.contributed || 1), 1)} de lo que metes)</span></span></div>
      </div>
      ${freqTip(p)}`;

    // año a año
    $("#history-card").innerHTML = `
      <h2>Año por año</h2>
      <div class="rows">${det.yearly.filter(r => r.year > 0).map(r => `<div class="row"><span>Año ${r.year}<br><small class="muted">metiste ${money(r.contribLocal, cur)}${r.withdrawnLocal > 0 ? ` · retiraste ${money(r.withdrawnLocal, cur)}` : ""}</small></span><span class="r">${money(r.afterTaxLocal, cur)}</span></div>`).join("")}</div>
      <p class="note">Dividendos al final: ≈ ${money(det.dividendsYearEndLocal, cur)} al año (después del 30 %), y se reinvierten.</p>`;
  }

  function freqTip(p) {
    if (p.broker.key === "custom") return "";
    const r = ranking(p).find(x => x.key === p.broker.key);
    if (!r || r.best.every === plan.everyMonths || r.pct - r.best.pct < 0.002) return "";
    return `<p class="note">💡 Con ${esc(p.broker.name)} y tu monto, comprar ${r.best.every === 1 ? "cada mes" : `cada ${r.best.every} meses`} baja tus costos de ${pct(r.pct, 1)} a ${pct(r.best.pct, 1)} de lo que metes.</p>`;
  }
  function backtestLine(R) {
    const S = DATA.series || {}, p = R.p;
    const months = Math.min(Math.round(plan.years * 12), ...R.assets.map(a => (S[a.ticker] || []).length - 1));
    if (!(months >= 24)) return "";
    const bt = Sim.backtest(R.assets, S, p, months);
    if (!bt) return "";
    const last = bt.points.at(-1), yrs = Math.round(months / 12 * 10) / 10;
    return `Si hubieras hecho este plan los últimos ${num(yrs, 1)} años con precios reales, habrías metido ${usd(last.contrib)} y tendrías ${usd(last.value)} (antes de costos). El pasado no garantiza el futuro.`;
  }
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  function shortMoney(v, cur) {
    const a = Math.abs(v);
    if (a >= 1e9) return `${num(v / 1e9, 1)} mil M`;
    if (a >= 1e6) return `${num(v / 1e6, 0)} M`;
    if (a >= 1e3) return `${num(v / 1e3, 0)} mil`;
    return num(v, 0);
  }
  function draw(id, cfg) { if (charts[id]) charts[id].destroy(); charts[id] = new Chart(document.getElementById(id), cfg); }

  // ---------------------------------------------------------------- comprar
  let lastOrders = [];
  function renderBuy(R) {
    const p = R.p, cur = plan.currency, pf = portfolio();
    const inp = $("#budget-local");
    if (!inp.dataset.touched) inp.value = Math.round(monthlyLocal() * plan.everyMonths + (pf.tx.length ? 0 : plan.initial));
    const local = parseFloat(inp.value) || 0;
    const tr = Sim.transferNet(local, p.fx0, p);
    const isUsd = plan.currency === "USD";
    $("#budget-note").innerHTML = isUsd
      ? `En ${esc(p.broker.name)} llegarán ≈ <b>${usd(tr.usd)}</b>${tr.wire > 0 ? ` después del cobro por depósito (${usd(tr.wire)})` : ""}.`
      : `Al dólar de hoy (${money(p.fx0, cur)}), en <b>${esc(p.broker.name)}</b> llegarán ≈ <b>${usd(tr.usd)}</b>${tr.wire > 0 ? `, después del cobro por depósito o giro (≈ ${usd(tr.wire)})` : ""} y de la diferencia al cambiar a dólares (≈ ${usd(tr.spread)}).`;
    const current = {};
    pf.rows.forEach(r => { current[r.ticker] = r.value; });
    const orders = Sim.buyPlan(R.assets, current, tr.usd, p, 5);
    lastOrders = orders;
    const fees = orders.reduce((s, o) => s + o.feeUsd, 0);
    $("#orders-note").textContent = orders.length
      ? `${orders.length} ${orders.length === 1 ? "compra" : "compras"} para dejar tu cartera como ${STRAT_NAME[plan.strategy]}${pf.rows.length ? " (ya tuvimos en cuenta lo que tienes)" : ""}. Comisiones ≈ ${usd(fees)}.`
      : "Con ese monto no alcanza para una compra que valga la pena. Junta un poco más.";
    $("#orders").innerHTML = orders.map(o => `
      <div class="order">
        <div class="tk">${esc(o.ticker)}</div>
        <div class="nm">${esc(o.name || o.ticker)}</div>
        <div class="sb">≈ ${num(o.shares, 4)} acciones a ${usd(o.price)}${discountBadge(o.ticker)}</div>
        <div class="amt"><b>${usd(o.amountUsd)}</b><span>≈ ${money(o.amountUsd * p.fx0, cur)} · comisión ${usd(o.feeUsd)}</span></div>
      </div>`).join("");
    $("#btn-bought").disabled = !orders.length;
  }

  // ---------------------------------------------------------------- cartera
  function renderPortfolio() {
    const pf = portfolio(), cur = plan.currency, fx = simParams().fx0;
    const p = simParams(), targets = assetsFor(plan.strategy, p);
    const tw = Object.fromEntries(targets.map(a => [a.ticker, a.w]));
    const gain = pf.value - pf.cost;
    $("#pf-tiles").innerHTML = [
      ["Vale hoy", usd(pf.value), money(pf.value * fx, cur)],
      ["Lo que has metido", usd(pf.cost), `${pf.tx.length} compras registradas`],
      ["Ganancia", `<span class="${gain >= 0 ? "pos" : "neg"}">${gain >= 0 ? "+" : ""}${usd(gain)}</span>`, pf.cost ? `${gain >= 0 ? "+" : ""}${pct(gain / pf.cost, 1)}` : "—"],
    ].map(([k, v, d]) => `<div class="card tile"><div class="k"><i></i>${k}</div><div class="v">${v}</div><div class="d">${d}</div></div>`).join("");
    $("#pf-list").innerHTML = pf.rows.length ? pf.rows.map(r => {
      const g = r.value - r.cost, w = pf.value ? r.value / pf.value : 0, t = tw[r.ticker] || 0;
      return `<div class="pf">
        <div class="tk">${esc(r.ticker)}</div>
        <div><div class="nm">${esc(r.name)}</div><div class="sb">${num(r.shares, 4)} acciones · ${usd(r.price)} c/u</div></div>
        <div class="rt"><b>${usd(r.value)}</b><span class="${g >= 0 ? "pos" : "neg"}">${g >= 0 ? "+" : ""}${usd(g)} (${pct(r.cost ? g / r.cost : 0, 1)})</span></div>
        <div class="wbar">Tienes ${pct(w)} · tu plan dice ${pct(t)}<div class="bar"><span style="width:${(w * 100).toFixed(1)}%"></span></div></div>
      </div>`;
    }).join("") : `<div class="empty">Todavía no tienes compras registradas.<br>Ve a <a href="#comprar">Comprar</a> y, cuando compres, toca «Ya compré esto».</div>`;
    $("#tx-list").innerHTML = pf.tx.length ? pf.tx.slice().reverse().map(t => `
      <div class="tx"><span>${esc(t.date)}</span><b>${esc(t.ticker)}</b><span>${num(t.shares, 4)} × ${usd(t.price)}</span><span class="hide-sm muted">com. ${usd(t.fee || 0)}</span><button class="x" data-del="${esc(t.id)}" aria-label="Borrar compra">✕</button></div>`).join("")
      : `<div class="empty">Sin movimientos.</div>`;
    const f = $("#tx-form");
    if (!f.elements.date.value) f.elements.date.value = today();
    renderTax(pf);
  }

  // ---------------------------------------------------------------- buffett
  function renderBuffett(R) {
    const f = DATA.filing, uni = universe(), mine = new Set(R.assets.map(a => a.ticker));
    const [y, m, d] = f.report_date.split("-").map(Number);
    $("#brk-intro").innerHTML = `<b>Warren Buffett murió el 1 de diciembre de 2026, a los 96 años.</b> Lo que ves aquí es el portafolio de <b>Berkshire Hathaway</b>, la empresa que él construyó durante casi 60 años. Desde enero de 2026 la dirige Greg Abel, el sucesor que el mismo Buffett eligió, con su equipo de inversión. Estas acciones son el legado de Buffett, y los cambios de ahora en adelante los decide ese equipo. La página los sigue automáticamente con cada reporte trimestral.<br><br>Según el último reporte oficial a la SEC (trimestre que terminó el <b>${fmtDate(new Date(y, m - 1, d))}</b>), Berkshire tiene <b>${usd(DATA.total_value_usd / 1e9, 0)} mil millones</b> en acciones de EE. UU. Las tarjetas marcadas en azul son las que estás comprando. <a href="${esc(f.url)}" target="_blank" rel="noopener">Ver el reporte original</a>.`;
    const badge = (c, cp) => c === "AUMENTÓ" ? `<span class="badge up">▲ Compró más${cp ? " " + pct(cp) : ""}</span>` : c === "REDUJO" ? `<span class="badge down">▼ Vendió parte${cp ? " " + pct(Math.abs(cp)) : ""}</span>` : c === "NUEVA" ? `<span class="badge new">★ Nueva</span>` : `<span class="badge">= Sin cambios</span>`;
    const cards = uni.map((a, i) => {
      const mk = a.market;
      return `<article class="card brk ${mine.has(a.ticker) ? "mine" : ""}">
        <div class="tk">${esc(a.ticker)}</div>
        <div><div class="rk">#${i + 1}${a.also.length ? " · también " + a.also.map(esc).join(", ") : ""}</div><div class="nm"><b>${esc(a.name)}</b></div>${badge(a.change, a.change_pct)}</div>
        <div class="pc">${pct(a.weight, 1)}</div>
        <div class="meta"><span>Precio ${usd(mk.price)}</span><span>Creció ${mk.cagr_10y != null ? pct(mk.cagr_10y, 1) : mk.cagr_5y != null ? pct(mk.cagr_5y, 1) : "—"} al año${mk.cagr_10y != null ? " (10 años)" : mk.cagr_5y != null ? " (5 años)" : ""}</span><span>Dividendo ${pct(mk.div_yield, 1)}</span>${discountBadge(a.ticker)}</div>
      </article>`;
    });
    const off = DATA.holdings.filter(h => !h.ticker || !h.market);
    if (off.length) cards.push(`<article class="card brk"><div class="nm" style="grid-column:1/-1"><b>No disponibles para comprar aquí</b><p class="muted" style="margin:6px 0 0">${off.map(h => `${esc(title(h.issuer))} (${pct(h.weight, 1)})`).join(", ")}: no cotizan en una bolsa de EE. UU. o no tenemos su precio.</p></div></article>`);
    $("#brk-list").innerHTML = cards.join("");
  }

  // ================================================================ v3: funciones nuevas
  const MOODS = [["calm", "😌", "Tranquilo"], ["doubt", "🤔", "Con dudas"], ["nervous", "😬", "Con miedo"], ["euphoric", "🤑", "Eufórico"]];
  const moodOf = k => MOODS.find(m => m[0] === k);
  let buyMood = null, noteMood = null;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function moodChips(el, current, onPick) {
    el.innerHTML = MOODS.map(([k, e, t]) => `<button type="button" class="mood ${current === k ? "on" : ""}" data-m="${k}" role="radio" aria-checked="${current === k}">${e} ${t}</button>`).join("");
    el.onclick = ev => {
      const b = ev.target.closest(".mood"); if (!b) return;
      const was = b.classList.contains("on");
      $$(".mood", el).forEach(x => { x.classList.remove("on"); x.setAttribute("aria-checked", "false"); });
      if (!was) { b.classList.add("on"); b.setAttribute("aria-checked", "true"); }
      onPick(was ? null : b.dataset.m);
    };
  }
  function whenText(months) {
    const y = Math.floor(months / 12), m = months % 12;
    const d = new Date(); d.setMonth(d.getMonth() + months);
    return `${y ? y + (y === 1 ? " año" : " años") : ""}${y && m ? " y " : ""}${m ? m + (m === 1 ? " mes" : " meses") : ""}`.trim() + ` <small class="muted">(${d.toLocaleDateString("es-CO", { month: "short", year: "numeric" })})</small>`;
  }
  // precio actual vs. el máximo de los últimos 12 meses (cierres mensuales)
  function discount(ticker) {
    const s = DATA?.series?.[ticker];
    const price = priceOf(ticker);
    if (!s || s.length < 6 || !price) return null;
    const closes = s.slice(-12).map(x => x[2] ?? x[1]);
    const max = Math.max(...closes, price);
    return price / max - 1;
  }
  function discountBadge(t) {
    const d = discount(t);
    return d != null && d <= -0.10 ? `<span class="disc" title="Precio actual frente a su máximo de los últimos 12 meses. No es señal de compra por sí solo.">${pct(d)} vs. máx. del año</span>` : "";
  }

  // ---------------------------------------------------------------- calendario completo y disciplina
  function scheduledDates(from, to) {
    const [y, m] = (plan.startMonth || nextMonth()).split("-").map(Number);
    const k = Math.max(1, plan.everyMonths | 0), out = [];
    for (let i = 0; i < 1200; i++) {
      const mm = m - 1 + i * k, last = new Date(y, mm + 1, 0).getDate();
      const d = new Date(y, mm, Math.min(plan.payday || 1, last) + 1);
      if (d > to) break;
      if (d >= from) out.push(d);
    }
    return out;
  }
  function batches() {
    const tx = load(LS_TX, []), map = new Map();
    for (const t of tx) {
      const key = t.batch || "d" + t.date;
      const b = map.get(key) || { key, date: t.date, items: [], cost: 0, costLocal: 0, value: 0, fxKnown: true };
      const px = priceOf(t.ticker) ?? t.price, c = t.shares * t.price + (t.fee || 0);
      b.items.push(t); b.cost += c; b.value += t.shares * px;
      b.costLocal += c * (t.fx || simParams().fx0); if (!t.fx) b.fxKnown = false;
      if (t.date < b.date) b.date = t.date;
      map.set(key, b);
    }
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  function discipline() {
    const now = new Date(); now.setHours(0, 0, 0, 0);
    const [sy, sm] = (plan.startMonth || nextMonth()).split("-").map(Number);
    const start = new Date(sy, sm - 1, 1);
    const due = scheduledDates(start, now);
    const bs = batches();
    const DAY = 864e5;
    const matched = due.map(d => bs.some(b => { const bd = new Date(b.date + "T00:00:00"); return bd >= new Date(d - 20 * DAY) && bd <= new Date(+d + 30 * DAY); }));
    // la compra más reciente puede estar "en curso" (aún dentro de su plazo)
    const lastDue = due.at(-1), grace = lastDue && (now - lastDue) / DAY <= 10 && !matched.at(-1);
    let streak = 0;
    for (let i = matched.length - 1 - (grace ? 1 : 0); i >= 0 && matched[i]; i--) streak++;
    const missed = matched.filter((x, i) => !x && !(grace && i === matched.length - 1)).length;
    const monthsElapsed = Math.max(0, (now.getFullYear() - sy) * 12 + now.getMonth() - (sm - 1) + 1);
    return { due, matched, grace, streak, missed, monthsElapsed, start, bs };
  }

  function renderTrack(R) {
    const D = discipline(), cur = plan.currency, p = R.p, pf = portfolio();
    const next = purchaseDates(1)[0];
    const el = $("#track-card");
    if (!D.due.length && !D.bs.length) {
      el.innerHTML = `<h2>¿Voy bien?</h2><div class="status"><span class="dot wait">⏳</span><div><b>Tu plan empieza pronto</b><span class="muted">Primera compra: ${next ? fmtDate(next) : "—"}. Desde ahí te mostramos aquí si vas al día.</span></div></div>`;
      return;
    }
    const monthly = monthlyLocal();
    const dueCount = D.due.length - (D.grace ? 1 : 0);
    const expected = plan.initial + monthly * plan.everyMonths * dueCount;
    const actual = D.bs.reduce((s, b) => s + b.costLocal, 0);
    const ratio = expected > 0 ? actual / expected : 1;
    const gap = expected - actual;
    let cls, icon, head, sub;
    if (ratio >= 0.95) { cls = "ok"; icon = "✓"; head = ratio > 1.1 ? "¡Vas adelantado!" : "Vas al día"; sub = `Has invertido ${money(actual, cur)} de ${money(expected, cur)} que pedía el plan a esta altura.`; }
    else if (ratio >= 0.6) { cls = "mid"; icon = "!"; head = "Vas un poco atrás"; sub = `Te faltan ${money(gap, cur)} para ponerte al día. Puedes sumarlos en tu próxima compra.`; }
    else { cls = "bad"; icon = "!"; head = "Te estás quedando atrás"; sub = `Llevas ${money(actual, cur)} de ${money(expected, cur)}. Lo importante no es el monto sino no parar: retoma en la próxima fecha.`; }
    const months = dueCount * plan.everyMonths;
    let planValue = null;
    if (months >= 1) { const r = Sim.simulate(R.assets, { ...p, years: months / 12 }); planValue = r.yearly.at(-1).valueLocal; }
    const cells = D.matched.slice(-15).map((ok, i, arr) => `<i class="${ok ? "ok" : (D.grace && i === arr.length - 1 ? "next" : "miss")}" title="${D.due[D.due.length - arr.length + i].toLocaleDateString("es-CO")}"></i>`).join("") + `<i class="next" title="Próxima"></i>`;
    el.innerHTML = `<h2>¿Voy bien?</h2>
      <div class="status"><span class="dot ${cls}">${icon}</span><div><b>${head}</b><span class="muted">${sub}</span></div></div>
      <div class="rows">
        <div class="row"><span>🔥 Racha de compras a tiempo</span><span class="r">${D.streak} ${D.streak === 1 ? "compra" : "compras"}</span></div>
        <div class="row"><span>Compras que te saltaste</span><span class="r ${D.missed ? "neg" : ""}">${D.missed}</span></div>
        ${planValue != null ? `<div class="row"><span>Tu cartera vale / el plan esperaba</span><span class="r">${money(pf.value * p.fx0, cur)} / ${money(planValue, cur)}</span></div>` : ""}
      </div>
      <div class="streak" aria-label="Historial de compras programadas">${cells}</div>`;
  }

  function renderPassive(R) {
    const p = R.p, cur = plan.currency, pf = portfolio();
    const nowMonthly = pf.rows.reduce((s, r) => {
      const h = DATA.holdings.find(x => x.ticker === r.ticker && x.market) || (r.ticker === "BRK-B" ? { market: DATA.benchmarks["BRK-B"] } : null);
      return s + r.value * ((h && h.market.div_yield) || 0);
    }, 0) * (1 - p.withholding) / 12 * p.fx0;
    const endMonthly = R.det.dividendsYearEndLocal / 12;
    const lastIncome = R.det.yearly.at(-1).income || plan.income;
    const expenses = isFixed()
      ? (plan.income > plan.monthly ? (plan.income - plan.monthly) * Math.pow(1 + p.inflation, plan.years) : 0)
      : lastIncome * (1 - plan.savingsPct / 100);
    const cover = expenses > 0 ? endMonthly / expenses : 0;
    // la regla del 4 %: lo que podrías retirar cada mes sin acabarte el capital (referencia histórica)
    const swr = R.det.afterTax * 0.04 / 12;
    const coverSwr = expenses > 0 ? swr / expenses : 0;
    $("#passive-card").innerHTML = `<h2>Tu ingreso pasivo</h2>
      <div class="passive">
        <div class="ring" style="--p:${Math.min(100, coverSwr * 100).toFixed(0)}"><span>${pct(Math.min(coverSwr, 9.99))}</span></div>
        <div><p style="margin:0">Al final del plan podrías retirar unos <b>${money(swr, cur)} al mes</b> sin acabarte el capital (regla del 4 %). ${expenses > 0 ? `Eso cubre el <b>${pct(coverSwr)}</b> de tus gastos de ese momento.` : `<span class="muted">Escribe cuánto ganas en <a href="#plan">Mi plan</a> para ver qué parte de tus gastos cubre.</span>`}</p></div>
      </div>
      <div class="rows" style="margin-top:12px">
        <div class="row"><span>Dividendos que te pagan hoy</span><span class="r">${money(nowMonthly, cur)}/mes</span></div>
        <div class="row"><span>Dividendos al final del plan</span><span class="r">${money(endMonthly, cur)}/mes</span></div>
      </div>
      <p class="note">${plan.strategy === "brk" ? "BRK-B no paga dividendos: Buffett reinvierte todo por ti, por eso tu ingreso pasivo sale de vender una parte pequeña cada año." : `Los dividendos ya vienen sin el ${pct(p.withholding)} que retiene EE. UU.${expenses > 0 ? ` Cubren el ${pct(cover)} de tus gastos.` : ""}`} La regla del 4 % es una referencia histórica, no una garantía.</p>`;
  }

  function renderAlerts(R) {
    const out = [], dismissed = new Set(load(LS_DISMISS, [])), seen = load(LS_SEEN, {});
    const f = DATA.filing, owned = new Set(portfolio().rows.map(r => r.ticker));
    if (!seen.filing) { seen.filing = f.accession; save(LS_SEEN, seen); } // primera visita: nada que avisar
    if (seen.filing !== f.accession) out.push({ id: "f-" + f.accession, cls: "info", ic: "📰", html: `<b>Berkshire publicó un reporte nuevo</b> (trimestre al ${esc(f.report_date)}). Mira qué movió en <a href="#buffett">Buffett</a>.` });
    for (const h of DATA.holdings) {
      if (!h.ticker || !owned.has(h.ticker) || !h.change || h.change === "SIN CAMBIO") continue;
      const v = h.change === "AUMENTÓ" ? `compró más ${esc(h.ticker)}` : h.change === "REDUJO" ? `vendió parte de su ${esc(h.ticker)}${h.change_pct ? ` (${pct(Math.abs(h.change_pct))})` : ""}` : `empezó a comprar ${esc(h.ticker)}`;
      out.push({ id: `c-${f.accession}-${h.ticker}`, cls: h.change === "REDUJO" ? "warn" : "good", ic: h.change === "REDUJO" ? "📉" : "📈", html: `<b>Berkshire ${v}</b>, que tú tienes. No hace falta copiarlo de inmediato: Berkshire mueve miles de millones y a veces vende por impuestos, por tamaño o para tener efectivo.` });
    }
    for (const e of DATA.exited || []) {
      const t = (DATA.holdings.find(h => h.cusip === e.cusip) || {}).ticker;
      if (t && owned.has(t)) out.push({ id: `x-${f.accession}-${t}`, cls: "warn", ic: "🚪", html: `<b>Berkshire vendió toda su posición en ${esc(e.issuer)}</b>, que tú tienes. Revisa si sigue en tu plan.` });
    }
    const D = discipline(), next = purchaseDates(1)[0];
    if (D.grace) out.push({ id: "due-" + D.due.at(-1).toISOString().slice(0, 10), cls: "info", ic: "🛒", html: `<b>Te toca comprar</b> (fecha: ${fmtDate(D.due.at(-1))}). <a href="#comprar">Ver qué comprar →</a>` });
    else if (next && (next - new Date()) / 864e5 <= 5) out.push({ id: "soon-" + next.toISOString().slice(0, 10), cls: "info", ic: "⏰", html: `Tu próxima compra es el <b>${fmtDate(next)}</b>. Ten lista la transferencia.` });
    const age = (Date.now() - new Date(DATA.updated_at)) / 864e5;
    if (age > 4) out.push({ id: "stale-" + DATA.updated_at.slice(0, 10), cls: "warn", ic: "⚠️", html: `Los precios tienen ${Math.floor(age)} días. Puede que la actualización automática esté fallando.` });
    const show = out.filter(a => !dismissed.has(a.id));
    $("#alerts").innerHTML = show.map(a => `<div class="alert ${a.cls}"><span class="ic">${a.ic}</span><div>${a.html}</div><button class="x" data-dismiss="${esc(a.id)}" aria-label="Cerrar aviso">✕</button></div>`).join("");
  }

  // ---------------------------------------------------------------- apps: puntaje de afinidad
  const BROKER_INFO = {
    trii: { tag: "Colombiana", pros: ["La vigila la Superintendencia Financiera de Colombia (opera con Acciones & Valores)", "Depositas en pesos por PSE, sin giro internacional", "Comisión de 0,2 % por compra, sin cobro fijo: ideal para montos pequeños"], cons: ["No publica cuánto cobra por pasar pesos a dólares (aquí asumimos ~1 %)", "Verifica que tenga BRK-B y que deje comprar fracciones con un mínimo bajo"], no: "No pagues triiPro (~$349.000/año): con montos pequeños no se recupera." },
    xtb: { tag: "Más barata en papel", pros: ["0 % de comisión en acciones reales (hasta €100.000 al mes)", "Solo 0,5 % por cambiar de moneda", "Fracciones de acción"], cons: ["Para colombianos la entidad es XTB International, regulada en Belice: menos protección", "Ofrece CFD (apuestas apalancadas): no los uses, compra solo acciones reales", "Depositar con SafetyPay/PSE puede costar ~1,5 % (con tarjeta o giro es gratis)"], no: "" },
    hapi: { tag: "Cuenta en EE. UU.", pros: ["Regulada en EE. UU. (SEC/FINRA) con protección SIPC", "Fracciones de acción", "App en español, depósito desde Colombia"], cons: ["Cada depósito por PSE cuesta 0,45 % con mínimo ~US$2: con montos pequeños pesa mucho", "US$0,15 por cada compra de fracción y US$4,99 por retiro", "Cobra US$1,99/mes si tienes menos de US$1.000 y pasas 60 días sin moverte"], no: "" },
    ibkr: { tag: "La más sólida", pros: ["De los brókers más grandes del mundo, regulado en EE. UU. con SIPC", "Comisiones por compra muy bajas", "Todas las acciones y mercados"], cons: ["Solo recibe giro internacional: ~US$25 por giro + 1–2 % de cambio del banco", "Solo conviene si transfieres varios miles de dólares cada vez"], no: "" },
  };
  function renderBrokers(R, sel, interactive) {
    const box = $(sel); if (!box) return;
    if (!(monthlyLocal() > 0)) { box.innerHTML = `<p class="muted">Escribe en <a href="#plan">Mi plan</a> cuánto vas a invertir al mes${isFixed() ? "" : " (tu ingreso y el %)"} y aquí verás tus tres mejores apps con su puntaje.</p>`; return; }
    const p = R.p, cur = plan.currency, fx = p.fx0, rk = ranking(p), active = p.broker.key;
    const w = rk[0].weights;
    const card = (r, i) => {
      const info = BROKER_INFO[r.key], b = Sim.BROKERS[r.key];
      const estNote = b.est.length ? " · incluye un estimado" : "";
      const better = r.best.every !== plan.everyMonths && r.pct - r.best.pct >= 0.002 ? `<p class="note">💡 Con esta app te conviene comprar ${r.best.every === 1 ? "cada mes" : `cada ${r.best.every} meses`}: bajaría a ${pct(r.best.pct, 1)} (${money(r.best.cost * fx, cur)} al año).</p>` : "";
      return `<div class="broker ${r.key === active ? "on" : ""}">
        <div class="b-head"><span class="b-rank">${i + 1}</span><div><b>${esc(r.name)}</b><small>${esc(info.tag)}</small></div>
          <div class="b-score" style="--p:${r.score}"><span>${r.score}</span><small>afinidad</small></div></div>
        <div class="b-bar"><span style="width:${r.score}%"></span></div>
        <div class="rows">
          <div class="row"><span>Te cuesta al año<br><small class="muted">${pct(r.pct, 1)} de lo que metes${estNote}</small></span><span class="r">${money(r.cost * fx, cur)}</span></div>
          <div class="row"><span>Por cada compra</span><span class="r">${money(r.perBuy * fx, cur)} ≈ ${usd(r.perBuy)}</span></div>
        </div>
        <ul class="pc">${info.pros.map(x => `<li class="y">${esc(x)}</li>`).join("")}${info.cons.map(x => `<li class="n">${esc(x)}</li>`).join("")}</ul>
        ${info.no ? `<p class="note">${esc(info.no)}</p>` : ""}${better}
        ${interactive ? `<button type="button" class="btn ${plan.broker === r.key ? "primary" : "ghost"}" data-broker="${r.key}">${plan.broker === r.key ? "✓ Elegida" : "Usar esta app"}</button>` : ""}
      </div>`;
    };
    const top = rk.slice(0, 3), out = rk.slice(3);
    box.innerHTML = `
      <p>Con <b>${money(monthlyLocal(), cur)} al mes</b> (${usd(monthlyLocal() / fx)}), comprando <b>${STRAT_NAME[plan.strategy]}</b> ${plan.everyMonths === 1 ? "cada mes" : `cada ${plan.everyMonths} meses`}, estas son tus tres mejores opciones:</p>
      <div class="brokers">${top.map(card).join("")}</div>
      ${out.map(r => `<p class="note">Fuera del podio: <b>${esc(r.name)}</b> (afinidad ${r.score}) te costaría ${money(r.cost * fx, cur)} al año, el ${pct(r.pct, 1)} de lo que metes. ${esc(BROKER_INFO[r.key].cons[0])}.</p>`).join("")}
      ${interactive ? `<div class="actions" style="margin-top:10px"><button type="button" class="btn ${plan.broker === "auto" ? "primary" : "ghost"}" data-broker="auto">${plan.broker === "auto" ? "✓ " : ""}Elegir siempre la de mayor afinidad</button><button type="button" class="btn ${plan.broker === "custom" ? "primary" : "ghost"}" data-broker="custom">${plan.broker === "custom" ? "✓ " : ""}Otra app (costos a mano)</button></div>` : `<p class="note">Los cálculos de la página usan hoy <b>${esc(p.broker.name)}</b>. Cámbiala en <a href="#plan">Mi plan</a>.</p>`}
      <details class="how"><summary>¿Cómo se calcula el puntaje?</summary>
        <p>Es un puntaje de 0 a 100 que mezcla tres cosas:</p>
        <ul>
          <li><b>Costo para tu monto (${pct(w.wc)}):</b> lo que pagarías en un año sumando depósitos, cambio de moneda y comisiones, como % de lo que metes. 0 % de costo da 100 puntos; cada 1 % adicional resta bastante.</li>
          <li><b>Solidez y regulación (${pct(w.ws)}):</b> qué tan protegido está tu dinero. IBKR 95, Trii 90, Hapi 85, XTB 60. Es un criterio propio de esta página, basado en quién la vigila y desde qué país.</li>
          <li><b>Facilidad desde Colombia (${pct(w.we)}):</b> depositar en pesos, app en español, sin giros.</li>
        </ul>
        <p>Entre más plata metes al año, más pesa la solidez y menos el costo, porque ahí lo importante es que tu dinero esté protegido.</p>
        <p class="warn">Las tarifas salen de las páginas de cada app y de comparadores (dic. 2026). Algunas no se publican y van estimadas: confírmalas dentro de la app antes de depositar. Esta página no recibe comisiones de ninguna app.</p>
      </details>`;
  }

  // ---------------------------------------------------------------- horizonte y retiros
  function wdWarnings(e) {
    const w = [];
    if (e.short) w.push(`⚠️ No alcanza: en esa fecha tu cartera daría solo ${money(e.net, plan.currency)} limpios. Pide menos o muévelo más adelante.`);
    else if (e.valueAfter < e.valueBefore * 0.25) w.push("⚠️ Te llevas más del 75 % de la cartera: el plan casi vuelve a empezar.");
    if (e.t <= 24) w.push("Ojo: si vendes algo que tienes hace menos de 2 años, la ganancia no paga ganancia ocasional (15 %) sino que se suma a tu renta normal. Con ingresos bajos puede salir en 0 %, con altos puede ser más.");
    return w;
  }
  function renderHorizon(R) {
    const el = $("#horizon-card"), det = R.det, cur = plan.currency, months = det.months;
    const evs = det.wdEvents, mc = R.mc.bands.at(-1);
    const ticks = [];
    for (let y = 0; y <= plan.years; y++) ticks.push(`<span class="hz-tick" style="left:${(y * 12 / months * 100).toFixed(2)}%"><i></i><small>${y === 0 ? "Hoy" : `Año ${y}`}</small></span>`);
    const pins = evs.map((e, i) => `<span class="hz-pin ${e.short ? "bad" : ""}" style="left:${(e.t / months * 100).toFixed(2)}%" title="${esc(monthLabel(e.t))}: ${money(e.net, cur)}"><b>${i + 1}</b></span>`).join("");
    const goalT = plan.goal > 0 ? Sim.solveMonths(R.assets, R.p, plan.goal) : null;
    const goalPin = goalT && goalT <= months ? `<span class="hz-pin goal" style="left:${(goalT / months * 100).toFixed(2)}%" title="Meta"><b>🎯</b></span>` : "";
    const wdMap = new Map(planWithdrawals().map(w => [w.id, w]));
    el.innerHTML = `<header class="ch"><h2>Tu horizonte: ${esc(monthLabel(1))} → ${esc(monthLabel(months))}</h2><a class="btn ghost sm" href="#plan">${evs.length ? "Editar retiros" : "+ Planear un retiro"}</a></header>
      <div class="hz"><div class="hz-track"><span class="hz-fill"></span>${ticks.join("")}${pins}${goalPin}<span class="hz-end" title="Fin del plan">🏁</span></div></div>
      ${evs.length ? `<div class="rows">${evs.map((e, i) => {
        const w = wdMap.get(e.id) || {};
        return `<div class="row"><span><b class="hz-n">${i + 1}</b> ${esc(monthLabel(e.t))}${w.n ? ` · ${esc(w.n)}` : ""}<br><small class="muted">vendes ${money(e.gross, cur)} · apartas ${money(e.tax, cur)} de impuesto · cobros ${money(e.cost, cur)} · la cartera queda en ${money(e.valueAfter, cur)}</small>${wdWarnings(e).map(x => `<br><small class="${x.startsWith("⚠️") ? "neg" : "muted"}">${x}</small>`).join("")}</span><span class="r">${money(e.net, cur)}<br><small class="muted">recibes</small></span></div>`;
      }).join("")}
        <div class="row total"><span>Al final del plan te quedan</span><span class="r">${money(det.afterTax, cur)}<br><small class="muted">rango ${money(mc.p10, cur)} – ${money(mc.p90, cur)}</small></span></div></div>
        <p class="note">Cada peso que sacas deja de crecer. ${(() => { const base = Sim.simulate(R.assets, { ...R.p, withdrawals: [] }); const lost = base.afterTax - det.afterTax - det.withdrawn; return lost > 0 ? `Si no retiraras nada tendrías ${money(base.afterTax, cur)} al final: los retiros te cuestan ${money(lost, cur)} de crecimiento, además de lo que sacas.` : ""; })()}</p>`
      : `<p class="muted" style="margin:8px 0 0">${plan.everyMonths === 1 ? "Compras cada mes" : `Compras cada ${plan.everyMonths} meses`} durante ${plan.years} años. ¿Vas a necesitar plata antes (un viaje, la cuota de algo)? Planea un retiro parcial y mira cómo queda todo.</p>`}`;
  }
  let wdSeq = 0;
  function renderWdList() {
    const ws = plan.withdrawals || [], months = Math.round(plan.years * 12);
    const minM = (plan.startMonth || nextMonth()), maxD = monthDate(months), maxM = `${maxD.getFullYear()}-${String(maxD.getMonth() + 1).padStart(2, "0")}`;
    $("#wd-list").innerHTML = ws.length ? ws.map(w => `<div class="wd-row" data-id="${esc(w.id)}">
        <label>¿Cuándo?<input type="month" data-k="d" value="${esc(w.d)}" min="${minM}" max="${maxM}"></label>
        <label>¿Cuánto recibir? <span class="cur">(${esc(plan.currency)})</span><input type="number" data-k="a" min="0" step="any" inputmode="decimal" value="${w.a || ""}"></label>
        <label>¿Para qué?<input type="text" data-k="n" maxlength="40" placeholder="Ej.: viaje, matrícula" value="${esc(w.n)}"></label>
        <button type="button" class="x" data-del="${esc(w.id)}" aria-label="Quitar retiro">✕</button></div>`).join("")
      : `<p class="muted" style="margin:0 0 8px">No tienes retiros planeados. Tu plan reinvierte todo hasta el final.</p>`;
  }
  function renderWithdrawals(R) {
    const box = $("#wd-results"), cur = plan.currency, evs = R.det.wdEvents;
    const valid = new Set(evs.map(e => e.id));
    const outside = (plan.withdrawals || []).filter(w => w.a > 0 && w.d && !valid.has(w.id));
    box.innerHTML = (evs.length ? `<div class="rows" style="margin-top:12px">${evs.map(e => `<div class="row"><span>${esc(monthLabel(e.t))}<br><small class="muted">vendes ${money(e.gross, cur)}, apartas ${money(e.tax, cur)} para la declaración y ${money(e.cost, cur)} se van en cambio y cobros</small>${wdWarnings(e).map(x => `<br><small class="${x.startsWith("⚠️") ? "neg" : "muted"}">${x}</small>`).join("")}</span><span class="r">${money(e.net, cur)}</span></div>`).join("")}
      <div class="row total"><span>Al final te quedan</span><span class="r">${money(R.det.afterTax, cur)}</span></div></div>
      <p class="note">El impuesto no te lo descuentan al vender: lo pagas en la declaración de renta del año siguiente. Por eso la página te dice cuánto <b>apartar</b>. Así, lo que recibes es tuyo de verdad.</p>` : "")
      + outside.map(w => `<p class="note neg">El retiro de ${esc(w.d)} queda fuera de tu horizonte (${esc(monthLabel(1))} – ${esc(monthLabel(Math.round(plan.years * 12)))}) y no se tiene en cuenta.</p>`).join("");
  }

  // ---------------------------------------------------------------- metas
  function renderGoal(R) {
    const box = $("#goal-box"), cur = plan.currency;
    if (!(plan.goal > 0)) { box.innerHTML = ""; return; }
    const m = Sim.solveMonths(R.assets, R.p, plan.goal);
    const r = Sim.solveSavings(R.assets, R.p, plan.goal, isFixed() ? 100 : 1);
    const name = plan.goalName ? `«${esc(plan.goalName)}»` : "tu meta";
    box.innerHTML = `<p>🎯 Con tu plan actual llegas a ${name} (${money(plan.goal, cur)}, después de costos e impuestos) en <b>${m ? whenText(m) : "más de 50 años"}</b>.</p>
      <p>Para lograrlo en <b>${plan.years} años</b> tendrías que invertir ${isFixed() ? (r == null ? "<b>más de 100 veces tu aporte</b>: sube los años o baja la meta" : `<b>${money(plan.monthly * r, cur)} al mes</b>${r > 1 ? ` (${money(plan.monthly * (r - 1), cur)} más que hoy)` : " (ya lo cumples)"}`) : r == null ? "<b>más del 100 % de tu ingreso</b>: sube los años o baja la meta" : `el <b>${pct(r, 1)}</b> de tu ingreso (${money(plan.income * r, cur)} al mes${r > plan.savingsPct / 100 ? `, ${money(plan.income * (r - plan.savingsPct / 100), cur)} más que hoy` : ", ya lo cumples"})`}.</p>`;
  }

  // ---------------------------------------------------------------- bitácora
  function renderLog() {
    const cur = plan.currency, fxNow = simParams().fx0, log = load(LS_LOG, []), bs = batches(), filter = $("#log-filter").value;
    const byBatch = new Map(log.filter(e => e.kind === "buy" && e.batch).map(e => [e.batch, e]));
    const events = [];
    for (const b of bs) {
      const e = byBatch.get(b.key), ret = b.cost ? b.value / b.cost - 1 : 0;
      events.push({ kind: "buy", date: b.date, b, e, ret });
    }
    log.filter(e => e.kind === "note").forEach(e => events.push({ kind: "note", date: e.date.slice(0, 10), e }));
    // logros
    let cum = 0, n = 0;
    const thresholds = [100, 1000, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1e6];
    let ti = 0;
    for (const b of bs) {
      n++; cum += b.cost;
      if (n === 1) events.push({ kind: "milestone", date: b.date, title: "🚀 Tu primera compra", text: "El paso más difícil ya está hecho. A partir de aquí el trabajo lo hace el tiempo." });
      if ([5, 10, 25, 50, 100].includes(n)) events.push({ kind: "milestone", date: b.date, title: `🏅 ${n} compras`, text: "La constancia le gana a la inteligencia en la inversión de largo plazo." });
      while (ti < thresholds.length && cum >= thresholds[ti]) { events.push({ kind: "milestone", date: b.date, title: `💎 Pasaste ${usd(thresholds[ti], 0)} invertidos`, text: `≈ ${money(thresholds[ti] * fxNow, cur)} al dólar de hoy.` }); ti++; }
    }
    // Buffett
    const f = DATA.filing, owned = new Set(portfolio().rows.map(r => r.ticker));
    const moves = DATA.holdings.filter(h => h.ticker && h.change && h.change !== "SIN CAMBIO").sort((a, b) => (owned.has(b.ticker) - owned.has(a.ticker)) || b.weight - a.weight).slice(0, 6);
    if (moves.length) events.push({ kind: "buffett", date: f.filing_date, title: `📰 Reporte de Berkshire (trimestre al ${f.report_date})`, text: moves.map(h => `${h.change === "AUMENTÓ" ? "▲ Compró más" : h.change === "REDUJO" ? "▼ Vendió parte de" : "★ Nueva:"} ${nameOf(h.ticker, h.issuer)} (${h.ticker})${owned.has(h.ticker) ? " · la tienes" : ""}`).join("\n") });
    events.sort((a, b) => b.date.localeCompare(a.date) || (a.kind === "milestone") - (b.kind === "milestone"));

    // tarjetas resumen
    const first = bs[0], days = first ? Math.max(0, Math.floor((Date.now() - new Date(first.date + "T00:00:00")) / 864e5)) : 0;
    const D = discipline(), notes = log.filter(e => e.kind === "note").length;
    $("#log-tiles").innerHTML = [
      ["Días invirtiendo", first ? num(days, 0) : "0", first ? `desde ${fmtDate(new Date(first.date + "T00:00:00"))}` : "tu historia empieza con la primera compra"],
      ["Compras", String(bs.length), `${D.streak} seguidas a tiempo 🔥`],
      ["Notas escritas", String(notes), notes ? "sigue así" : "escribe la primera abajo"],
    ].map(([k, v, d]) => `<div class="card tile"><div class="k"><i></i>${k}</div><div class="v">${v}</div><div class="d">${d}</div></div>`).join("");

    // lección por estado de ánimo
    const groups = {};
    events.filter(e => e.kind === "buy" && e.e && e.e.mood).forEach(e => { (groups[e.e.mood] ||= []).push(e.ret); });
    const keys = Object.keys(groups);
    let insight;
    if (keys.length >= 2) {
      const avg = k => groups[k].reduce((s, x) => s + x, 0) / groups[k].length;
      const rows = keys.map(k => [k, avg(k), groups[k].length]).sort((a, b) => b[1] - a[1]);
      const best = moodOf(rows[0][0]), worst = moodOf(rows.at(-1)[0]);
      insight = `<h2>🧠 Lo que dice tu bitácora</h2>
        <div class="rows">${rows.map(([k, a, n]) => `<div class="row"><span>${moodOf(k)[1]} Compras ${moodOf(k)[2].toLowerCase()} <small class="muted">(${n})</small></span><span class="r ${a >= 0 ? "pos" : "neg"}">${a >= 0 ? "+" : ""}${pct(a, 1)}</span></div>`).join("")}</div>
        <p class="note">Hasta hoy, tus compras ${best[2].toLowerCase() === "con miedo" ? "<b>con miedo</b>" : "estando <b>" + best[2].toLowerCase() + "</b>"} rinden más que las que hiciste ${worst[2].toLowerCase() === "con miedo" ? "con miedo" : "estando " + worst[2].toLowerCase()}. ${rows[0][0] === "nervous" || rows[0][0] === "doubt" ? "Es lo típico: los mejores momentos para comprar casi nunca se sienten bien." : rows.at(-1)[0] === "euphoric" ? "Ojo con la euforia: suele llegar cuando los precios ya están altos." : "Sigue registrando para que el patrón sea más claro."}</p>`;
    } else {
      insight = `<h2>🧠 Lo que dice tu bitácora</h2><p class="muted" style="margin:0">Cuando registres compras con distintos estados de ánimo (😌 😬 🤑), aquí vas a ver cuáles te han rendido más. Casi siempre las que se hacen con miedo terminan siendo las mejores. Tu propia historia te lo va a demostrar.</p>`;
    }
    $("#insight-card").innerHTML = insight;

    const shown = events.filter(e => filter === "all" || e.kind === filter);
    $("#timeline").innerHTML = shown.length ? shown.map(ev => {
      const d = new Date(ev.date + "T00:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
      if (ev.kind === "buy") {
        const b = ev.b, m = ev.e && moodOf(ev.e.mood);
        return `<div class="ev buy"><div class="card">
          <div class="ev-h"><span class="ev-d">${d}</span>${m ? `<span class="pill">${m[1]} ${m[2]}</span>` : ""}</div>
          <div class="ev-t">Compraste ${b.items.map(t => esc(t.ticker)).join(", ")} por ${usd(b.cost)}</div>
          <div class="ev-b">${money(b.costLocal, cur)}${b.fxKnown ? "" : " (aprox.)"} · ${b.items.length} ${b.items.length === 1 ? "orden" : "órdenes"}</div>
          ${ev.e && ev.e.text ? `<div class="ev-q">«${esc(ev.e.text)}»</div>` : ""}
          <div class="ev-f"><span class="muted">Desde entonces</span><span class="pill ${ev.ret >= 0 ? "pos" : "neg"}">${ev.ret >= 0 ? "+" : ""}${pct(ev.ret, 1)} · hoy vale ${usd(b.value)}</span></div>
        </div></div>`;
      }
      if (ev.kind === "note") {
        const m = moodOf(ev.e.mood);
        return `<div class="ev note"><div class="card">
          <div class="ev-h"><span class="ev-d">${d}</span>${m ? `<span class="pill">${m[1]} ${m[2]}</span>` : ""}</div>
          <div class="ev-q" style="margin-top:6px">«${esc(ev.e.text)}»</div>
          <div class="ev-f"><span class="muted">Nota personal</span><button class="x" data-del-log="${esc(ev.e.id)}" aria-label="Borrar nota">✕</button></div>
        </div></div>`;
      }
      return `<div class="ev ${ev.kind}"><div class="card"><div class="ev-h"><span class="ev-d">${d}</span></div><div class="ev-t">${esc(ev.title)}</div><div class="ev-b">${esc(ev.text)}</div></div></div>`;
    }).join("") : `<div class="card empty">Tu bitácora está vacía. Registra tu primera compra o escribe una nota.</div>`;
  }

  // ---------------------------------------------------------------- laboratorio
  function renderLab(R) {
    const cur = plan.currency, p = R.p;
    const when = $("#lab-when"); when.max = String(plan.years); if (+when.value > plan.years) when.value = String(Math.max(1, Math.ceil(plan.years / 2)));
    const drop = +$("#lab-drop").value / 100, y = +when.value, pause = +$("#lab-pause").value, extra = +$("#lab-extra").value / 100;
    $("#o-drop").textContent = `${pct(drop)}`; $("#o-when").textContent = `año ${y}`;
    $("#o-pause").textContent = pause ? `${pause} meses` : "nada (sigues comprando)"; $("#o-extra").textContent = `+${pct(extra)} de tu ingreso`;
    const month = (y - 1) * 12 + 6;
    const scen = { ...p, savingsRate: Math.min(1, p.savingsRate + extra), shock: drop > 0 ? { month, drop } : null, pauseFrom: pause ? month + 1 : null, pauseMonths: pause };
    const base = R.det, sc = Sim.simulate(R.assets, scen);
    const keep = Sim.simulate(R.assets, { ...p, shock: drop > 0 ? { month, drop } : null });
    const panic = Sim.simulate(R.assets, { ...p, shock: drop > 0 ? { month, drop } : null, pauseFrom: month + 1, pauseMonths: Math.max(pause, 12) });
    const diff = sc.afterTax - base.afterTax;
    $("#lab-tiles").innerHTML = [
      ["Con tu plan", money(base.afterTax, cur), "sin sorpresas"],
      ["Con este escenario", money(sc.afterTax, cur), `metiste ${money(sc.contributed, cur)}`],
      ["Diferencia", `<span class="${diff >= 0 ? "pos" : "neg"}">${diff >= 0 ? "+" : ""}${money(diff, cur)}</span>`, `${diff >= 0 ? "+" : ""}${pct(diff / (base.afterTax || 1), 1)}`],
    ].map(([k, v, d]) => `<div class="card tile"><div class="k"><i></i>${k}</div><div class="v">${v}</div><div class="d">${d}</div></div>`).join("");
    const txt = cssVar("--text-2"), grid = "rgba(255,255,255,0.06)";
    draw("chart-lab", {
      type: "line",
      data: {
        labels: base.yearly.map(r => r.year === 0 ? "Hoy" : `Año ${r.year}`),
        datasets: [
          { label: "Tu plan", data: base.yearly.map(r => r.afterTaxLocal), borderColor: cssVar("--series-1"), backgroundColor: cssVar("--series-1"), borderWidth: 2.5, pointRadius: 2, tension: 0.25 },
          { label: "Escenario", data: sc.yearly.map(r => r.afterTaxLocal), borderColor: cssVar("--series-2"), backgroundColor: cssVar("--series-2"), borderWidth: 2.5, pointRadius: 2, tension: 0.25 },
          { label: "Lo que metes (escenario)", data: sc.yearly.map(r => r.contribLocal), borderColor: txt, backgroundColor: txt, borderDash: [5, 5], borderWidth: 1.5, pointRadius: 0 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 300 }, interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { color: txt, usePointStyle: true, boxWidth: 8 } }, tooltip: { backgroundColor: "rgba(10,15,31,.95)", callbacks: { label: c => ` ${c.dataset.label}: ${money(c.parsed.y, cur)}` } } },
        scales: { x: { ticks: { color: txt }, grid: { display: false } }, y: { ticks: { color: txt, callback: v => shortMoney(v, cur) }, grid: { color: grid }, border: { display: false } } },
      },
    });
    const panicCost = keep.afterTax - panic.afterTax;
    $("#lab-lesson").innerHTML = drop > 0 ? `<h2>💡 La lección</h2>
      <p>Si llega una caída del ${pct(drop)} en el año ${y} y <b>sigues comprando</b>, terminarías con ${money(keep.afterTax, cur)}.</p>
      <p>Si te asustas y paras ${Math.max(pause, 12)} meses, terminarías con ${money(panic.afterTax, cur)}. <b>El miedo te costaría ${money(panicCost, cur)}</b>, y eso suponiendo que el mercado no rebota más rápido de lo normal.</p>
      <p>En una caída compras las mismas empresas más baratas. Buffett lo dice así: <i>«sé temeroso cuando otros son codiciosos y codicioso cuando otros son temerosos»</i>.</p>`
      : `<h2>💡 La lección</h2><p>Sube el control de la crisis para ver qué pasaría y cuánto te costaría entrar en pánico.</p>`;
  }

  // ---------------------------------------------------------------- resumen para la declaración
  function renderTax(pf) {
    const sel = $("#tax-year"), tx = pf.tx, cur = plan.currency;
    const nowY = new Date().getFullYear();
    const years = [...new Set([...tx.map(t => +t.date.slice(0, 4)), nowY])].filter(Boolean).sort((a, b) => b - a);
    const prev = +sel.value;
    sel.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join("");
    sel.value = String(years.includes(prev) ? prev : years.includes(nowY - 1) && new Date().getMonth() < 6 ? nowY - 1 : years[0]);
    const Y = +sel.value, trmInp = $("#tax-trm");
    if (!trmInp.dataset.touched) trmInp.value = Math.round(simParams().fx0 * 100) / 100;
    const trm = parseFloat(trmInp.value) || simParams().fx0;
    const cut = `${Y}-12-31`, map = new Map();
    for (const t of tx) {
      if (t.date > cut) continue;
      const r = map.get(t.ticker) || { ticker: t.ticker, shares: 0, cost: 0, approx: false };
      r.shares += t.shares; r.cost += (t.shares * t.price + (t.fee || 0)) * (t.fx || simParams().fx0); if (!t.fx) r.approx = true;
      map.set(t.ticker, r);
    }
    const rows = [...map.values()].map(r => {
      const s = DATA.series?.[r.ticker] || [], pt = s.find(x => x[0] === `${Y}-12`);
      let price, flag = "";
      const yearOpen = today() < `${Y}-12-31`;
      if (pt && !yearOpen) { price = pt[2] ?? pt[1]; if (pt[2] == null) flag = "≈"; }
      else { price = priceOf(r.ticker) ?? 0; flag = "hoy"; }
      return { ...r, price, flag, usd: r.shares * price };
    });
    const tU = rows.reduce((s, r) => s + r.usd, 0), tC = rows.reduce((s, r) => s + r.cost, 0);
    $("#tax-box").innerHTML = rows.length ? `<div class="scroll-x"><table class="tbl-mini" id="tax-tbl">
      <thead><tr><th>Acción</th><th>Acciones</th><th>Precio 31-dic (US$)</th><th>Valor US$</th><th>Valor ${cur}</th><th>Costo fiscal ${cur}</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td><b>${esc(r.ticker)}</b></td><td>${num(r.shares, 6)}</td><td>${usd(r.price)}${r.flag ? ` <small class="muted">${r.flag}</small>` : ""}</td><td>${usd(r.usd)}</td><td>${money(r.usd * trm, cur)}</td><td>${money(r.cost, cur)}${r.approx ? " <small class='muted'>≈</small>" : ""}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td>Total</td><td></td><td></td><td>${usd(tU)}</td><td>${money(tU * trm, cur)}</td><td>${money(tC, cur)}</td></tr></tfoot></table></div>
      <p class="note">«hoy» = todavía no hay cierre de diciembre ${Y}, así que se usa el precio actual. «≈» = valor aproximado (precio ajustado o compra sin dólar registrado).</p>`
      : `<div class="empty">No hay compras hasta el 31 de diciembre de ${Y}.</div>`;
  }

  // ---------------------------------------------------------------- eventos
  let tmr = null;
  $("#plan").addEventListener("input", e => {
    if (e.target.name === "currency") return;
    plan = readForm(); save(LS_PLAN, plan); syncOuts();
    if (["years", "startMonth"].includes(e.target.name)) renderWdList();
    $("#budget-local").dataset.touched = "";
    clearTimeout(tmr); tmr = setTimeout(render, 150);
  });
  $("#currency").addEventListener("change", e => {
    const next = e.target.value, ratio = rateFor(next) / rateFor(plan.currency);
    plan = readForm();
    ["monthly", "income", "initial", "goal"].forEach(k => { plan[k] = Math.round(plan[k] * ratio * 100) / 100; });
    plan.withdrawals = (plan.withdrawals || []).map(w => ({ ...w, a: Math.round(w.a * ratio * 100) / 100 }));
    plan.currency = next; plan.fx0 = next === "USD" ? 1 : rateFor(next);
    save(LS_PLAN, plan); writeForm(); renderWdList(); render();
  });
  $("#wd-add").addEventListener("click", () => {
    const months = Math.round(plan.years * 12), d = monthDate(Math.min(months, Math.max(1, Math.round(months / 2))));
    plan.withdrawals = [...(plan.withdrawals || []), { id: "w" + Date.now().toString(36) + (wdSeq++), d: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, a: Math.round(monthlyLocal() * 12) || 1000000, n: "" }];
    save(LS_PLAN, plan); renderWdList(); render();
  });
  $("#wd-list").addEventListener("input", e => {
    const row = e.target.closest(".wd-row"), k = e.target.dataset.k; if (!row || !k) return;
    e.stopPropagation();
    const w = plan.withdrawals.find(x => x.id === row.dataset.id); if (!w) return;
    w[k] = k === "a" ? Math.max(0, parseFloat(e.target.value) || 0) : e.target.value.slice(0, 40);
    save(LS_PLAN, plan); clearTimeout(tmr); tmr = setTimeout(render, 250);
  });
  $("#wd-list").addEventListener("click", e => {
    const b = e.target.closest("[data-del]"); if (!b) return;
    plan.withdrawals = plan.withdrawals.filter(x => x.id !== b.dataset.del);
    save(LS_PLAN, plan); renderWdList(); render();
  });
  $("#broker-box").addEventListener("click", e => {
    const b = e.target.closest("[data-broker]"); if (!b) return;
    plan.broker = b.dataset.broker; save(LS_PLAN, plan); syncOuts();
    $("#budget-local").dataset.touched = "";
    render();
    if (plan.broker === "custom") { const d = $("#plan details.adv"); d.open = true; d.scrollIntoView({ behavior: "smooth" }); }
  });
  $$(".seg button").forEach(b => b.addEventListener("click", () => {
    $$(".seg button").forEach(x => x.classList.toggle("on", x === b)); units = b.dataset.units; render();
  }));
  $("#budget-local").addEventListener("input", e => { e.target.dataset.touched = "1"; clearTimeout(tmr); tmr = setTimeout(render, 150); });
  $("#btn-bought").addEventListener("click", () => {
    if (!lastOrders.length) return;
    const tx = load(LS_TX, []), d = today(), batch = "b" + Date.now().toString(36), fx = simParams().fx0;
    lastOrders.forEach(o => tx.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: d, ticker: o.ticker, shares: +o.shares.toFixed(6), price: +o.price.toFixed(4), fee: +o.feeUsd.toFixed(2), fx: +fx.toFixed(4), batch }));
    save(LS_TX, tx);
    const note = $("#buy-note").value.trim();
    if (note || buyMood) { const log = load(LS_LOG, []); log.push({ id: uid(), kind: "buy", batch, date: new Date().toISOString(), mood: buyMood, text: note.slice(0, 600) }); save(LS_LOG, log); }
    $("#buy-note").value = ""; buyMood = null; moodChips($("#buy-moods"), null, m => { buyMood = m; });
    $("#bought-toast").hidden = false; setTimeout(() => { $("#bought-toast").hidden = true; }, 3000);
    $("#budget-local").dataset.touched = ""; render();
  });
  $("#tx-form").addEventListener("submit", e => {
    e.preventDefault();
    const f = new FormData(e.target), tx = load(LS_TX, []);
    tx.push({ id: Date.now().toString(36), date: f.get("date"), ticker: String(f.get("ticker")).trim().toUpperCase().replace(/[./]/g, "-").slice(0, 12), shares: +f.get("shares") || 0, price: +f.get("price") || 0, fee: +f.get("fee") || 0, fx: plan.currency === "USD" ? 1 : null, batch: "m" + String(f.get("date")) });
    tx.sort((a, b) => a.date.localeCompare(b.date));
    save(LS_TX, tx); e.target.reset(); render();
  });
  $("#tx-list").addEventListener("click", e => {
    const b = e.target.closest("[data-del]");
    if (!b || !confirm("¿Borrar esta compra del historial?")) return;
    save(LS_TX, load(LS_TX, []).filter(t => t.id !== b.dataset.del)); render();
  });
  $("#btn-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ app: "frente-buffett", version: 1, exported: new Date().toISOString(), plan, tx: load(LS_TX, []), log: load(LS_LOG, []) }, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `frente-buffett-respaldo-${today()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#file-import").addEventListener("change", async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      if (j.app !== "frente-buffett" || !Array.isArray(j.tx)) throw new Error("formato");
      const clean = j.tx.filter(t => t && typeof t.ticker === "string" && isFinite(t.shares) && isFinite(t.price)).map(t => ({ id: String(t.id || Math.random().toString(36).slice(2)), date: String(t.date || "").slice(0, 10), ticker: t.ticker.toUpperCase().slice(0, 12), shares: +t.shares, price: +t.price, fee: +t.fee || 0, fx: isFinite(t.fx) && t.fx > 0 ? +t.fx : null, batch: t.batch ? String(t.batch).slice(0, 30) : null }));
      if (!confirm(`Se cargarán ${clean.length} compras, tu bitácora y tu plan, y se reemplazará lo que tienes en este dispositivo. ¿Continuar?`)) return;
      save(LS_TX, clean);
      if (Array.isArray(j.log)) save(LS_LOG, j.log.filter(e => e && typeof e === "object").map(e => ({ id: String(e.id || uid()), kind: e.kind === "buy" ? "buy" : "note", batch: e.batch ? String(e.batch).slice(0, 30) : null, date: String(e.date || "").slice(0, 30), mood: MOODS.some(m => m[0] === e.mood) ? e.mood : null, text: String(e.text || "").slice(0, 1200) })));
      if (j.plan && typeof j.plan === "object") { plan = sanitizePlan(j.plan); save(LS_PLAN, plan); writeForm(); }
      render();
    } catch { alert("Ese archivo no parece un respaldo válido de Frente Buffett."); }
    e.target.value = "";
  });
  $("#btn-note").addEventListener("click", () => {
    const text = $("#note-text").value.trim();
    if (!text) { $("#note-text").focus(); return; }
    const log = load(LS_LOG, []); log.push({ id: uid(), kind: "note", date: new Date().toISOString(), mood: noteMood, text: text.slice(0, 1200) }); save(LS_LOG, log);
    $("#note-text").value = ""; noteMood = null; moodChips($("#note-moods"), null, m => { noteMood = m; }); render();
  });
  $("#timeline").addEventListener("click", e => {
    const b = e.target.closest("[data-del-log]"); if (!b || !confirm("¿Borrar esta nota?")) return;
    save(LS_LOG, load(LS_LOG, []).filter(x => x.id !== b.dataset.delLog)); render();
  });
  $("#log-filter").addEventListener("change", render);
  $("#alerts").addEventListener("click", e => {
    const b = e.target.closest("[data-dismiss]"); if (!b) return;
    const d = load(LS_DISMISS, []); d.push(b.dataset.dismiss); save(LS_DISMISS, d.slice(-200));
    if (b.dataset.dismiss.startsWith("f-")) { const seen = load(LS_SEEN, {}); seen.filing = b.dataset.dismiss.slice(2); save(LS_SEEN, seen); }
    render();
  });
  ["#lab-drop", "#lab-when", "#lab-pause", "#lab-extra"].forEach(id => $(id).addEventListener("input", render));
  $("#tax-year").addEventListener("change", render);
  $("#tax-trm").addEventListener("input", e => { e.target.dataset.touched = "1"; clearTimeout(tmr); tmr = setTimeout(render, 200); });
  $("#btn-tax-csv").addEventListener("click", () => {
    const t = $("#tax-tbl"); if (!t) return;
    const csv = $$("tr", t).map(tr => $$("th,td", tr).map(c => '"' + c.textContent.trim().replace(/"/g, '""') + '"').join(";")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `declaracion-${$("#tax-year").value}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#btn-share").addEventListener("click", async () => {
    const url = location.origin + location.pathname + "?p=" + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(plan))))) + "#inicio";
    try { await navigator.clipboard.writeText(url); $("#btn-share").textContent = "¡Enlace copiado!"; }
    catch { prompt("Copia este enlace:", url); }
    setTimeout(() => { $("#btn-share").textContent = "Copiar enlace de mi plan"; }, 2200);
  });
  $("#btn-reset").addEventListener("click", () => {
    if (!confirm("¿Volver el plan a los valores iniciales? (Tu cartera no se borra)")) return;
    plan = { ...DEFAULT_PLAN, withdrawals: [], fx0: rateFor("COP") }; save(LS_PLAN, plan); writeForm(); renderWdList(); render();
  });

  function sanitizePlan(o) {
    const out = { ...DEFAULT_PLAN };
    for (const k of Object.keys(DEFAULT_PLAN)) {
      if (!(k in o)) continue;
      if (k === "withdrawals") continue;
      out[k] = NUMERIC.includes(k) ? (parseFloat(o[k]) || 0) : k === "rebalance" ? !!o[k] : String(o[k]).slice(0, 60);
    }
    if (!["top5", "top10", "brk", "all"].includes(out.strategy)) out.strategy = "brk";
    if (!BROKER_KEYS.includes(out.broker)) out.broker = "auto";
    out.withdrawals = (Array.isArray(o.withdrawals) ? o.withdrawals : []).slice(0, 24).map((w, i) => ({
      id: String(w.id || "w" + i).slice(0, 20), d: /^\d{4}-\d{2}$/.test(w.d) ? w.d : "", a: Math.max(0, parseFloat(w.a) || 0), n: String(w.n || "").slice(0, 40) }));
    if (!["fixed", "pct"].includes(out.contribMode)) out.contribMode = "fixed";
    if (![1, 3, 6].includes(+out.everyMonths)) out.everyMonths = 1;
    out.years = Math.min(30, Math.max(1, Math.round(out.years)));
    return out;
  }

  // ---------------------------------------------------------------- arranque
  async function boot() {
    try {
      const r = await fetch("data/portfolio.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) throw new Error();
      DATA = await r.json();
    } catch {
      $("#data-chip").textContent = "Sin datos todavía";
      $("#hero-v").textContent = "Preparando datos…";
      $("#hero-s").textContent = "La primera actualización automática todavía no ha terminado. Vuelve en unos minutos.";
      return;
    }
    const codes = ["USD", ...Object.keys(DATA.fx?.rates || {})];
    $("#currency").innerHTML = codes.map(c => `<option value="${c}">${c}</option>`).join("");
    let fromUrl = null;
    try { const q = new URLSearchParams(location.search).get("p"); if (q) fromUrl = JSON.parse(decodeURIComponent(escape(atob(q)))); } catch { /* enlace inválido */ }
    plan = sanitizePlan(fromUrl || load(LS_PLAN, {}) || {});
    if (!codes.includes(plan.currency)) plan.currency = codes.includes("COP") ? "COP" : "USD";
    if (!plan.fx0) plan.fx0 = rateFor(plan.currency);
    save(LS_PLAN, plan);
    writeForm(); renderWdList();
    const upd = new Date(DATA.updated_at);
    $("#data-chip").innerHTML = `Datos al <b>${upd.toLocaleDateString("es-CO", { day: "numeric", month: "short" })}</b> · ${upd.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })}<br>Dólar: <b>${money(rateFor("COP"), "COP")}</b>`;
    $("#sources").innerHTML = (DATA.sources || []).map(s => `<li>${esc(s)}</li>`).join("");
    $("#ticker-list").innerHTML = [...new Set([...DATA.holdings.map(h => h.ticker).filter(Boolean), "BRK-B"])].map(t => `<option value="${esc(t)}">`).join("");
    if (!load("fb.welcome.v1", false)) $("#welcome").hidden = false;
    $("#welcome-x").addEventListener("click", () => { save("fb.welcome.v1", true); $("#welcome").hidden = true; });
    $$('a[href="#ayuda"]').forEach(a => a.addEventListener("click", () => { save("fb.welcome.v1", true); $("#welcome").hidden = true; }));
    moodChips($("#buy-moods"), null, m => { buyMood = m; });
    moodChips($("#note-moods"), null, m => { noteMood = m; });
    route();
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  boot();
})();
