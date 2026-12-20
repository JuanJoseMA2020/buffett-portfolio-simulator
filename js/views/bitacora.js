// Bitácora: notas con estado de ánimo, compras, ventas, logros y reportes de Berkshire en una sola línea de tiempo.
import { state, portfolio, discipline, nameOf, priceOf } from "../core/model.js";
import { esc, usd, pct, spct, tone, num, fmtDate, fmtMonth, parseISO, todayISO } from "../lib/format.js";
import { setHTML, icon, $, kpi, toast } from "../lib/dom.js";
import { store, uid } from "../lib/store.js";
import { MOODS } from "./operar.js";
import { M } from "./shared.js";
import { journey } from "../core/journey.js";
import { DEBTS } from "../core/ledger.js";

const moodName = k => MOODS.find(m => m[0] === k)?.[1];
let noteMood = null, filter = "all";

export function mount(el) {
  el.innerHTML = `<div class="kpis" id="bt-kpis"></div>
    <div class="grid g-main">
      <article class="card"><div class="card-h"><div><h2>Línea de tiempo</h2></div>
        <label class="field inline">Mostrar<select id="bt-filter"><option value="all">Todo</option><option value="buy">Compras</option><option value="sell">Ventas</option><option value="note">Notas</option><option value="milestone">Logros</option><option value="brk">Reportes de Berkshire</option></select></label></div>
        <ol class="feed" id="bt-feed"></ol></article>
      <div class="grid">
        <article class="card"><div class="card-h"><div><h2>Nueva nota</h2><p>Escribe qué piensas y sientes. Releerla en la próxima caída ayuda a no vender.</p></div></div>
          <form id="bt-form" novalidate>
            <div class="moods" role="radiogroup" aria-label="Estado de ánimo">${MOODS.map(([k, t]) => `<button type="button" class="mood" data-mood="${k}" role="radio" aria-checked="false">${t}</button>`).join("")}</div>
            <label class="field">Nota<textarea id="bt-text" rows="4" maxlength="1200" placeholder="Ej.: El mercado cayó 10 % esta semana. Sigo con el plan porque…"></textarea></label>
            <button type="submit" class="btn primary">Guardar nota</button>
          </form></article>
        <article class="card" id="bt-insight"></article>
      </div>
    </div>`;
  $("#bt-filter", el).addEventListener("change", e => { filter = e.target.value; render(); });
  el.addEventListener("click", e => {
    const m = e.target.closest("[data-mood]");
    if (m && m.closest("#bt-form")) {
      noteMood = noteMood === m.dataset.mood ? null : m.dataset.mood;
      el.querySelectorAll("#bt-form [data-mood]").forEach(b => b.setAttribute("aria-checked", String(b.dataset.mood === noteMood)));
    }
    const d = e.target.closest("[data-del-log]");
    if (d && confirm("¿Borrar esta nota?")) { store.saveLog(store.log().filter(x => x.id !== d.dataset.delLog)); render(); }
  });
  $("#bt-form", el).addEventListener("submit", e => {
    e.preventDefault();
    const text = $("#bt-text").value.trim().slice(0, 1200);
    if (!text) { toast("Escribe algo en la nota"); return; }
    const log = store.log(); log.push({ id: uid(), kind: "note", date: new Date().toISOString(), mood: noteMood, text }); store.saveLog(log);
    $("#bt-text").value = ""; noteMood = null;
    el.querySelectorAll("#bt-form [data-mood]").forEach(b => b.setAttribute("aria-checked", "false"));
    toast("Nota guardada"); render();
  });
}

