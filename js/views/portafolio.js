// Portafolio: posiciones, rentabilidad real (TIR), origen de la ganancia, comparación con el S&P 500,
// movimientos, resumen para la declaración de renta y gestión de datos.
import { state, compute, portfolio, assetsFor, simParams, nameOf, fxNow, priceOf, seriesOf } from "../core/model.js";
import { esc, usd, pct, spct, signed, tone, num, todayISO, fmtDate, shortMoney } from "../lib/format.js";
import { setHTML, kpi, icon, $, $$, toast, download } from "../lib/dom.js";
import { lineChart, chartTable } from "../lib/charts.js";
import { buildLots, valuation } from "../lib/finance.js";
import { store, uid, sanitizeTx } from "../lib/store.js";
import { M, cur, liveBar } from "./shared.js";

let showTable = false;

export function mount(el) {
  el.innerHTML = `<article class="card" id="pf-empty" hidden><div class="empty"><b>Todavía no tienes acciones</b>Cuando compres en tu app, guárdalo aquí y verás cuánto vale en vivo.
        <div class="actions"><a class="btn primary" href="#operar">Hacer mi primera compra</a><a class="btn" href="#simular">Seguir simulando</a></div></div></article>
    <div id="pf-live"></div>
    <div class="kpis" data-has id="pf-kpis"></div>
    <article class="card" data-has><div class="card-h"><h2>Mis acciones</h2><span class="badge" id="pf-npos"></span></div><div id="pf-pos"></div></article>
    <article class="card" id="pf-evo"><div class="card-h"><div><h2>Evolución</h2><p>En dólares, con cierres mensuales.</p></div><button type="button" class="btn sm ghost" id="pf-tbl">Ver tabla</button></div>
      <div class="chart"><canvas id="ch-hist" aria-label="Evolución del portafolio"></canvas></div><div class="chart-tbl" id="pf-hist-tbl" hidden></div></article>
    <details class="card adv" data-has><summary>¿De dónde viene mi ganancia?</summary><div id="pf-source"></div></details>
    <details class="card adv" data-has><summary>¿Le gano al S&P 500?</summary><div id="pf-bench"></div></details>
    <details class="card adv" data-tx><summary>Movimientos</summary><div class="actions"><button type="button" class="btn sm" id="pf-csv">${icon("down")} CSV</button></div><div id="pf-tx"></div></details>
    <details class="card adv"><summary>Agregar una compra o venta a mano</summary>
        <form id="pf-form" class="form" novalidate>
          <label class="field">Tipo<select name="type"><option value="buy">Compra</option><option value="sell">Venta</option></select></label>
          <label class="field">Fecha<input name="date" type="date" required></label>
          <label class="field">Acción (ticker)<input name="ticker" list="pf-tickers" maxlength="10" autocapitalize="characters" required placeholder="BRK-B"></label>
          <label class="field">Acciones<input name="shares" type="number" step="any" min="0" required></label>
          <label class="field">Precio por acción (US$)<input name="price" type="number" step="any" min="0" required></label>
          <label class="field">Comisión (US$)<input name="fee" type="number" step="any" min="0" value="0"></label>
          <label class="field">Dólar de ese día (${esc(cur())} por US$)<input name="fx" type="number" step="any" min="0"></label>
          <div class="field"><span>&nbsp;</span><button class="btn primary" type="submit">${icon("plus")} Agregar</button></div>
        </form><datalist id="pf-tickers"></datalist></details>
    <details class="card adv" data-tx><summary>Para mi declaración de renta</summary><p class="muted">Saldo a 31 de diciembre y ventas del año. Revísalo con tu contador.</p>
      <div class="form"><label class="field">Año<select id="tax-year"></select></label><label class="field">TRM a 31-dic<input id="tax-trm" type="number" step="any" min="0"></label></div>
      <div id="pf-tax"></div><div class="actions"><button type="button" class="btn sm" id="tax-csv">${icon("down")} CSV</button></div></details>
    <details class="card adv"><summary>Mis datos: respaldo y borrado</summary>
      <p class="muted">Todo se guarda solo en este dispositivo. Haz un respaldo de vez en cuando.</p>
      <div class="actions"><button type="button" class="btn" id="pf-export">${icon("down")} Descargar respaldo</button>
        <label class="btn">${icon("up")} Restaurar respaldo<input type="file" id="pf-import" accept="application/json,.json" hidden></label>
        <button type="button" class="btn danger" id="pf-wipe">${icon("x")} Borrar todos mis datos</button></div></details>`;

  el.addEventListener("click", e => {
    if (e.target.closest("#pf-tbl")) { showTable = !showTable; e.target.closest("#pf-tbl").textContent = showTable ? "Ver gráfico" : "Ver tabla"; render(); }
    const del = e.target.closest("[data-del-tx]");
    if (del && confirm("¿Borrar este movimiento?")) { store.saveTx(store.tx().filter(t => t.id !== del.dataset.delTx)); render(); }
    if (e.target.closest("#pf-csv")) exportCsv();
    if (e.target.closest("#tax-csv")) taxCsv();
    if (e.target.closest("#pf-export")) download(`compuesto-respaldo-${todayISO()}.json`, JSON.stringify(store.exportAll(), null, 2), "application/json");
    if (e.target.closest("#pf-wipe")) {
      const ok = prompt("Esto borra tu simulación, tus movimientos y los registros del plan anterior de este dispositivo. Escribe BORRAR para confirmar.");
      if (ok === "BORRAR") { store.wipe(); location.reload(); }
    }
  });
  $("#pf-form", el).addEventListener("submit", e => {
    e.preventDefault();
    const f = new FormData(e.target), t = sanitizeTx({ id: uid(), type: f.get("type"), date: f.get("date"), ticker: f.get("ticker"), shares: f.get("shares"), price: f.get("price"), fee: f.get("fee"), fx: f.get("fx") || fxNow() });
    if (!t || t.date > todayISO()) { toast("Revisa los datos: fecha, ticker, acciones y precio son obligatorios"); return; }
    if (t.type === "sell") {
      const held = portfolio().val.rows.find(r => r.ticker === t.ticker)?.shares || 0;
      if (t.shares > held + 1e-9) { toast(`Solo tienes ${num(held, 6)} acciones de ${t.ticker}`); return; }
    }
    const list = store.tx(); list.push(t); store.saveTx(list);
    e.target.reset(); toast("Movimiento agregado"); render();
  });
  $("#pf-import", el).addEventListener("change", async e => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    if (file.size > 5e6) { toast("Archivo demasiado grande"); return; }
    try {
      const r = store.importAll(JSON.parse(await file.text()));
      toast(`Respaldo restaurado: ${r.tx} movimientos`); setTimeout(() => location.reload(), 600);
    } catch { toast("El archivo no es un respaldo válido de Compuesto"); }
  });
  el.addEventListener("change", e => { if (e.target.id === "tax-year") renderTax(); });
  el.addEventListener("input", e => { if (e.target.id === "tax-trm") { e.target.dataset.touched = "1"; renderTax(); } });
}

