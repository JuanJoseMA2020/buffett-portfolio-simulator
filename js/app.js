(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const LS_PLAN = "fb.plan.v2", LS_TX = "fb.tx.v1";
  const nextMonth = () => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d.toISOString().slice(0, 7); };
  const DEFAULT_PLAN = {
    currency: "COP", income: 5000000, savingsPct: 20, years: 8, initial: 0, goal: 0,
    strategy: "top5", everyMonths: 3, payday: 30, startMonth: nextMonth(),
    incomeGrowth: 5, inflation: 5, devaluation: 3, fx0: null, alpha: 50, anchor: 8,
    wireFee: 25, fxSpread: 1.5, minFee: 0.35, withholding: 30, cgt: 15, rebalance: false,
  };
  const NUMERIC = ["income", "savingsPct", "years", "initial", "goal", "everyMonths", "payday", "incomeGrowth", "inflation", "devaluation", "fx0", "alpha", "anchor", "wireFee", "fxSpread", "minFee", "withholding", "cgt"];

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
  const fmtDate = d => d.toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" });
  const today = () => new Date().toISOString().slice(0, 10);

  // ---------------------------------------------------------------- navegación
  const VIEWS = ["inicio", "comprar", "cartera", "buffett", "plan", "guia"];
  function route() {
    const v = (location.hash.replace("#", "") || "inicio").split("?")[0];
    const view = VIEWS.includes(v) ? v : "inicio";
    VIEWS.forEach(x => { $("#view-" + x).hidden = x !== view; });
    $$(".nav a").forEach(a => a.classList.toggle("on", a.dataset.view === view));
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    render();
  }
  window.addEventListener("hashchange", route);

  // ---------------------------------------------------------------- plan
  const rateFor = cur => cur === "USD" ? 1 : (DATA?.fx?.rates?.[cur] || 1);
  function simParams() {
    const P = plan, isUsd = P.currency === "USD";
    return {
      income: P.income, savingsRate: P.savingsPct / 100, years: P.years, initial: P.initial, goal: P.goal,
      everyMonths: P.everyMonths, incomeGrowth: P.incomeGrowth / 100, inflation: P.inflation / 100,
      devaluation: isUsd ? 0 : P.devaluation / 100, fx0: isUsd ? 1 : (P.fx0 || rateFor(P.currency)),
      alpha: P.alpha / 100, anchor: P.anchor / 100, wireFee: P.wireFee, fxSpread: isUsd ? 0 : P.fxSpread / 100,
      minFee: P.minFee, perShare: 0.0035, maxFeePct: 0.01, withholding: P.withholding / 100, cgt: P.cgt / 100,
      rebalance: !!P.rebalance,
    };
  }
  function writeForm() {
    const f = $("#plan");
    for (const [k, v] of Object.entries(plan)) {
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
      if (!cur) byName.set(key, { ticker: h.ticker, name: title(h.issuer), value: h.value_usd, weight: h.weight, market: h.market, change: h.change, change_pct: h.change_pct, also: [] });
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
      return { ...r, price: px, value: r.shares * px, name: title(name) };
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
  }

  function renderHome(R) {
    const { p, det, mc, alt, altKey } = R, cur = plan.currency, last = mc.bands.at(-1);
    $("#hero-k").textContent = `En ${plan.years} ${plan.years === 1 ? "año" : "años"}, comprando ${STRAT_NAME[plan.strategy]}, podrías tener`;
    $("#hero-v").textContent = money(det.afterTax, cur);
    $("#hero-s").innerHTML = `Eso equivale a <b>${money(det.afterTaxReal, cur)}</b> en plata de hoy. Ya le restamos comisiones, giros e impuestos.`;
    $("#hero-range").innerHTML = `
      <div><span>Si le va mal</span><b>${money(last.p10, cur)}</b></div>
      <div><span>Lo más probable</span><b>${money(last.p50, cur)}</b></div>
      <div><span>Si le va bien</span><b>${money(last.p90, cur)}</b></div>`;

    const pf = portfolio();
    const fx = p.fx0;
    const gain = det.afterTax - det.contributed;
    const tiles = [
      ["Ahorras cada mes", money(plan.income * plan.savingsPct / 100, cur), `${plan.savingsPct} % de tu ingreso`],
      ["Vas a meter en total", money(det.contributed, cur), `en ${plan.years} años`],
      ["Ganancia estimada", money(gain, cur), `×${num(det.afterTax / (det.contributed || 1), 2)} lo que metes`],
      ["Tu cartera hoy", pf.rows.length ? money(pf.value * fx, cur) : "—", pf.rows.length ? `${pf.value >= pf.cost ? "+" : ""}${pct(pf.value / (pf.cost || 1) - 1, 1)} · ${usd(pf.value)}` : "Registra tu primera compra"],
    ];
    if (plan.goal > 0) tiles.push(["Probabilidad de llegar a tu meta", pct(mc.probGoal), `meta ${money(plan.goal, cur)}`]);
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
    const budgetLocal = plan.income * plan.savingsPct / 100 * plan.everyMonths;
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
      ["Giros internacionales", c.wire * avgFx],
      ["Diferencia en el cambio del banco", c.spread * avgFx],
      ["Impuesto de EE. UU. a dividendos", c.dividendTax * avgFx],
      ["Impuesto al vender (ganancia ocasional)", det.saleTax],
    ];
    const tot = items.reduce((s, x) => s + x[1], 0), max = Math.max(...items.map(x => x[1])) || 1;
    $("#costs-card").innerHTML = `
      <h2>A dónde se va tu plata en costos</h2>
      <p class="muted" style="margin:0 0 8px">Estimado para los ${plan.years} años, comprando ${plan.everyMonths === 1 ? "cada mes" : `cada ${plan.everyMonths} meses`}.</p>
      <div class="rows">${items.map(([k, v]) => `<div class="row" style="flex-direction:column;align-items:stretch;gap:0"><div style="display:flex;justify-content:space-between"><span>${k}</span><span class="r">${money(v, cur)}</span></div><div class="bar"><span style="width:${(v / max * 100).toFixed(1)}%"></span></div></div>`).join("")}
        <div class="row total"><span>Total</span><span class="r">${money(tot, cur)} <span class="muted">(${pct(tot / (det.contributed || 1), 1)} de lo que metes)</span></span></div>
      </div>
      ${plan.everyMonths === 1 ? `<p class="note">💡 Comprando cada 3 meses pagarías 3 veces menos en giros.</p>` : ""}`;

    // año a año
    $("#history-card").innerHTML = `
      <h2>Año por año</h2>
      <div class="rows">${det.yearly.filter(r => r.year > 0).map(r => `<div class="row"><span>Año ${r.year}<br><small class="muted">metiste ${money(r.contribLocal, cur)}</small></span><span class="r">${money(r.afterTaxLocal, cur)}</span></div>`).join("")}</div>
      <p class="note">Dividendos al final: ≈ ${money(det.dividendsYearEndLocal, cur)} al año (después del 30 %), y se reinvierten.</p>`;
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
    if (!inp.dataset.touched) inp.value = Math.round(plan.income * plan.savingsPct / 100 * plan.everyMonths + (pf.tx.length ? 0 : plan.initial));
    const local = parseFloat(inp.value) || 0;
    const tr = Sim.transferNet(local, p.fx0, p);
    const isUsd = plan.currency === "USD";
    $("#budget-note").innerHTML = isUsd
      ? `Llegarán ≈ <b>${usd(tr.usd)}</b> después del costo del giro (${usd(tr.wire)}).`
      : `Al dólar de hoy (${money(p.fx0, cur)}) llegarán ≈ <b>${usd(tr.usd)}</b>, después del giro (≈ ${usd(tr.wire)}) y la diferencia del banco en el cambio (≈ ${usd(tr.spread)}).`;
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
        <div class="sb">≈ ${num(o.shares, 4)} acciones a ${usd(o.price)}</div>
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
  }

  // ---------------------------------------------------------------- buffett
  function renderBuffett(R) {
    const f = DATA.filing, uni = universe(), mine = new Set(R.assets.map(a => a.ticker));
    const [y, m, d] = f.report_date.split("-").map(Number);
    $("#brk-intro").innerHTML = `Según su último reporte oficial a la SEC (trimestre que terminó el <b>${fmtDate(new Date(y, m - 1, d))}</b>), Berkshire tiene <b>${usd(DATA.total_value_usd / 1e9, 0)} mil millones</b> en acciones de EE. UU. Las tarjetas marcadas en azul son las que estás comprando. <a href="${esc(f.url)}" target="_blank" rel="noopener">Ver el reporte original</a>.`;
    const badge = (c, cp) => c === "AUMENTÓ" ? `<span class="badge up">▲ Compró más${cp ? " " + pct(cp) : ""}</span>` : c === "REDUJO" ? `<span class="badge down">▼ Vendió parte${cp ? " " + pct(Math.abs(cp)) : ""}</span>` : c === "NUEVA" ? `<span class="badge new">★ Nueva</span>` : `<span class="badge">= Sin cambios</span>`;
    const cards = uni.map((a, i) => {
      const mk = a.market;
      return `<article class="card brk ${mine.has(a.ticker) ? "mine" : ""}">
        <div class="tk">${esc(a.ticker)}</div>
        <div><div class="rk">#${i + 1}${a.also.length ? " · también " + a.also.map(esc).join(", ") : ""}</div><div class="nm"><b>${esc(a.name)}</b></div>${badge(a.change, a.change_pct)}</div>
        <div class="pc">${pct(a.weight, 1)}</div>
        <div class="meta"><span>Precio ${usd(mk.price)}</span><span>Creció ${mk.cagr_10y != null ? pct(mk.cagr_10y, 1) : mk.cagr_5y != null ? pct(mk.cagr_5y, 1) : "—"} al año${mk.cagr_10y != null ? " (10 años)" : mk.cagr_5y != null ? " (5 años)" : ""}</span><span>Dividendo ${pct(mk.div_yield, 1)}</span></div>
      </article>`;
    });
    const off = DATA.holdings.filter(h => !h.ticker || !h.market);
    if (off.length) cards.push(`<article class="card brk"><div class="nm" style="grid-column:1/-1"><b>No disponibles para comprar aquí</b><p class="muted" style="margin:6px 0 0">${off.map(h => `${esc(title(h.issuer))} (${pct(h.weight, 1)})`).join(", ")}: no cotizan en una bolsa de EE. UU. o no tenemos su precio.</p></div></article>`);
    $("#brk-list").innerHTML = cards.join("");
  }

  // ---------------------------------------------------------------- eventos
  let tmr = null;
  $("#plan").addEventListener("input", e => {
    if (e.target.name === "currency") return;
    plan = readForm(); save(LS_PLAN, plan); syncOuts();
    $("#budget-local").dataset.touched = "";
    clearTimeout(tmr); tmr = setTimeout(render, 150);
  });
  $("#currency").addEventListener("change", e => {
    const next = e.target.value, ratio = rateFor(next) / rateFor(plan.currency);
    plan = readForm();
    ["income", "initial", "goal"].forEach(k => { plan[k] = Math.round(plan[k] * ratio * 100) / 100; });
    plan.currency = next; plan.fx0 = next === "USD" ? 1 : rateFor(next);
    save(LS_PLAN, plan); writeForm(); render();
  });
  $$(".seg button").forEach(b => b.addEventListener("click", () => {
    $$(".seg button").forEach(x => x.classList.toggle("on", x === b)); units = b.dataset.units; render();
  }));
  $("#budget-local").addEventListener("input", e => { e.target.dataset.touched = "1"; clearTimeout(tmr); tmr = setTimeout(render, 150); });
  $("#btn-bought").addEventListener("click", () => {
    if (!lastOrders.length) return;
    const tx = load(LS_TX, []), d = today();
    lastOrders.forEach(o => tx.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: d, ticker: o.ticker, shares: +o.shares.toFixed(6), price: +o.price.toFixed(4), fee: +o.feeUsd.toFixed(2) }));
    save(LS_TX, tx);
    $("#bought-toast").hidden = false; setTimeout(() => { $("#bought-toast").hidden = true; }, 3000);
    $("#budget-local").dataset.touched = ""; render();
  });
  $("#tx-form").addEventListener("submit", e => {
    e.preventDefault();
    const f = new FormData(e.target), tx = load(LS_TX, []);
    tx.push({ id: Date.now().toString(36), date: f.get("date"), ticker: String(f.get("ticker")).trim().toUpperCase().replace(/[./]/g, "-").slice(0, 12), shares: +f.get("shares") || 0, price: +f.get("price") || 0, fee: +f.get("fee") || 0 });
    tx.sort((a, b) => a.date.localeCompare(b.date));
    save(LS_TX, tx); e.target.reset(); render();
  });
  $("#tx-list").addEventListener("click", e => {
    const b = e.target.closest("[data-del]");
    if (!b || !confirm("¿Borrar esta compra del historial?")) return;
    save(LS_TX, load(LS_TX, []).filter(t => t.id !== b.dataset.del)); render();
  });
  $("#btn-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ app: "frente-buffett", version: 1, exported: new Date().toISOString(), plan, tx: load(LS_TX, []) }, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `frente-buffett-respaldo-${today()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#file-import").addEventListener("change", async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      if (j.app !== "frente-buffett" || !Array.isArray(j.tx)) throw new Error("formato");
      const clean = j.tx.filter(t => t && typeof t.ticker === "string" && isFinite(t.shares) && isFinite(t.price)).map(t => ({ id: String(t.id || Math.random().toString(36).slice(2)), date: String(t.date || "").slice(0, 10), ticker: t.ticker.toUpperCase().slice(0, 12), shares: +t.shares, price: +t.price, fee: +t.fee || 0 }));
      if (!confirm(`Se cargarán ${clean.length} compras y tu plan, y se reemplazará lo que tienes en este dispositivo. ¿Continuar?`)) return;
      save(LS_TX, clean);
      if (j.plan && typeof j.plan === "object") { plan = sanitizePlan(j.plan); save(LS_PLAN, plan); writeForm(); }
      render();
    } catch { alert("Ese archivo no parece un respaldo válido de Frente Buffett."); }
    e.target.value = "";
  });
  $("#btn-share").addEventListener("click", async () => {
    const url = location.origin + location.pathname + "?p=" + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(plan))))) + "#inicio";
    try { await navigator.clipboard.writeText(url); $("#btn-share").textContent = "¡Enlace copiado!"; }
    catch { prompt("Copia este enlace:", url); }
    setTimeout(() => { $("#btn-share").textContent = "Copiar enlace de mi plan"; }, 2200);
  });
  $("#btn-reset").addEventListener("click", () => {
    if (!confirm("¿Volver el plan a los valores iniciales? (Tu cartera no se borra)")) return;
    plan = { ...DEFAULT_PLAN, fx0: rateFor("COP") }; save(LS_PLAN, plan); writeForm(); render();
  });

  function sanitizePlan(o) {
    const out = { ...DEFAULT_PLAN };
    for (const k of Object.keys(DEFAULT_PLAN)) {
      if (!(k in o)) continue;
      out[k] = NUMERIC.includes(k) ? (parseFloat(o[k]) || 0) : k === "rebalance" ? !!o[k] : String(o[k]);
    }
    if (!["top5", "top10", "brk", "all"].includes(out.strategy)) out.strategy = "top5";
    if (![1, 3, 6].includes(+out.everyMonths)) out.everyMonths = 3;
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
    writeForm();
    const upd = new Date(DATA.updated_at);
    $("#data-chip").innerHTML = `Datos al <b>${upd.toLocaleDateString("es-CO", { day: "numeric", month: "short" })}</b> · ${upd.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })}<br>Dólar: <b>${money(rateFor("COP"), "COP")}</b>`;
    $("#sources").innerHTML = (DATA.sources || []).map(s => `<li>${esc(s)}</li>`).join("");
    $("#ticker-list").innerHTML = [...new Set([...DATA.holdings.map(h => h.ticker).filter(Boolean), "BRK-B"])].map(t => `<option value="${esc(t)}">`).join("");
    route();
  }
  boot();
})();
