(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const LS_MINE = "bsim.mine.v1", LS_W = "bsim.customWeights.v1", LS_P = "bsim.params.v1";
  const PCT_FIELDS = ["savingsRate", "incomeGrowth", "alpha", "anchor", "customReturn", "buyFee", "annualCost", "withholding", "inflation", "devaluation"];
  const form = $("#params");
  const DEFAULTS = Object.fromEntries(new FormData(form).entries());
  $$("input[type=checkbox]", form).forEach(c => { DEFAULTS[c.name] = c.checked; });

  let DATA = null, units = "nominal", charts = {}, lastCurrency = null, lastResult = null;

  // ------------------------------------------------------------------ utilidades
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cssVar = n => getComputedStyle($(".viz-root")).getPropertyValue(n).trim();
  function money(v, cur, digits) {
    if (v == null || !isFinite(v)) return "—";
    const d = digits ?? (Math.abs(v) >= 1000 || cur === "COP" || cur === "CLP" ? 0 : 2);
    try { return new Intl.NumberFormat("es-CO", { style: "currency", currency: cur, maximumFractionDigits: d, minimumFractionDigits: d }).format(v); }
    catch { return v.toFixed(d) + " " + cur; }
  }
  const usd = (v, d) => money(v, "USD", d);
  const pct = (v, d = 1) => (v == null || !isFinite(v)) ? "—" : (v * 100).toLocaleString("es-CO", { minimumFractionDigits: d, maximumFractionDigits: d }) + " %";
  const num = (v, d = 0) => (v == null || !isFinite(v)) ? "—" : v.toLocaleString("es-CO", { maximumFractionDigits: d, minimumFractionDigits: 0 });
  const signCls = v => v > 0 ? "pos" : v < 0 ? "neg" : "";
  const load = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* modo privado */ } };

  // ------------------------------------------------------------------ tema
  const savedTheme = load("bsim.theme", null);
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  $("#theme-toggle").addEventListener("click", () => {
    const dark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "light" : "dark";
    save("bsim.theme", document.documentElement.dataset.theme);
    render();
  });

  // ------------------------------------------------------------------ parámetros
  function readParams() {
    const fd = new FormData(form);
    const p = {};
    for (const [k, v] of fd.entries()) p[k] = v;
    $$("input[type=checkbox]", form).forEach(c => { p[c.name] = c.checked; });
    for (const k of ["income", "initial", "goal", "years", "topN", "fx0", "nSims", "seed", ...PCT_FIELDS]) p[k] = parseFloat(p[k]) || 0;
    PCT_FIELDS.forEach(k => { p[k] /= 100; });
    if (p.currency === "USD") { p.fx0 = 1; p.devaluation = 0; }
    if (!(p.fx0 > 0)) p.fx0 = rateFor(p.currency);
    return p;
  }
  function rateFor(cur) { return cur === "USD" ? 1 : (DATA?.fx?.rates?.[cur] || 1); }
  function writeParams(obj) {
    for (const [k, v] of Object.entries(obj)) {
      const el = form.elements[k];
      if (!el) continue;
      if (el.type === "checkbox") el.checked = v === true || v === "true" || v === "1";
      else el.value = v;
    }
  }
  function serialize() {
    const o = Object.fromEntries(new FormData(form).entries());
    $$("input[type=checkbox]", form).forEach(c => { o[c.name] = c.checked ? "1" : "0"; });
    return o;
  }
  function syncLabels() {
    const p = readParams();
    $$("output[data-for]").forEach(o => {
      const v = form.elements[o.dataset.for].value;
      o.textContent = o.dataset.for === "years" || o.dataset.for === "topN" ? v : v + " %";
    });
    $$("[data-cur]").forEach(s => { s.textContent = "(" + p.currency + ")"; });
    $$("[data-show]").forEach(el => { el.hidden = !el.dataset.show.split(" ").some(v => v === p.strategy || v === p.returnSource); });
    $$("[data-hide]").forEach(el => { el.hidden = el.dataset.hide === p.returnSource; });
    $$("[data-cur-only]").forEach(el => { el.hidden = p.currency === "USD"; });
  }

  // ------------------------------------------------------------------ universo de activos
  function universe() {
    if (!DATA) return [];
    return DATA.holdings.filter(h => h.ticker && h.market && h.market.price > 0).map(h => ({
      ticker: h.ticker, name: h.name || h.issuer, value: h.value_usd, market: h.market,
    }));
  }
  function buildAssets(p) {
    const uni = universe();
    let picked;
    if (p.strategy === "brk") {
      const m = DATA.benchmarks?.["BRK-B"];
      if (!m) return [];
      picked = [{ ticker: "BRK-B", name: "Berkshire Hathaway (clase B)", w: 1, market: m }];
    } else if (p.strategy === "custom") {
      const cw = load(LS_W, null);
      picked = uni.map(a => ({ ...a, w: cw && cw[a.ticker] != null ? cw[a.ticker] : a.value })).filter(a => a.w > 0);
    } else {
      const list = p.strategy === "replica" ? uni : uni.slice(0, Math.max(1, Math.round(p.topN)));
      picked = list.map(a => ({ ...a, w: p.strategy === "topNeq" ? 1 : a.value }));
    }
    const sum = picked.reduce((s, a) => s + a.w, 0) || 1;
    return picked.map(a => ({
      ticker: a.ticker, name: a.name, w: a.w / sum, price: a.market.price,
      y: Math.max(0, a.market.div_yield || 0), mu: Sim.expectedReturn(a.market, p), market: a.market,
    }));
  }

  // ------------------------------------------------------------------ mis activos actuales
  function priceOf(t) {
    t = (t || "").toUpperCase();
    const h = DATA?.holdings.find(x => x.ticker === t && x.market);
    if (h) return h.market.price;
    if (DATA?.benchmarks?.[t]) return DATA.benchmarks[t].price;
    const s = DATA?.series?.[t];
    return s && s.length ? null : null;
  }
  function mineRows() {
    return load(LS_MINE, []).map(r => {
      const price = r.manual > 0 ? r.manual : priceOf(r.ticker);
      const value = price != null ? price * r.qty : null;
      const cost = r.cost > 0 ? r.cost * r.qty : null;
      return { ...r, price, value, pl: value != null && cost != null ? value - cost : null, plPct: value != null && cost ? value / cost - 1 : null };
    });
  }

  // ------------------------------------------------------------------ render principal
  function render() {
    syncLabels();
    if (!DATA) return;
    const p = readParams();
    save(LS_P, serialize());
    const cur = p.currency;
    const mine = mineRows();
    const mineUsd = mine.reduce((s, r) => s + (r.value || 0), 0);
    if (p.includeMine) p.initial += mineUsd * p.fx0;

    const assets = buildAssets(p);
    const warn = [];
    const skipped = DATA.holdings.filter(h => !h.ticker || !h.market);
    if (skipped.length && p.strategy !== "brk") warn.push(`Se excluyen ${skipped.length} posiciones sin ticker o sin precio: ${skipped.map(h => esc(h.issuer)).join(", ")}. Los pesos se renormalizan.`);
    if (assets.some(a => a.market.source && a.market.source.startsWith("stooq"))) warn.push("Algunos precios vienen de Stooq (sin dividendos): su rentabilidad puede estar subestimada.");
    if (!assets.length) {
      $("#warnings").hidden = false;
      $("#warnings").innerHTML = "<p>No hay activos con datos para esta estrategia.</p>";
      return;
    }
    if (p.savingsRate * p.income <= 0 && p.initial <= 0) warn.push("Con ingreso o ahorro en cero no hay nada que invertir.");
    $("#warnings").hidden = !warn.length;
    $("#warnings").innerHTML = warn.map(w => `<p>⚠ ${w}</p>`).join("");

    const det = Sim.simulate(assets, p);
    const sigmaM = Sim.portfolioSigmaMonthly(assets, DATA.series || {});
    const mc = Sim.monteCarlo(assets, p, sigmaM, p.nSims, p.seed);
    lastResult = { p, det, mc, assets };

    renderKpis(p, det, mc, assets);
    renderGrowth(p, det, mc);
    renderAlloc(assets);
    renderBacktest(p, assets);
    renderMine(p, det);
    renderYears(p, det, mc);
    renderBrk(p);
    renderCurrent(p, mine);
  }

  function renderKpis(p, det, mc, assets) {
    const cur = p.currency, last = det.yearly[det.yearly.length - 1];
    const contributed = last.contribLocal;
    const gain = last.valueLocal - contributed;
    const muP = assets.reduce((s, a) => s + a.w * a.mu, 0);
    const yP = assets.reduce((s, a) => s + a.w * a.y, 0);
    const k = [
      ["Aporte mensual inicial", money(p.income * p.savingsRate, cur), `${pct(p.savingsRate, 0)} de ${money(p.income, cur)}`],
      ["Total aportado", money(contributed, cur), `en ${p.years} años`],
      ["Valor final (escenario base)", money(last.valueLocal, cur), `${usd(last.valueUsd)} · ×${num(last.valueLocal / (contributed || 1), 2)} lo aportado`],
      ["Valor final en dinero de hoy", money(last.realLocal, cur), `descontando ${pct(p.inflation)} de inflación`],
      ["Ganancia", money(gain, cur), `TIR anual ${pct(det.irr)} en ${cur}`],
      ["Rango Monte Carlo (P10–P90)", `${money(mc.bands.at(-1).p10, cur)} – ${money(mc.bands.at(-1).p90, cur)}`, `mediana ${money(mc.bands.at(-1).p50, cur)}`],
      ["Retorno esperado / volatilidad", `${pct(muP)} / ${pct(mc.sigmaAnnual)}`, `dividendo prom. ${pct(yP, 2)} · neto usado ${pct(mc.growth)}`],
      ["Dividendos/año al final", money(det.holdings.reduce((s, h) => s + h.divYearUsd, 0) * last.fx, cur), `netos de retención ${pct(p.withholding, 0)}`],
      p.goal > 0
        ? ["Probabilidad de llegar a la meta", pct(mc.probGoal, 0), `meta ${money(p.goal, cur)}`]
        : ["Prob. de terminar con menos de lo aportado", pct(mc.probLoss, 0), "según Monte Carlo"],
    ];
    $("#kpis").innerHTML = k.map(([a, b, c]) => `<div class="kpi"><div class="k">${a}</div><div class="v">${b}</div><div class="d">${c}</div></div>`).join("");
  }

  function baseChartOpts(cur, extra = {}) {
    const text = cssVar("--text-secondary"), grid = cssVar("--grid");
    return {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { labels: { color: text, usePointStyle: true, boxWidth: 8 } },
        tooltip: { callbacks: { label: c => `${c.dataset.label}: ${cur ? money(c.parsed.y ?? c.parsed.x, cur) : c.formattedValue}` } },
      },
      scales: {
        x: { ticks: { color: text }, grid: { display: false }, border: { color: grid } },
        y: { ticks: { color: text, callback: v => cur ? money(v, cur, 0) : v }, grid: { color: grid }, border: { display: false } },
      },
      ...extra,
    };
  }
  function draw(id, cfg) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(document.getElementById(id), cfg);
  }
  function alpha(hex, a) {
    const h = hex.replace("#", "");
    const n = parseInt(h.length === 3 ? h.split("").map(c => c + c).join("") : h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function renderGrowth(p, det, mc) {
    const cur = p.currency, real = units === "real";
    const defl = y => real ? Math.pow(1 + p.inflation, y) : 1;
    const labels = det.yearly.map(r => "Año " + r.year);
    const c1 = cssVar("--series-1"), c2 = cssVar("--series-2");
    const ys = det.yearly.map(r => r.year);
    $("#growth-note").textContent = `${real ? "Valores en pesos de hoy." : "Valores nominales."} Banda: 80 % de los escenarios Monte Carlo (P10–P90), ${p.nSims} simulaciones.`;
    draw("chart-growth", {
      type: "line",
      data: {
        labels,
        datasets: [
          { label: "P90", data: mc.bands.map((b, i) => b.p90 / defl(ys[i] ?? i)), borderWidth: 0, pointRadius: 0, fill: "+1", backgroundColor: alpha(c1, 0.14) },
          { label: "P10", data: mc.bands.map((b, i) => b.p10 / defl(ys[i] ?? i)), borderWidth: 0, pointRadius: 0, fill: false },
          { label: "Escenario base", data: det.yearly.map(r => (real ? r.realLocal : r.valueLocal)), borderColor: c1, backgroundColor: c1, borderWidth: 2, pointRadius: 3, pointHoverRadius: 5, tension: 0.2 },
          { label: "Total aportado", data: det.yearly.map(r => r.contribLocal / defl(r.year)), borderColor: c2, backgroundColor: c2, borderWidth: 2, pointRadius: 0, borderDash: [5, 4] },
        ],
      },
      options: baseChartOpts(cur, {
        plugins: {
          legend: { labels: { color: cssVar("--text-secondary"), usePointStyle: true, boxWidth: 8, filter: i => i.text !== "P10" && i.text !== "P90" } },
          tooltip: { callbacks: { label: c => `${c.dataset.label}: ${money(c.parsed.y, cur)}` } },
        },
      }),
    });
  }

  function renderAlloc(assets) {
    const sorted = [...assets].sort((a, b) => b.w - a.w);
    const top = sorted.slice(0, 14);
    const rest = sorted.slice(14).reduce((s, a) => s + a.w, 0);
    const rows = top.map(a => [a.ticker, a.w]);
    if (rest > 0) rows.push(["Otros", rest]);
    $("#alloc-box").style.height = Math.max(160, rows.length * 22 + 40) + "px";
    const c1 = cssVar("--series-1");
    draw("chart-alloc", {
      type: "bar",
      data: { labels: rows.map(r => r[0]), datasets: [{ label: "Peso", data: rows.map(r => r[1] * 100), backgroundColor: c1, borderRadius: 4, barThickness: 14 }] },
      options: baseChartOpts(null, {
        indexAxis: "y",
        interaction: { mode: "nearest", axis: "y", intersect: false },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `Peso: ${c.parsed.x.toFixed(2)} %` } } },
        scales: {
          x: { ticks: { color: cssVar("--text-secondary"), callback: v => v + " %" }, grid: { color: cssVar("--grid") }, border: { display: false } },
          y: { ticks: { color: cssVar("--text-primary") }, grid: { display: false } },
        },
      }),
    });
  }

  function renderBacktest(p, assets) {
    const S = DATA.series || {};
    const maxLen = Math.max(0, ...assets.map(a => (S[a.ticker] || []).length)) - 1;
    const months = Math.min(Math.round(p.years * 12), maxLen, (S.SPY || []).length - 1);
    if (months < 12) { $("#bt-note").textContent = "No hay suficiente historia para el backtest."; return; }
    const pp = { ...p };
    const strat = Sim.backtest(assets, S, pp, months);
    const spy = Sim.backtest([{ ticker: "SPY", w: 1 }], S, pp, months);
    const brk = Sim.backtest([{ ticker: "BRK-B", w: 1 }], S, pp, months);
    if (!strat) { $("#bt-note").textContent = "No hay suficiente historia para el backtest."; return; }
    const last = strat.points.at(-1);
    $("#bt-note").textContent = `Últimos ${Math.round(months / 12 * 10) / 10} años, en USD, aportando lo mismo cada mes al tipo de cambio inicial. `
      + `Estrategia: ${usd(last.value)} vs aportado ${usd(last.contrib)}.`
      + (strat.excluded.length ? ` Sin historia suficiente (excluidas): ${strat.excluded.join(", ")}.` : "")
      + " Ojo: usa los pesos actuales (sesgo de retrospectiva).";
    const ds = [
      { label: "Estrategia", data: strat.points.map(x => x.value), borderColor: cssVar("--series-1"), backgroundColor: cssVar("--series-1") },
    ];
    if (spy) ds.push({ label: "S&P 500 (SPY)", data: spy.points.map(x => x.value), borderColor: cssVar("--series-2"), backgroundColor: cssVar("--series-2") });
    if (brk && p.strategy !== "brk") ds.push({ label: "BRK-B", data: brk.points.map(x => x.value), borderColor: cssVar("--series-3"), backgroundColor: cssVar("--series-3") });
    ds.push({ label: "Aportado", data: strat.points.map(x => x.contrib), borderColor: cssVar("--text-secondary"), backgroundColor: cssVar("--text-secondary"), borderDash: [5, 4] });
    ds.forEach(d => Object.assign(d, { borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.1 }));
    draw("chart-bt", { type: "line", data: { labels: strat.points.map(x => x.date), datasets: ds }, options: baseChartOpts("USD", { scales: { x: { ticks: { color: cssVar("--text-secondary"), maxTicksLimit: 8 }, grid: { display: false } }, y: { ticks: { color: cssVar("--text-secondary"), callback: v => usd(v, 0) }, grid: { color: cssVar("--grid") }, border: { display: false } } } }) });
  }

  function table(el, head, rows, foot) {
    el.innerHTML = `<thead><tr>${head.map(h => `<th class="${h.l ? "l" : ""}">${h.t ?? h}</th>`).join("")}</tr></thead>`
      + `<tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${head[i].l ? "l" : ""} ${c && c.cls ? c.cls : ""}">${c && c.h != null ? c.h : esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>`
      + (foot ? `<tfoot><tr>${foot.map((c, i) => `<td class="${head[i].l ? "l" : ""}">${c && c.h != null ? c.h : esc(c ?? "")}</td>`).join("")}</tr></tfoot>` : "");
  }

  function renderMine(p, det) {
    const cur = p.currency, fxEnd = det.yearly.at(-1).fx, fx1 = Sim.schedule(p)[0]?.fx || p.fx0;
    const hs = [...det.holdings].sort((a, b) => b.valueUsd - a.valueUsd);
    const rows = hs.map(h => [
      { h: `<strong>${esc(h.ticker)}</strong>` }, { h: `<span class="muted">${esc(h.name || "")}</span>` }, pct(h.w), pct(h.mu), pct(h.y, 2),
      money(h.monthlyContribUsd0 * fx1, cur), num(h.shares, 2), usd(h.priceEnd), money(h.valueUsd * fxEnd, cur), money(h.divYearUsd * fxEnd, cur),
    ]);
    const tv = hs.reduce((s, h) => s + h.valueUsd, 0), td = hs.reduce((s, h) => s + h.divYearUsd, 0);
    table($("#tbl-mine"),
      [{ t: "Ticker", l: 1 }, { t: "Empresa", l: 1 }, "Peso", "Retorno esp.", "Div. yield", "Aporte mes 1", "Acciones al final", "Precio proy. (USD)", `Valor final (${cur})`, `Dividendos/año (${cur})`],
      rows, ["Total", "", "100 %", "", "", money(p.income * p.savingsRate, cur), "", "", money(tv * fxEnd, cur), money(td * fxEnd, cur)]);
  }

  function renderYears(p, det, mc) {
    const cur = p.currency;
    const rows = det.yearly.map((r, i) => {
      const b = mc.bands[i] || {};
      const g = r.valueLocal - r.contribLocal;
      return [r.year, r.income ? money(r.income, cur) : "—", r.contribMonthLocal ? money(r.contribMonthLocal, cur) : "—", money(r.contribLocal, cur),
        money(r.valueLocal, cur), money(r.realLocal, cur), { h: money(g, cur), cls: signCls(g) }, money((r.dividendsYearUsd || 0) * r.fx, cur),
        money(b.p10, cur), money(b.p50, cur), money(b.p90, cur)];
    });
    table($("#tbl-years"), [{ t: "Año", l: 1 }, "Ingreso mensual", "Aporte mensual", "Aportado acum.", "Valor base", "Valor real", "Ganancia", "Dividendos del año", "P10", "P50", "P90"], rows);
  }

  function renderBrk(p) {
    const custom = p.strategy === "custom";
    const cw = load(LS_W, null);
    const f = DATA.filing;
    $("#brk-note").innerHTML = `13F del trimestre terminado el <strong>${esc(f.report_date)}</strong>, presentado el ${esc(f.filing_date)} `
      + `(<a href="${esc(f.url)}" target="_blank" rel="noopener">ver en SEC EDGAR</a>). Valor total reportado: <strong>${usd(DATA.total_value_usd, 0)}</strong>. `
      + (f.previous ? `Cambios vs. el trimestre ${esc(f.previous.report_date)}.` : "")
      + (custom ? " <strong>Modo personalizado:</strong> edita los pesos (se normalizan al 100 %)." : "");
    const head = ["#", { t: "Ticker", l: 1 }, { t: "Emisor", l: 1 }, "Valor (USD)", "% cartera", "Acciones", "Cambio trim.", "Precio", "CAGR 5a", "CAGR 10a", "Volatilidad", "Div. yield", "Retorno usado"];
    if (custom) head.push("Mi peso");
    const totalCustom = custom ? universe().reduce((s, a) => s + (cw && cw[a.ticker] != null ? cw[a.ticker] : a.value / DATA.total_value_usd * 100), 0) : 0;
    const rows = DATA.holdings.map((h, i) => {
      const m = h.market || {};
      const chg = h.change == null ? "—" : h.change + (h.change_pct != null && h.change !== "SIN CAMBIO" ? ` (${h.change_pct > 0 ? "+" : ""}${pct(h.change_pct, 0)})` : "");
      const cls = h.change === "AUMENTÓ" || h.change === "NUEVA" ? "pos" : h.change === "REDUJO" ? "neg" : "";
      const r = [i + 1, { h: h.ticker ? `<strong>${esc(h.ticker)}</strong>` : `<span class="tag">sin ticker</span>` }, { h: `${esc(h.issuer)} <span class="muted">${esc(h.class)}</span>` },
        usd(h.value_usd, 0), pct(h.weight, 2), num(h.shares), { h: esc(chg), cls }, m.price ? usd(m.price) : "—",
        { h: pct(m.cagr_5y), cls: signCls(m.cagr_5y) }, { h: pct(m.cagr_10y), cls: signCls(m.cagr_10y) }, pct(m.vol_annual), pct(m.div_yield, 2),
        h.market ? pct(Sim.expectedReturn(h.market, p)) : "—"];
      if (custom) {
        const v = cw && cw[h.ticker] != null ? cw[h.ticker] : +(h.weight * 100).toFixed(2);
        r.push({ h: h.ticker && h.market ? `<input class="w" type="number" min="0" step="0.5" data-t="${esc(h.ticker)}" value="${v}">` : "—" });
      }
      return r;
    });
    const foot = custom ? ["", "Total", "", usd(DATA.total_value_usd, 0), "100 %", "", "", "", "", "", "", "", "", num(totalCustom, 1) + " → 100 %"] : null;
    table($("#tbl-brk"), head, rows, foot);
    if (DATA.exited?.length) {
      $("#brk-note").innerHTML += ` <br>Posiciones vendidas por completo el último trimestre: ${DATA.exited.map(e => esc(e.issuer)).join(", ")}.`;
    }
  }

  function renderCurrent(p, mine) {
    const cur = p.currency;
    const rows = mine.map((r, i) => [
      { h: `<strong>${esc(r.ticker)}</strong>` }, num(r.qty, 4), r.cost ? usd(r.cost) : "—",
      r.price != null ? usd(r.price) + (r.manual > 0 ? ' <span class="tag">manual</span>' : "") : { h: '<span class="tag">sin precio</span>' },
      usd(r.value), money(r.value != null ? r.value * p.fx0 : null, cur),
      { h: r.pl != null ? `${usd(r.pl)} (${pct(r.plPct)})` : "—", cls: signCls(r.pl) },
      { h: `<button class="del" data-del="${i}" title="Eliminar" aria-label="Eliminar ${esc(r.ticker)}">✕</button>` },
    ]).map(r => r.map(c => (c && c.h != null) ? c : (typeof c === "string" && c.includes("<span")) ? { h: c } : c));
    const tv = mine.reduce((s, r) => s + (r.value || 0), 0);
    table($("#tbl-current"), [{ t: "Ticker", l: 1 }, "Cantidad", "Costo prom.", "Precio", "Valor (USD)", `Valor (${cur})`, "Ganancia/pérdida", ""],
      rows.length ? rows : [[{ h: '<span class="muted">Aún no agregas activos.</span>' }, "", "", "", "", "", "", ""]],
      ["Total", "", "", "", usd(tv), money(tv * p.fx0, cur), "", ""]);
  }

  // ------------------------------------------------------------------ eventos
  let t = null;
  const schedule = () => { clearTimeout(t); t = setTimeout(render, 120); };
  form.addEventListener("input", e => {
    if (e.target.name === "currency") return;
    syncLabels(); schedule();
  });
  form.elements.currency.addEventListener("change", () => {
    const next = form.elements.currency.value;
    const ratio = rateFor(next) / rateFor(lastCurrency || next);
    ["income", "initial", "goal"].forEach(k => {
      const v = parseFloat(form.elements[k].value) || 0;
      form.elements[k].value = Math.round(v * ratio * 100) / 100;
    });
    form.elements.fx0.value = next === "USD" ? 1 : rateFor(next);
    if (next === "USD") form.elements.devaluation.value = 0;
    lastCurrency = next;
    render();
  });
  $$(".seg-b").forEach(b => b.addEventListener("click", () => {
    $$(".seg-b").forEach(x => x.classList.toggle("active", x === b));
    units = b.dataset.units; render();
  }));
  $("#tbl-brk").addEventListener("change", e => {
    if (!e.target.matches("input.w")) return;
    const cw = load(LS_W, {}) || {};
    universe().forEach(a => { if (cw[a.ticker] == null) cw[a.ticker] = +(a.value / DATA.total_value_usd * 100).toFixed(2); });
    cw[e.target.dataset.t] = Math.max(0, parseFloat(e.target.value) || 0);
    save(LS_W, cw); render();
  });
  $("#mine-form").addEventListener("submit", e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const list = load(LS_MINE, []);
    list.push({ ticker: String(f.get("ticker")).trim().toUpperCase().replace(/[./]/g, "-").slice(0, 12), qty: +f.get("qty") || 0, cost: +f.get("cost") || 0, manual: +f.get("manual") || 0 });
    save(LS_MINE, list); e.target.reset(); render();
  });
  $("#tbl-current").addEventListener("click", e => {
    const b = e.target.closest("[data-del]");
    if (!b) return;
    const list = load(LS_MINE, []); list.splice(+b.dataset.del, 1); save(LS_MINE, list); render();
  });
  $("#btn-share").addEventListener("click", async () => {
    const url = location.origin + location.pathname + "#" + new URLSearchParams(serialize()).toString();
    history.replaceState(null, "", url);
    try { await navigator.clipboard.writeText(url); $("#btn-share").textContent = "¡Enlace copiado!"; }
    catch { $("#btn-share").textContent = "Enlace en la barra de direcciones"; }
    setTimeout(() => { $("#btn-share").textContent = "Copiar enlace con parámetros"; }, 2000);
  });
  $("#btn-reset").addEventListener("click", () => {
    writeParams(DEFAULTS); localStorage.removeItem(LS_W); localStorage.removeItem(LS_P);
    initCurrency(true); history.replaceState(null, "", location.pathname); render();
  });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-csv]");
    if (!b) return;
    const tbl = document.getElementById(b.dataset.csv);
    const lines = $$("tr", tbl).map(tr => $$("th,td", tr).map(c => {
      const inp = $("input", c); const v = inp ? inp.value : c.textContent.trim();
      return '"' + v.replace(/"/g, '""') + '"';
    }).join(";"));
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = b.dataset.csv + ".csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ------------------------------------------------------------------ arranque
  function initCurrency(reset) {
    const sel = form.elements.currency;
    const codes = ["USD", ...Object.keys(DATA?.fx?.rates || {})];
    const prev = sel.value;
    sel.innerHTML = codes.map(c => `<option value="${c}">${c}</option>`).join("");
    const want = reset ? (codes.includes("COP") ? "COP" : "USD") : (codes.includes(prev) ? prev : (codes.includes("COP") ? "COP" : "USD"));
    sel.value = want;
    if (want === "USD" && reset) { form.elements.income.value = 1250; form.elements.devaluation.value = 0; }
    if (!form.elements.fx0.value || reset) form.elements.fx0.value = rateFor(want);
    lastCurrency = want;
  }

  async function boot() {
    try {
      const r = await fetch("data/portfolio.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      DATA = await r.json();
    } catch (e) {
      $("#data-status").innerHTML = "Aún no hay datos. Se generan con la primera ejecución del workflow <em>Actualizar datos y publicar</em> en GitHub Actions.";
      syncLabels();
      return;
    }
    const saved = load(LS_P, null);
    const fromHash = location.hash.length > 1 ? Object.fromEntries(new URLSearchParams(location.hash.slice(1))) : null;
    const wanted = fromHash || saved;
    const curOpts = ["USD", ...Object.keys(DATA.fx?.rates || {})];
    form.elements.currency.innerHTML = curOpts.map(c => `<option value="${c}">${c}</option>`).join("");
    if (wanted) { writeParams(wanted); lastCurrency = form.elements.currency.value; if (!form.elements.fx0.value) form.elements.fx0.value = rateFor(lastCurrency); }
    else initCurrency(true);

    const upd = new Date(DATA.updated_at);
    const fxTxt = DATA.fx ? ` · FX ${Object.entries(DATA.fx.rates).slice(0, 1).map(([k, v]) => `1 USD = ${num(v, 2)} ${k}`).join("")}` : "";
    $("#data-status").innerHTML = `Datos actualizados: <strong>${upd.toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}</strong> · 13F al ${esc(DATA.filing.report_date)}${fxTxt}`;
    $("#sources").innerHTML = (DATA.sources || []).map(s => `<li>${esc(s)}</li>`).join("");
    $("#ticker-list").innerHTML = [...new Set([...DATA.holdings.map(h => h.ticker).filter(Boolean), ...Object.keys(DATA.benchmarks || {})])].map(t => `<option value="${esc(t)}">`).join("");
    render();
  }
  boot();
})();
