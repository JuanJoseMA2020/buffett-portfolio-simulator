// Resumen: estado del portafolio, proyección del plan, próxima compra y avisos.
import { state, compute, portfolio, discipline, monthlyLocal, nextPurchases, monthDate, planMonths, STRATEGIES, Sim } from "../core/model.js";
import { esc, money, usd, pct, spct, signed, tone, fmtLong, fmtMonth, fmtDate, shortMoney, durationText, ymOf } from "../lib/format.js";
import { setHTML, kpi, icon, $ } from "../lib/dom.js";
import { lineChart, chartTable } from "../lib/charts.js";
import { store } from "../lib/store.js";
import { M, cur, liveBar, every, alertBox, isDismissed, dismiss, quotePurchase, horizon } from "./shared.js";

let units = "nominal", showTable = false;

// Tu plan de deudas en una tarjeta: cuándo empiezas, cuánto debes hoy según el plan y qué sigue.
function mineCard() {
  const P = store.myplan();
  if (!P) return "";
  const today = new Date(), nowYM = ymOf(today), iso = today.toISOString().slice(0, 10);
  const cur = [...P.series].reverse().find(r => r[0] <= nowYM) || P.series[0];
  const start = new Date(`${P.start}-15T00:00:00`);
  const left = (start.getFullYear() - today.getFullYear()) * 12 + start.getMonth() - today.getMonth();
  const prog = P.debtStart ? Math.max(0, P.debtStart - cur[1]) / P.debtStart : 0;
  const next = P.steps.find(x => x[0] > iso);
  const C = v => money(v, "COP");
  const fmtD = d => new Date(`${d}T00:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
  return `<article class="card"><div class="card-h"><div><h2>Tu camino a invertir</h2><p>Según tu plan de deudas.</p></div><span class="badge info">${icon("cal")} ${esc(fmtMonth(start))}</span></div>
    <div class="rows">
      <div class="row"><span>Empiezas a invertir</span><span class="v wrap">${esc(fmtMonth(start))}${left > 0 ? ` · faltan ${esc(durationText(left))}` : ""}</span></div>
      <div class="row"><span>Deuda a fin de ${esc(fmtMonth(new Date(`${cur[0]}-15T00:00:00`)))}</span><span class="v num">${C(cur[1])}</span></div>
      ${next ? `<div class="row"><span>Lo que sigue</span><span class="v wrap">${esc(next[1])} · ${esc(fmtD(next[0]))}</span></div>` : ""}
    </div>
    <div class="meter pos" aria-label="Deuda pagada"><i data-w="${(prog * 100).toFixed(1)}"></i></div>
    <p class="muted">Llevas pagado ${pct(prog)} de ${C(P.debtStart)}.</p>
    <div class="actions"><a class="btn primary" href="#preparacion">Ver mi plan completo</a></div></article>`;
}

function alerts(R, pf) {
  const out = [], d = state.data, f = d.filing, seen = store.seen();
  if (!seen.filing) { seen.filing = f.accession; store.saveSeen(seen); }
  if (seen.filing !== f.accession) out.push({ id: `f-${f.accession}`, kind: "info", html: `Berkshire presentó su reporte 13F del trimestre al <b>${esc(fmtLong(f.report_date))}</b>. <a href="#berkshire">Ver cambios</a>` });
  const owned = new Set(pf.val.rows.map(r => r.ticker));
  for (const h of d.holdings) {
    if (!h.ticker || !owned.has(h.ticker) || !h.change || h.change === "SIN CAMBIO") continue;
    const verb = h.change === "AUMENTÓ" ? "aumentó" : h.change === "REDUJO" ? "redujo" : "abrió";
    out.push({ id: `c-${f.accession}-${h.ticker}`, kind: "info", html: `Berkshire <b>${verb}</b> su posición en ${esc(h.ticker)}, que tienes en tu portafolio. Berkshire ajusta por tamaño, impuestos o liquidez: no implica que debas copiar el movimiento.` });
  }
  const D = discipline(pf.tx), next = nextPurchases(1)[0];
  if (D.grace) out.push({ id: `due-${D.due.at(-1).toISOString().slice(0, 10)}`, kind: "warn", html: `Compra programada pendiente desde el <b>${esc(fmtDate(D.due.at(-1)))}</b>. <a href="#operar">Ir a operar</a>` });
  else if (next && (next - new Date()) / 864e5 <= 5) out.push({ id: `soon-${next.toISOString().slice(0, 10)}`, kind: "info", html: `Próxima compra programada: <b>${esc(fmtDate(next))}</b>.` });
  const age = (Date.now() - new Date(d.updated_at)) / 864e5;
  if (age > 4) out.push({ id: `stale-${d.updated_at.slice(0, 10)}`, kind: "warn", html: `Los precios tienen ${Math.floor(age)} días. La actualización automática puede estar fallando.` });
  const top = pf.val.rows[0];
  if (top && top.ticker !== "BRK-B" && top.weight > 0.4) out.push({ id: `conc-${top.ticker}`, kind: "warn", html: `${esc(top.ticker)} pesa el ${pct(top.weight)} de tu portafolio. Más del 40 % en una sola empresa es concentración alta.` });
  return out.filter(a => !isDismissed(a.id));
}

export function mount(el) {
  el.innerHTML = `<div class="alerts" id="rs-alerts"></div>
    <div id="rs-mine"></div>
    <div id="rs-live"></div>
    <div class="kpis" id="rs-kpis"></div>
    <div class="grid g-main">
      <article class="card">
        <div class="card-h"><div><h2>Proyección del plan</h2><p id="rs-proj-sub"></p></div>
          <div class="actions"><div class="seg" role="group" aria-label="Unidades"><button type="button" data-units="nominal" aria-pressed="true">Pesos de cada año</button><button type="button" data-units="real" aria-pressed="false">Pesos de hoy</button></div>
          <button type="button" class="btn sm ghost" id="rs-tbl">Ver tabla</button></div></div>
        <div class="chart"><canvas id="ch-proj" aria-label="Proyección del valor del plan después de costos e impuestos"></canvas></div>
        <div class="chart-tbl" id="rs-proj-tbl" hidden></div>
        <p class="note">La franja muestra el rango probable (8 de cada 10 escenarios simulados). Valores después de comisiones, cambio de moneda e impuestos. No es una promesa de rentabilidad.</p>
      </article>
      <div class="grid">
        <article class="card" id="rs-next"></article>
        <article class="card" id="rs-track"></article>
      </div>
    </div>
    <article class="card" id="rs-horizon"></article>`;
  el.addEventListener("click", e => {
    const u = e.target.closest("[data-units]");
    if (u) { units = u.dataset.units; el.querySelectorAll("[data-units]").forEach(b => b.setAttribute("aria-pressed", String(b === u))); render(); }
    if (e.target.closest("#rs-tbl")) { showTable = !showTable; e.target.closest("#rs-tbl").textContent = showTable ? "Ver gráfico" : "Ver tabla"; render(); }
    const x = e.target.closest("[data-dismiss]");
    if (x) { const id = x.dataset.dismiss; dismiss(id); if (id.startsWith("f-")) { const s = store.seen(); s.filing = id.slice(2); store.saveSeen(s); } render(); }
  });
}

export function render() {
  const R = compute(); if (!R) return;
  const { det, mc, p } = R, pf = portfolio(), fx = p.fx0, last = mc.bands.at(-1);
  setHTML("#rs-alerts", alerts(R, pf).map(alertBox).join(""));
  setHTML("#rs-mine", mineCard());

  // cifras clave
  const v = pf.val, hasPf = v.rows.length > 0;
  const perf = pf.perfLocal;
  const k = hasPf ? [
    kpi("Valor del portafolio", M(v.valueLocal), usd(v.valueUsd), "hero"),
    kpi("Resultado no realizado", `<span class="${tone(v.unrealizedLocal)}">${signed(v.unrealizedLocal, cur())}</span>`, `${spct(v.costLocal ? v.unrealizedLocal / v.costLocal : 0)} sobre ${M(v.costLocal)} invertidos`),
    kpi(perf?.annualized ? "Rentabilidad anual (TIR)" : "Rentabilidad acumulada", `<span class="${tone(perf?.rate)}">${spct(perf?.rate)}</span>`, perf?.annualized ? "en pesos, según tus fechas de compra" : "se anualiza al cumplir un año"),
  ] : [
    kpi(`Proyección a ${state.plan.years} años`, M(det.afterTax), `≈ ${M(det.afterTaxReal)} en pesos de hoy · después de costos e impuestos`, "hero"),
    kpi("Aporte mensual", M(monthlyLocal()), `${esc(STRATEGIES[state.plan.strategy].short)} · ${esc(p.broker.name)} · ${every(state.plan.everyMonths)}`),
    kpi("Primera compra", esc(fmtMonth(monthDate(1))), nextPurchases(1)[0] ? `programada el ${esc(fmtDate(nextPurchases(1)[0]))}` : ""),
  ];
  setHTML("#rs-live", hasPf ? liveBar(v.rows) : "");
  setHTML("#rs-kpis", k.join(""));

  // proyección
  const real = units === "real", defl = y => (real ? Math.pow(1 + p.inflation, y) : 1);
  const labels = det.yearly.map(r => (r.year === 0 ? "Inicio" : `Año ${r.year}`));
  const series = {
    p90: mc.bands.map((b, i) => b.p90 / defl(i)), p10: mc.bands.map((b, i) => b.p10 / defl(i)),
    val: det.yearly.map(r => r.afterTaxLocal / defl(r.year)), con: det.yearly.map(r => r.contribLocal / defl(r.year)),
  };
  $("#rs-proj-sub").textContent = `Al final: ${M(det.afterTax)} (rango ${M(last.p10)} – ${M(last.p90)}). Aportas en total ${M(det.contributed)}${det.withdrawn ? ` y retiras ${M(det.withdrawn)}` : ""}.`;
  $("#rs-proj-tbl").hidden = !showTable;
  $("#ch-proj").parentElement.hidden = showTable;
  if (showTable) setHTML("#rs-proj-tbl", chartTable(labels, [{ label: "Valor estimado", data: series.val }, { label: "Rango bajo", data: series.p10 }, { label: "Rango alto", data: series.p90 }, { label: "Aportado", data: series.con }], x => M(x)));
  else lineChart("ch-proj", labels, [
    { label: "Rango alto", data: series.p90, band: true, fill: "+1" },
    { label: "Rango bajo", data: series.p10, band: true },
    { label: "Valor estimado", data: series.val, color: "s1" },
    { label: "Aportado", data: series.con, color: "s2", dash: true },
  ], x => M(x), x => shortMoney(x));

  // próxima compra con su costo
  const next = nextPurchases(1)[0], amount = monthlyLocal() * state.plan.everyMonths;
  const q = quotePurchase(R, amount, Object.fromEntries(v.rows.map(r => [r.ticker, r.valueUsd])));
  setHTML("#rs-next", `<div class="card-h"><h2>Próxima compra</h2><span class="badge info">${icon("cal")} ${next ? esc(fmtDate(next)) : "—"}</span></div>
    <div class="big num">${M(amount)}</div>
    <p class="muted">${esc(STRATEGIES[state.plan.strategy].name)} en <b>${esc(p.broker.name)}</b></p>
    <div class="rows">
      <div class="row"><span>Costos de entrada</span><span class="v num">${M(q.bd.costUsd * fx)} · ${pct(q.bd.costPct, 2)}</span></div>
      <div class="row"><span>Queda invertido</span><span class="v num">${M(q.bd.investedUsd * fx)}</span></div>
    </div>
    <div class="actions"><a class="btn primary" href="#operar">Ver orden y desglose</a></div>`);

  // seguimiento del plan
  const D = discipline(pf.tx);
  const months = Math.round((monthDate(1) - new Date()) / (30.44 * 864e5));
  if (!D.due.length && !pf.tx.length) {
    setHTML("#rs-track", `<div class="card-h"><h2>Seguimiento</h2><span class="badge">Plan programado</span></div>
      <p>Tu primera compra está programada para <b>${esc(fmtMonth(monthDate(1)))}</b>${months > 0 ? `, en ${durationText(months)}` : ""}.</p>
      <p class="muted">Antes de esa fecha: termina de pagar tus deudas y completa tu fondo de emergencia. <a href="#preparacion">Ver mi plan de deudas</a></p>`);
  } else {
    const dueCount = D.due.length - (D.grace ? 1 : 0);
    const expected = state.plan.initial + monthlyLocal() * state.plan.everyMonths * dueCount;
    const actual = v.costLocal;
    const ratio = expected > 0 ? actual / expected : 1;
    const st = ratio >= 0.95 ? ["pos", "Al día"] : ratio >= 0.6 ? ["warn", "Algo atrasado"] : ["neg", "Atrasado"];
    setHTML("#rs-track", `<div class="card-h"><h2>Seguimiento</h2><span class="badge ${st[0]}">${st[1]}</span></div>
      <div class="rows">
        <div class="row"><span>Invertido vs. lo que pedía el plan</span><span class="v num">${M(actual)} / ${M(expected)}</span></div>
        <div class="row"><span>Compras a tiempo seguidas</span><span class="v num">${D.streak}</span></div>
        <div class="row"><span>Compras omitidas</span><span class="v num ${D.missed ? "neg" : ""}">${D.missed}</span></div>
      </div>
      <div class="meter ${st[0]}"><i data-w="${Math.min(100, ratio * 100)}"></i></div>`);
  }

  // horizonte
  const goalT = state.plan.goal > 0 ? Sim.solveMonths(R.assets, p, state.plan.goal) : null;
  const evs = det.wdEvents;
  setHTML("#rs-horizon", `<div class="card-h"><div><h2>Horizonte del plan</h2><p>${esc(fmtMonth(monthDate(1)))} – ${esc(fmtMonth(monthDate(planMonths())))} · ${state.plan.years} años</p></div><a class="btn sm" href="#plan">${evs.length ? "Editar retiros" : "Planear un retiro"}</a></div>
    ${horizon(R, { goalT })}
    ${evs.length ? `<div class="rows">${evs.map((e, i) => `<div class="row"><span><span class="dot-n">${i + 1}</span>${esc(fmtMonth(monthDate(e.t)))}<small>vendes ${M(e.gross)} · impuesto a apartar ${M(e.tax)} · costos ${M(e.cost)}</small></span><span class="v num">${M(e.net)}<small>recibes</small></span></div>`).join("")}
      <div class="row total"><span>Valor al final del plan</span><span class="v num">${M(det.afterTax)}</span></div></div>` : `<p class="muted">Sin retiros planeados: todo se reinvierte hasta el final.</p>`}`);
}