export function render() {
  const R = compute(); if (!R) return;
  const pf = portfolio(), v = pf.val, fx = pf.fx;
  const has = v.rows.length > 0;
  const pl = pf.perfLocal, pu = pf.perfUsd;
  $("#pf-empty").hidden = has;
  $$("#v-portafolio [data-has]").forEach(n => { n.hidden = !has; });
  $$("#v-portafolio [data-tx]").forEach(n => { n.hidden = !pf.tx.length; });
  setHTML("#pf-live", has ? liveBar(v.rows) : "");
  setHTML("#pf-kpis", [
    kpi("Valor hoy", M(v.valueLocal), usd(v.valueUsd), "hero"),
    kpi("Costo de lo que tienes", M(v.costLocal), `${pf.tx.length} ${pf.tx.length === 1 ? "movimiento" : "movimientos"} · comisiones ${usd(pf.fees)}`),
    kpi(pl?.annualized ? "TIR anual en pesos" : "Rentabilidad acumulada", `<span class="${tone(pl?.rate)}">${has || pf.tx.length ? spct(pl?.rate) : "—"}</span>`, pl ? (pl.annualized ? "considera fechas y montos de cada aporte" : "se anualiza al cumplir un año") : "sin movimientos"),
  ].join(""));

  // origen de la ganancia
  const g = v.unrealizedLocal, se = v.stockEffect, fe = v.fxEffect;
  const tot = Math.abs(se) + Math.abs(fe) || 1;
  setHTML("#pf-source", `${has ? `<p class="muted">Tu resultado en pesos tiene dos motores: lo que hicieron las acciones y lo que hizo el dólar.</p>
    <div class="rows">
      <div class="row"><span>Por las acciones<small>variación del precio en dólares</small></span><span class="v num ${tone(se)}">${signed(se, cur())}</span></div>
      <div class="meter"><i data-w="${Math.abs(se) / tot * 100}"></i></div>
      <div class="row"><span>Por el dólar<small>dólar hoy ${M(fx)} vs. el de tus compras</small></span><span class="v num ${tone(fe)}">${signed(fe, cur())}</span></div>
      <div class="meter warn"><i data-w="${Math.abs(fe) / tot * 100}"></i></div>
      <div class="row total"><span>Resultado no realizado</span><span class="v num ${tone(g)}">${signed(g, cur())}</span></div>
      ${v.realizedLocal ? `<div class="row"><span>Resultado ya realizado (ventas)</span><span class="v num ${tone(v.realizedLocal)}">${signed(v.realizedLocal, cur())}</span></div>` : ""}
    </div>
    <p class="note">Rentabilidad en dólares: <b class="num">${spct(pu?.rate)}</b> · en pesos: <b class="num">${spct(pl?.rate)}</b>${pl?.annualized ? " (anual)" : " (acumulada)"}. Si el dólar baja, tu resultado en pesos baja aunque las acciones suban.</p>`
    : `<div class="empty"><b>Sin posiciones</b>Registra tu primera compra en <a href="#operar">Comprar</a>.</div>`}`);

  // comparación con el índice
  const bench = pf.bench, diff = bench != null ? v.valueUsd - bench : null;
  setHTML("#pf-bench", `${bench != null && has ? `<p class="muted">Si cada peso que invertiste hubiera ido, el mismo día, a un fondo del S&P 500 (SPY):</p>
    <div class="rows">
      <div class="row"><span>Tu portafolio</span><span class="v num">${usd(v.valueUsd)}</span></div>
      <div class="row"><span>Mismos aportes en el S&P 500</span><span class="v num">${usd(bench)}</span></div>
      <div class="row total"><span>${diff >= 0 ? "Vas por encima" : "Vas por debajo"}</span><span class="v num ${tone(diff)}">${signed(diff, "USD")} (${spct(bench ? diff / bench : 0)})</span></div>
    </div>
    <p class="note">Comparación aproximada con cierres mensuales y sin dividendos en ninguno de los dos lados. Mírala en plazos de años, no de meses.</p>`
    : `<div class="empty"><b>Aún no hay comparación</b>Aparece cuando registres compras. Compara tu resultado con el índice que replica a las 500 empresas más grandes de EE. UU.</div>`}`);

  // evolución
  const h = pf.history;
  $("#pf-evo").hidden = h.length < 2; // aparece desde el segundo mes
  $("#pf-hist-tbl").hidden = !showTable || h.length < 2;
  $("#ch-hist").parentElement.hidden = showTable || h.length < 2;
  if (h.length >= 2) {
    const labels = h.map(x => x.month);
    const cols = [{ label: "Tu portafolio", data: h.map(x => x.value), color: "s1" }, { label: "Invertido", data: h.map(x => x.invested), color: "s2", dash: true }, { label: "S&P 500 con tus aportes", data: h.map(x => x.bench), color: "s3" }];
    if (showTable) setHTML("#pf-hist-tbl", chartTable(labels, cols, x => usd(x)));
    else lineChart("ch-hist", labels, cols, x => usd(x), x => `US$${shortMoney(x)}`);
  }

  // posiciones
  const targets = Object.fromEntries(assetsFor(state.plan.strategy, simParams()).map(a => [a.ticker, a.w]));
  $("#pf-npos").textContent = `${v.rows.length} ${v.rows.length === 1 ? "posición" : "posiciones"}`;
  setHTML("#pf-pos", has ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Acción</th><th scope="col">Empresa</th><th scope="col" class="r">Acciones</th><th scope="col" class="r">Costo prom.</th><th scope="col" class="r">Precio</th><th scope="col" class="r">Valor</th><th scope="col" class="r">Resultado</th><th scope="col" class="r">Peso / objetivo</th></tr></thead>
    <tbody>${v.rows.map(r => {
      const res = r.valueLocal - r.costLocal, t = targets[r.ticker] || 0, drift = r.weight - t;
      const issuer = state.data.holdings.find(x => x.ticker === r.ticker)?.issuer;
      return `<tr><td><span class="tk">${esc(r.ticker)}</span></td><td>${esc(nameOf(r.ticker, issuer))}${r.priced ? "" : ` <span class="badge warn" title="Sin precio actual: se usa tu costo">sin precio</span>`}</td>
        <td class="r num">${num(r.shares, 6)}</td><td class="r num">${usd(r.avgCost)}</td><td class="r num">${usd(r.price)}</td>
        <td class="r num"><b>${M(r.valueLocal)}</b><br><small class="muted">${usd(r.valueUsd)}</small></td>
        <td class="r num ${tone(res)}">${signed(res, cur())}<br><small>${spct(r.costLocal ? res / r.costLocal : 0)}</small></td>
        <td class="r num">${pct(r.weight)} / ${pct(t)}${Math.abs(drift) > 0.05 ? ` <span class="badge warn" title="Más de 5 puntos de diferencia con tu objetivo">${drift > 0 ? "sobre" : "bajo"}peso</span>` : ""}</td></tr>`;
    }).join("")}</tbody>
    <tfoot><tr><td colspan="5">Total</td><td class="r num">${M(v.valueLocal)}</td><td class="r num ${tone(g)}">${signed(g, cur())}</td><td></td></tr></tfoot></table></div>
    <p class="note">Buena práctica: rebalancea con tus nuevas compras cuando una posición se aleja más de 5 puntos de su objetivo. «Comprar» ya reparte cada compra para acercarte a tu mezcla.</p>`
    : `<div class="empty"><b>Sin posiciones</b>Tus compras registradas aparecerán aquí con su costo, valor y resultado.</div>`);

  // movimientos
  const f = $("#pf-form");
  if (!f.elements.date.value) f.elements.date.value = todayISO();
  f.elements.date.max = todayISO();
  setHTML("#pf-tickers", [...new Set([...state.data.holdings.map(x => x.ticker).filter(Boolean), "BRK-B"])].map(t => `<option value="${esc(t)}">`).join(""));
  const txs = pf.tx.slice().reverse();
  setHTML("#pf-tx", txs.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Fecha</th><th scope="col">Tipo</th><th scope="col">Acción</th><th scope="col" class="r">Acciones</th><th scope="col" class="r">Precio</th><th scope="col" class="r">Comisión</th><th scope="col" class="r">Dólar</th><th scope="col" class="r">Total</th><th scope="col"><span class="sr">Borrar</span></th></tr></thead>
    <tbody>${txs.map(t => { const tot = t.type === "buy" ? t.shares * t.price + t.fee : t.shares * t.price - t.fee; return `<tr><td>${esc(fmtDate(t.date))}</td><td><span class="badge ${t.type === "buy" ? "info" : "warn"}">${t.type === "buy" ? "Compra" : "Venta"}</span></td><td><span class="tk">${esc(t.ticker)}</span></td><td class="r num">${num(t.shares, 6)}</td><td class="r num">${usd(t.price)}</td><td class="r num">${usd(t.fee)}</td><td class="r num">${t.fx ? M(t.fx) : "—"}</td><td class="r num">${M(tot * (t.fx || fx))}</td><td><button type="button" class="btn sm ghost danger" data-del-tx="${esc(t.id)}" aria-label="Borrar movimiento del ${esc(t.date)}">${icon("x")}</button></td></tr>`; }).join("")}</tbody></table></div>`
    : `<div class="empty">Sin movimientos todavía.</div>`);
  renderTax();
}

