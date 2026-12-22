// Universo: todo tu dinero mes a mes, de dic 2026 hasta que pagas el apto. Lo registrado (Mes a mes) + la proyección
// con la fecha de entrega y el escenario. Las mismas cifras que usa el resto de la app.
import { center } from "../core/model.js";
import { GROUPS, ymAdd } from "../core/ledger.js";
import { esc } from "../lib/format.js";
import { setHTML } from "../lib/dom.js";
import { COP, mm } from "./shared.js";
import { VS, uni, controls, bindControls, verdict, bolsas, monthDetail, phaseTag, ymLong } from "./apto.js";

export function mount(el) {
  el.innerHTML = `<section class="term-head"><div><span class="eyebrow">Dic 2026 → hasta que pagas el apto</span><h2>Tu universo</h2></div></section>
    <div id="u-ctl"></div>
    <div class="grid g2"><article class="card" id="u-ver"></article><article class="card" id="u-bol"></article></div>
    <article class="card" id="u-list"></article>`;
  bindControls(el, render);
}

const r1000 = v => COP(Math.round(v / 1000) * 1000);
function histDetail(r) {
  const by = {};
  for (const b of r.blocks) for (const it of b.items) if (!it.x) by[it.group] = (by[it.group] || 0) + it.real;
  return `<div class="rows">
    ${r.blocks.map(b => `<div class="row"><span>+ ${esc(b.tit)} <small>${esc(b.f)}</small></span><span class="v num">${r1000(b.netoReal)}</span></div>`).join("")}
    ${Object.entries(by).filter(([g]) => g !== "ti").map(([g, v]) => `<div class="row"><span>− ${esc(GROUPS[g])}</span><span class="v num">${r1000(v)}</span></div>`).join("")}
    <div class="row total"><span>Para ti</span><span class="v num">${r1000(r.ti + r.tiX)}</span></div>
    <div class="row"><span><small>Saldos · deuda ${mm(r.tot)} · vivienda ${mm(r.fv)} · Fiducuenta ${mm(r.fidu)} · cesantías ${mm(r.ces)} · Mutuo ${mm(r.mutuo)} · FEBANC ${mm(r.feb)} · SVA ${mm(r.sva)}</small></span><span></span></div>
    <div class="row"><span><a href="#mes?ym=${r.ym}">Abrir ${esc(r.lab.toLowerCase())} en Mes a mes</a></span><span></span></div></div>`;
}

export function render() {
  const L = uni(); if (!L) return;
  setHTML("#u-ctl", controls("u-c"));
  setHTML("#u-ver", `<div class="card-h"><div><h2>¿Te alcanza para el apto?</h2><p>Escenario ${esc(L.apt.S.n.toLowerCase())}.</p></div></div>${verdict(L)}`);
  const last = L.byYM["2030-12"];
  setHTML("#u-bol", `<div class="card-h"><div><h2>Dónde está cada peso</h2><p>A diciembre de 2030 (estimado).</p></div></div>${bolsas(last)}`);
  const end = ymAdd(L.apt.entrega, L.apt.NC + 14), today = center().now.ym;
  const rows = L.rows.filter(r => r.ym <= (end > "2030-12" ? end : "2030-12"));
  setHTML("#u-list", `<div class="card-h"><div><h2>Mes a mes</h2><p>Hasta dic 2028 es tu plan con lo que registras; desde 2029, proyección.${VS.c !== "b" ? " Escenario de prueba." : ""}</p></div></div>
    <div class="mm-list">${rows.map(r => {
      const pa = (r.apto || []).reduce((s, a) => s + a[1], 0), free = r.fv + r.fidu + (r.ym >= "2029-04" ? r.mutuo : 0) + r.svaFree + (r.inv || 0);
      return `<details class="mmr${r.ym === today ? " now" : ""}"><summary><span><b>${esc(ymLong(r.ym))}</b> ${r.src === "plan" ? `<span class="badge">plan</span>` : ""}${phaseTag(r)}
        <small>Para ti ${mm(r.ti + r.tiX)}${pa ? ` · apto ${mm(pa)}` : ""}${r.tot >= 1 ? ` · debes ${mm(r.tot)}` : ""}${r.invest ? ` · inviertes ${mm(r.invest)}` : r.paused ? " · inversión en pausa" : ""}</small></span>
        <span class="mv num">${mm(free)}<small>libre</small></span></summary>${r.src === "plan" ? histDetail(r) : monthDetail(r)}</details>`;
    }).join("")}</div>`);
}
