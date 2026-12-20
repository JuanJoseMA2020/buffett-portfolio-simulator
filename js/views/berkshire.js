// Portafolio de Berkshire Hathaway según el último reporte 13F a la SEC.
import { state, universe, compute, offHigh, nameOf } from "../core/model.js";
import { esc, usd, pct, spct, fmtLong, parseISO } from "../lib/format.js";
import { setHTML, icon, $ } from "../lib/dom.js";

const CHANGE = {
  "AUMENTÓ": c => `<span class="badge pos">${icon("up")} Compró más${c ? ` ${pct(Math.abs(c))}` : ""}</span>`,
  "REDUJO": c => `<span class="badge neg">${icon("down")} Vendió parte${c ? ` ${pct(Math.abs(c))}` : ""}</span>`,
  "NUEVA": () => `<span class="badge info">${icon("plus")} Nueva</span>`,
};
const changeBadge = (c, cp) => (CHANGE[c] ? CHANGE[c](cp) : `<span class="badge">Sin cambio</span>`);
let filter = "all";

export function mount(el) {
  el.innerHTML = `<article class="card" id="bk-intro"></article>
    <div class="kpis" id="bk-kpis"></div>
    <article class="card"><div class="card-h"><div><h2>Posiciones</h2><p>Ordenadas por peso. Clases de una misma empresa agrupadas.</p></div>
      <div class="seg" role="group" aria-label="Filtro"><button type="button" data-f="all" aria-pressed="true">Todas</button><button type="button" data-f="changed" aria-pressed="false">Con cambios</button><button type="button" data-f="mine" aria-pressed="false">En mi plan</button></div></div>
      <div class="tbl-wrap" id="bk-table"></div>
      <p class="note">«Creció al año» es el crecimiento anual compuesto del precio con dividendos reinvertidos (10 años, o 5 si no hay más historia). Resultados pasados no garantizan los futuros. «Frente a su máximo» compara el precio con el cierre mensual más alto de 12 meses; no es una señal de compra.</p>
    </article>
    <article class="card" id="bk-exited"></article>`;
  el.addEventListener("click", e => {
    const b = e.target.closest("[data-f]"); if (!b) return;
    filter = b.dataset.f;
    el.querySelectorAll("[data-f]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    renderTable();
  });
}

export function render() {
  const d = state.data, f = d.filing, u = universe();
  setHTML("#bk-intro", `<div class="card-h"><div><h2>El legado de Warren Buffett</h2></div><a class="btn sm ghost" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${icon("ext")} Reporte en la SEC</a></div>
    <p>Warren Buffett murió el 1 de diciembre de 2026, a los 96 años. Construyó Berkshire Hathaway durante casi 60 años. Desde enero de 2026 la dirige Greg Abel, el sucesor que él eligió, con su equipo de inversión.</p>
    <p>Estas son las acciones de EE. UU. que Berkshire reportó a la SEC (formulario 13F) para el trimestre que terminó el <b>${esc(fmtLong(parseISO(f.report_date)))}</b>, publicado el ${esc(fmtLong(parseISO(f.filing_date)))}. Los reportes salen unos 45 días después de cada trimestre, así que muestran decisiones ya tomadas, no en tiempo real.</p>`);
  const changed = u.filter(a => a.change && a.change !== "SIN CAMBIO").length;
  const top5 = u.slice(0, 5).reduce((s, a) => s + a.weight, 0);
  setHTML("#bk-kpis", [
    `<div class="kpi hero"><span class="kpi-l">Valor reportado</span><span class="kpi-v num">${usd(d.total_value_usd / 1e9, 0)} mil M</span><span class="kpi-s">${u.length} empresas con precio disponible</span></div>`,
    `<div class="kpi"><span class="kpi-l">Concentración</span><span class="kpi-v num">${pct(top5)}</span><span class="kpi-s">en las 5 más grandes</span></div>`,
    `<div class="kpi"><span class="kpi-l">Cambios del trimestre</span><span class="kpi-v num">${changed}</span><span class="kpi-s">${(d.exited || []).length} posiciones vendidas por completo</span></div>`,
  ].join(""));
  renderTable();
  const ex = d.exited || [];
  setHTML("#bk-exited", ex.length ? `<h2>Vendidas por completo este trimestre</h2><ul class="plain">${ex.map(h => `<li>${esc(nameOf(h.ticker, h.issuer))}${h.ticker ? ` (${esc(h.ticker)})` : ""}</li>`).join("")}</ul>` : `<h2>Vendidas por completo</h2><p class="muted">Ninguna en el último trimestre.</p>`);
}

function renderTable() {
  const R = compute(), mine = new Set((R?.assets || []).map(a => a.ticker));
  let u = universe().map((a, i) => ({ ...a, rank: i + 1 }));
  if (filter === "changed") u = u.filter(a => a.change && a.change !== "SIN CAMBIO");
  if (filter === "mine") u = u.filter(a => mine.has(a.ticker));
  const brkNote = filter === "mine" && mine.has("BRK-B") ? `<p class="muted">Tu plan compra BRK-B: una acción de Berkshire contiene todas estas posiciones y sus negocios propios.</p>` : "";
  setHTML("#bk-table", u.length ? `<table class="tbl"><thead><tr><th scope="col">#</th><th scope="col">Empresa</th><th scope="col" class="r">Peso</th><th scope="col">Último trimestre</th><th scope="col" class="r">Precio</th><th scope="col" class="r">Creció al año</th><th scope="col" class="r">Dividendo</th><th scope="col" class="r">Frente a su máximo</th></tr></thead>
    <tbody>${u.map(a => {
      const m = a.market, g = m.cagr_10y ?? m.cagr_5y, oh = offHigh(a.ticker);
      return `<tr class="${mine.has(a.ticker) ? "mine" : ""}"><td class="num">${a.rank}</td><td><span class="tk">${esc(a.ticker)}</span> ${esc(a.name)}${a.also.length ? ` <small class="muted">+ ${a.also.map(esc).join(", ")}</small>` : ""}</td>
        <td class="r num">${pct(a.weight, 1)}</td><td>${changeBadge(a.change, a.change_pct)}</td><td class="r num">${usd(m.price)}</td>
        <td class="r num">${g != null ? `${pct(g, 1)} <small class="muted">${m.cagr_10y != null ? "10 a" : "5 a"}</small>` : "—"}</td><td class="r num">${pct(m.div_yield, 1)}</td><td class="r num">${oh != null ? spct(oh, 0) : "—"}</td></tr>`;
    }).join("")}</tbody></table>` : `${brkNote || `<p class="muted">Sin posiciones para este filtro.</p>`}`);
}