// ------------------------------------------------------------------ declaración de renta
function taxData() {
  const tx = store.tx(), sel = $("#tax-year"), nowY = new Date().getFullYear();
  const years = [...new Set([...tx.map(t => +t.date.slice(0, 4)), nowY])].sort((a, b) => b - a);
  const prev = +sel.value;
  sel.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join("");
  sel.value = String(years.includes(prev) ? prev : (new Date().getMonth() < 6 && years.includes(nowY - 1) ? nowY - 1 : years[0]));
  const Y = +sel.value, trmInp = $("#tax-trm");
  if (!trmInp.dataset.touched) trmInp.value = Math.round(fxNow() * 100) / 100;
  const trm = parseFloat(trmInp.value) || fxNow();
  const cut = `${Y}-12-31`, yearOpen = todayISO() < cut;
  const lots = buildLots(tx.filter(t => t.date <= cut), fxNow());
  const priceAt = t => {
    const s = seriesOf(t), pt = s?.find(x => x[0] === `${Y}-12`);
    if (pt && !yearOpen) return pt[2] ?? pt[1];
    return priceOf(t);
  };
  const v = valuation(lots, priceAt, trm);
  const sales = lots.realized.filter(r => r.sellDate.startsWith(String(Y)));
  return { Y, trm, v, sales, yearOpen };
}
function renderTax() {
  const { Y, trm, v, sales, yearOpen } = taxData();
  const gl = sales.filter(s => s.longTerm).reduce((a, s) => a + s.proceedsLocal - s.costLocal, 0);
  const gs = sales.filter(s => !s.longTerm).reduce((a, s) => a + s.proceedsLocal - s.costLocal, 0);
  setHTML("#pf-tax", (v.rows.length || sales.length) ? `<h3>Patrimonio a 31 de diciembre de ${Y}${yearOpen ? " (con precio de hoy: el año no ha cerrado)" : ""}</h3>
    <div class="tbl-wrap"><table class="tbl" id="tax-tbl"><thead><tr><th scope="col">Acción</th><th scope="col" class="r">Acciones</th><th scope="col" class="r">Precio US$</th><th scope="col" class="r">Valor US$</th><th scope="col" class="r">Valor ${esc(cur())} (TRM)</th><th scope="col" class="r">Costo fiscal ${esc(cur())}</th></tr></thead>
    <tbody>${v.rows.map(r => `<tr><td><span class="tk">${esc(r.ticker)}</span></td><td class="r num">${num(r.shares, 6)}</td><td class="r num">${usd(r.price)}</td><td class="r num">${usd(r.valueUsd)}</td><td class="r num">${M(r.valueUsd * trm)}</td><td class="r num">${M(r.costLocal)}</td></tr>`).join("")}</tbody>
    <tfoot><tr><td>Total</td><td></td><td></td><td class="r num">${usd(v.valueUsd)}</td><td class="r num">${M(v.valueUsd * trm)}</td><td class="r num">${M(v.costLocal)}</td></tr></tfoot></table></div>
    ${sales.length ? `<h3>Ventas de ${Y}</h3><div class="rows">
      <div class="row"><span>Ganancia de lotes con 2 años o más<small>ganancia ocasional</small></span><span class="v num ${tone(gl)}">${signed(gl, cur())}</span></div>
      <div class="row"><span>Ganancia de lotes con menos de 2 años<small>renta ordinaria</small></span><span class="v num ${tone(gs)}">${signed(gs, cur())}</span></div></div>` : ""}
    <p class="note">Costo fiscal = lo que pagaste en pesos, con el dólar de cada compra. Usa la TRM oficial del 31 de diciembre para el valor en pesos. Dividendos y retenciones del año: tómalos del certificado de tu app.</p>`
    : `<div class="empty">Sin movimientos hasta el 31 de diciembre de ${Y}.</div>`);
}
function taxCsv() {
  const { Y, trm, v } = taxData();
  const rows = [["Accion", "Acciones", "Precio USD 31-dic", "Valor USD", `Valor ${cur()} (TRM ${trm})`, `Costo fiscal ${cur()}`], ...v.rows.map(r => [r.ticker, r.shares, r.price, r.valueUsd.toFixed(2), Math.round(r.valueUsd * trm), Math.round(r.costLocal)])];
  download(`compuesto-declaracion-${Y}.csv`, csv(rows), "text/csv;charset=utf-8");
}
function exportCsv() {
  const rows = [["Fecha", "Tipo", "Accion", "Acciones", "Precio USD", "Comision USD", "Dolar", "Lote"], ...store.tx().map(t => [t.date, t.type === "buy" ? "Compra" : "Venta", t.ticker, t.shares, t.price, t.fee, t.fx ?? "", t.batch ?? ""])];
  download(`compuesto-movimientos-${todayISO()}.csv`, csv(rows), "text/csv;charset=utf-8");
}
// CSV seguro: evita que Excel interprete celdas como fórmulas (inyección CSV)
const cell = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
const csv = rows => `\ufeff${rows.map(r => r.map(cell).join(";")).join("\n")}`;