/** Agrupa movimientos por lote de registro (una compra con varias órdenes cuenta como una). */
function batches(txs, fx) {
  const map = new Map();
  for (const t of txs) {
    const key = t.batch || `${t.type}-${t.date}`;
    const b = map.get(key) || { key, type: t.type, date: t.date, items: [], usd: 0, local: 0, value: 0 };
    const amt = t.shares * t.price;
    b.items.push(t);
    b.usd += t.type === "buy" ? amt + t.fee : amt - t.fee;
    b.local += (t.type === "buy" ? amt + t.fee : amt - t.fee) * (t.fx || fx);
    b.value += t.shares * (priceOf(t.ticker) ?? t.price);
    if (t.date < b.date) b.date = t.date;
    map.set(key, b);
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function render() {
  const pf = portfolio(), log = store.log(), bs = batches(pf.tx, pf.fx), D = discipline(pf.tx);
  const byBatch = new Map(log.filter(e => e.batch).map(e => [e.batch, e]));
  const ev = [];
  for (const b of bs) ev.push({ kind: b.type, date: b.date, b, e: byBatch.get(b.key), ret: b.type === "buy" && b.usd ? b.value / b.usd - 1 : null });
  log.filter(e => e.kind === "note").forEach(e => ev.push({ kind: "note", date: e.date.slice(0, 10), e }));
  // logros
  let n = 0, cum = 0, ti = 0;
  const TH = [100, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
  for (const b of bs.filter(x => x.type === "buy")) {
    n++; cum += b.usd;
    if (n === 1) ev.push({ kind: "milestone", date: b.date, title: "Primera compra", text: "El paso más difícil. Desde aquí trabaja el tiempo." });
    if ([6, 12, 24, 36, 60, 96].includes(n)) ev.push({ kind: "milestone", date: b.date, title: `${n} compras`, text: "La constancia pesa más que el momento de entrada." });
    while (ti < TH.length && cum >= TH[ti]) { ev.push({ kind: "milestone", date: b.date, title: `${usd(TH[ti], 0)} invertidos`, text: `≈ ${M(TH[ti] * pf.fx)} al dólar de hoy.` }); ti++; }
  }
  // hitos de tu plan de deudas que marcaste como hechos
  const J = journey();
  // hitos del plan que ya pasaron, calculados con lo que registras en Mes a mes
  if (J.has) {
    const L = J.L, today = todayISO().slice(0, 7), endOf = ym => `${ym}-28`;
    for (const d of DEBTS) { const r = L.rows.find(x => x.bal[d.k] < 1); if (r && r.ym <= today) ev.push({ kind: "milestone", date: endOf(r.ym), title: `${d.short} pagado`, text: "Una deuda menos." }); }
    if (L.debtFree && L.debtFree <= today) ev.push({ kind: "milestone", date: endOf(L.debtFree), title: "Sin deudas", text: "Desde aquí tu plata trabaja para ti." });
    if (L.fundReady && L.fundReady <= today) ev.push({ kind: "milestone", date: endOf(L.fundReady), title: "Fondo de emergencias completo", text: "Ya puedes invertir lo que sobra de tu 20 %." });
  }
  // reporte de Berkshire
  const f = state.data.filing, owned = new Set(pf.val.rows.map(r => r.ticker));
  const moves = state.data.holdings.filter(h => h.ticker && h.change && h.change !== "SIN CAMBIO").sort((a, b) => (owned.has(b.ticker) - owned.has(a.ticker)) || b.weight - a.weight).slice(0, 6);
  if (moves.length) ev.push({ kind: "brk", date: f.filing_date, title: `Reporte de Berkshire (trimestre al ${fmtDate(f.report_date)})`, list: moves.map(h => `${h.change === "AUMENTÓ" ? "Compró más" : h.change === "REDUJO" ? "Vendió parte de" : "Nueva posición:"} ${nameOf(h.ticker, h.issuer)} (${h.ticker})${owned.has(h.ticker) ? " · la tienes" : ""}`) });
  ev.sort((a, b) => b.date.localeCompare(a.date));

  const first = bs.find(b => b.type === "buy"), days = first ? Math.max(0, Math.round((parseISO(todayISO()) - parseISO(first.date)) / 864e5)) : 0;
  const notes = log.filter(e => e.kind === "note").length;
  setHTML("#bt-kpis", [
    kpi("Días invirtiendo", first ? num(days, 0) : "0", first ? `desde ${fmtDate(first.date)}` : J.has ? `empiezas en ${fmtMonth(new Date(`${J.start}-15T00:00:00`))}` : "empieza con tu primera compra", "hero"),
    kpi("Compras a tiempo", `${D.streak}`, D.due.length ? `seguidas · ${D.missed} sin registrar de ${D.due.length} programadas` : "aún no hay compras programadas vencidas"),
    kpi("Notas", String(notes), notes ? "tu registro de decisiones" : "escribe la primera"),
  ].join(""));

  const shown = ev.filter(x => filter === "all" || x.kind === filter);
  setHTML("#bt-feed", shown.length ? shown.map(x => {
    const d = `<time datetime="${esc(x.date)}">${esc(fmtDate(x.date))}</time>`, mood = x.e?.mood ? `<span class="badge">${esc(moodName(x.e.mood))}</span>` : "";
    if (x.kind === "buy" || x.kind === "sell") {
      const b = x.b, verb = x.kind === "buy" ? "Compraste" : "Vendiste";
      return `<li class="ev ${x.kind}"><span class="ev-ic">${icon(x.kind === "buy" ? "plus" : "down")}</span><div><div class="ev-h">${d}${mood}</div>
        <b>${verb} ${b.items.map(t => esc(t.ticker)).join(", ")} por ${usd(b.usd)}</b><small>${M(b.local)} · ${b.items.length} ${b.items.length === 1 ? "orden" : "órdenes"}</small>
        ${x.e?.text ? `<blockquote>${esc(x.e.text)}</blockquote>` : ""}
        ${x.ret != null ? `<small>Desde entonces: <span class="${tone(x.ret)}">${spct(x.ret)}</span> en dólares</small>` : ""}</div></li>`;
    }
    if (x.kind === "note") return `<li class="ev note"><span class="ev-ic">${icon("book")}</span><div><div class="ev-h">${d}${mood}<button type="button" class="x" data-del-log="${esc(x.e.id)}" aria-label="Borrar nota">${icon("x")}</button></div><blockquote>${esc(x.e.text)}</blockquote></div></li>`;
    if (x.kind === "brk") return `<li class="ev brk"><span class="ev-ic">${icon("building")}</span><div><div class="ev-h">${d}</div><b>${esc(x.title)}</b><ul class="plain">${x.list.map(t => `<li>${esc(t)}</li>`).join("")}</ul></div></li>`;
    return `<li class="ev milestone"><span class="ev-ic">${icon("check")}</span><div><div class="ev-h">${d}</div><b>${esc(x.title)}</b><small>${esc(x.text)}</small></div></li>`;
  }).join("") : `<li class="empty">${icon("book")}<p>Sin eventos todavía. Tacha lo que haces en <a href="#mes">Mes a mes</a>, registra una compra en Operar o escribe una nota.</p></li>`);

  // patrón por estado de ánimo
  const groups = {};
  ev.filter(x => x.kind === "buy" && x.e?.mood && x.ret != null).forEach(x => { (groups[x.e.mood] ||= []).push(x.ret); });
  const rows = Object.entries(groups).map(([k, a]) => [k, a.reduce((s, v) => s + v, 0) / a.length, a.length]).sort((a, b) => b[1] - a[1]);
  setHTML("#bt-insight", `<h2>Tus compras según cómo te sentías</h2>${rows.length >= 2
    ? `<div class="rows">${rows.map(([k, a, c]) => `<div class="row"><span>${esc(moodName(k))} <small class="muted">${c} ${c === 1 ? "compra" : "compras"}</small></span><span class="v num ${tone(a)}">${spct(a)}</span></div>`).join("")}</div>
      <p class="note">${["nervous", "doubt"].includes(rows[0][0]) ? "Lo habitual: las compras que se sienten incómodas suelen ser las mejores." : rows.at(-1)[0] === "euphoric" ? "La euforia suele llegar cuando los precios ya subieron." : "Sigue registrando para ver un patrón más claro."} Con pocas compras el patrón aún no es concluyente.</p>`
    : `<p class="muted">Cuando registres compras con distintos estados de ánimo, aquí verás cuáles te han rendido más.</p>`}`);
}
