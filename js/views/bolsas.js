// Tus bolsas y tu 20 %: dónde está cada peso (libre o amarrado) y cómo se reparte el ahorro entre
// Mutuo, fondo de emergencias e inversión. Los dos ajustes de aquí cambian toda la app.
import { center, saveRecords, portfolio } from "../core/model.js";
import { ymAdd } from "../core/ledger.js";
import { esc, pct, ymOf } from "../lib/format.js";
import { setHTML, $, toast } from "../lib/dom.js";
import { COP, ymLabel } from "./shared.js";

export function mount(el) {
  el.innerHTML = `<article class="card" id="bl-table"></article>
    <div class="grid g2"><article class="card" id="bl-rules"></article><article class="card" id="bl-sched"></article></div>`;
  el.addEventListener("change", e => {
    const f = e.target.closest("#bl-form"); if (!f) return;
    const share = +f.elements.share.value, months = +f.elements.months.value;
    saveRecords(r => { r.params.investShare = share; r.params.fundMonths = months; });
    toast("Ajuste guardado: todo se recalculó"); render();
  });
  el.addEventListener("input", e => { if (e.target.name === "share") $("#bl-share-o").textContent = `${e.target.value} %`; });
}

export function render() {
  const L = center(); if (!L) return;
  const now = L.now, today = ymOf(new Date()), inv = portfolio().val.valueLocal || 0;
  const cols = [["Hoy", now], ["Dic 2028", L.byYM["2028-12"]], ["Dic 2030", L.byYM["2030-12"]]];
  let cum = 0; const invAt = {}; for (const r of L.rows) { cum += r.invest; invAt[r.ym] = cum; }
  const lines = [
    ["Fiducuenta", "fidu", "Aquí vive tu fondo de emergencias; lo de encima queda libre"],
    ["Mutuo", "mutuo", "Amarrado hasta abr 2029 (falta confirmar si es todo o por aporte)"],
    ["Fondo de vivienda", "fv", "Solo para el apartamento"],
    ["Cesantías", "ces", "Solo vivienda o educación"],
    ["FEBANC", "feb", "Te lo devuelven al retirarte (mar 2028)"],
    ["Protección SVA", "sva", "Cada bono queda 3 años"],
  ];
  setHTML("#bl-table", `<div class="card-h"><div><h2>Dónde está cada peso</h2><p>Hoy según tus registros; lo demás es proyección (estimado).</p></div></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Bolsa</th>${cols.map(([t]) => `<th scope="col" class="r">${t}</th>`).join("")}</tr></thead><tbody>
      ${lines.map(([n, k, note]) => `<tr><td>${esc(n)}<small class="muted">${esc(note)}</small></td>${cols.map(([, r]) => `<td class="r num">${COP(r[k])}</td>`).join("")}</tr>`).join("")}
      <tr><td>Inversión<small class="muted">Hoy: valor de mercado. Futuro: lo aportado (sin rendimientos)</small></td><td class="r num">${COP(inv)}</td><td class="r num">${COP(invAt["2028-12"] || 0)}</td><td class="r num">${COP(invAt["2030-12"] || 0)}</td></tr>
      <tr class="total"><td>Deudas</td>${cols.map(([, r]) => `<td class="r num">${r.tot < 1 ? "0" : `−${COP(r.tot)}`}</td>`).join("")}</tr>
    </tbody></table></div>
    <p class="note">Meta del fondo de emergencias hoy: ${COP(now.T)} (${now.ym < "2028-03" ? "4 M mientras tienes deudas" : now.ym <= "2028-12" ? "3 meses de tu 50 %" : `${L.rec.params.fundMonths} meses de tu 50 %`}).</p>`);

  const P = L.rec.params;
  setHTML("#bl-rules", `<div class="card-h"><div><h2>Cómo se reparte tu 20 %</h2><p>Tu regla: el 20 % es diverso. Mutuo, fondo de emergencias e inversión.</p></div></div>
    <ol class="prose">
      <li><b>Mutuo</b> hasta el tope donde el banco pone 50 % encima (163.000 por quincena en 2028). Ninguna inversión rinde eso: no se toca.</li>
      <li><b>Fondo de emergencias</b> en la Fiducuenta: 3 meses de tu 50 % en 2028; luego la meta que elijas abajo.</li>
      <li><b>Inversión</b>: lo que sobra cuando el fondo está completo y no debes nada.</li>
    </ol>
    <form class="form one" id="bl-form" novalidate>
      <label class="field"><span>De lo que sobra, a inversión <span class="out" id="bl-share-o">${P.investShare} %</span></span><input type="range" name="share" min="0" max="100" step="10" value="${P.investShare}"><span class="hint">El resto se queda en la Fiducuenta (sirve para el apartamento)</span></label>
      <label class="field">Meta del fondo de emergencias desde 2029<select name="months">${[3, 4, 5, 6, 9, 12].map(m => `<option value="${m}" ${m === P.fundMonths ? "selected" : ""}>${m} meses de tu 50 %${m === 6 ? " (tu plan)" : ""}</option>`).join("")}</select></label>
    </form>`);

  const from = today < "2028-01" ? "2028-01" : today;
  const next = []; for (let i = 0; i < 24; i++) { const r = L.byYM[ymAdd(from, i)]; if (r) next.push(r); }
  setHTML("#bl-sched", `<div class="card-h"><div><h2>Cuánto inviertes cada mes</h2><p>Desde ${esc(ymLabel(from))}. Cambia solo si registras algo distinto al plan.</p></div></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Mes</th><th scope="col" class="r">Inviertes</th><th scope="col">Por qué</th></tr></thead><tbody>
    ${next.map(r => `<tr><td>${esc(ymLabel(r.ym))}</td><td class="r num">${r.invest ? COP(r.invest) : "—"}</td><td><small>${r.tot >= 1 ? "Aún hay deuda" : r.invest ? "Fondo completo" : r.fidu >= r.T ? (P.investShare ? "Fondo listo: inviertes desde el mes siguiente" : "Elegiste 0 % a inversión") : `Llenando el fondo (${pct(Math.min(1, r.fidu / (r.T || 1)))} de ${COP(r.T)})`}</small></td></tr>`).join("")}
    </tbody></table></div>`);
}
