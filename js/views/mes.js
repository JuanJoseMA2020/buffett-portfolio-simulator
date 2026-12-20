// Mes a mes: tu plan quincena a quincena. Tachas lo que haces, corriges montos reales, actualizas tu colilla,
// y registras saldos o abonos extra. Cada cambio recalcula deudas, ahorro e inversión en toda la app.
import { center, saveRecords } from "../core/model.js";
import { DEBTS, GROUPS, isNomina, ymAdd, usedOf, pendingAdjust } from "../core/ledger.js";
import { esc, pct, ymOf } from "../lib/format.js";
import { setHTML, icon, $, $$, toast } from "../lib/dom.js";
import { COP, ymLabel } from "./shared.js";
import { monthDetail, bolsas, phaseTag, ymLong } from "./apto.js";

let cur = null;
const FIRST = "2026-12", LAST = "2030-12";
const ORDER = ["fijos", "deudas", "ahorro", "apto", "ti"];
const KIND = b => (isNomina(b) ? "Quincena" : /Prima/.test(b.tit) ? "Prima" : /Bono/.test(b.tit) ? "Bono" : "Otro ingreso");
const months = () => { const out = []; for (let ym = FIRST; ym <= LAST; ym = ymAdd(ym, 1)) out.push(ym); return out; };
const parse = v => { const n = parseFloat(String(v).replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? Math.round(n) : null; };
const vs = (real, plan, invert = false) => {
  const d = real - plan; if (Math.abs(d) < 100) return `<small class="muted">= plan</small>`;
  const good = invert ? d < 0 : d > 0;
  return `<small class="${good ? "pos" : "neg"}">${d > 0 ? "+" : "−"}${COP(Math.abs(d))} vs plan</small>`;
};

export function mount(el) {
  el.innerHTML = `<div class="mnav"><button type="button" class="iconbtn" id="m-prev" aria-label="Mes anterior">‹</button>
      <div class="mchips" id="m-chips" role="tablist" aria-label="Meses"></div>
      <button type="button" class="iconbtn" id="m-next" aria-label="Mes siguiente">›</button></div>
    <div id="m-body"></div>`;
  $("#m-chips", el).addEventListener("click", e => { const b = e.target.closest("[data-ym]"); if (b) { cur = b.dataset.ym; render(); } });
  $("#m-prev", el).addEventListener("click", () => { if (cur > FIRST) { cur = ymAdd(cur, -1); render(); } });
  $("#m-next", el).addEventListener("click", () => { if (cur < LAST) { cur = ymAdd(cur, 1); render(); } });

  el.addEventListener("click", e => {
    const ed = e.target.closest("[data-edit-amt]");
    if (ed) {
      const key = ed.dataset.editAmt, plan = +ed.dataset.plan, real = +ed.dataset.real;
      ed.outerHTML = `<span class="amt-edit"><input type="number" inputmode="numeric" min="0" step="1" value="${real}" data-amt="${esc(key)}" data-plan="${plan}" aria-label="Monto real"><button type="button" class="btn sm" data-amt-ok="${esc(key)}">OK</button></span>`;
      $(`[data-amt="${CSS.escape(key)}"]`)?.focus();
      return;
    }
    const ok = e.target.closest("[data-amt-ok]");
    if (ok) { commitAmt($(`[data-amt="${CSS.escape(ok.dataset.amtOk)}"]`)); return; }
    const reset = e.target.closest("[data-amt-reset]");
    if (reset) { saveRecords(r => { delete r.amt[reset.dataset.amtReset]; }); toast("Volvió al monto del plan"); render(); return; }
    const cv = e.target.closest("[data-cover]");
    if (cv) { saveRecords(r => { r.cover[cv.dataset.cover] = cv.dataset.to; }); toast("Listo: el plan se ajustó"); render(); return; }
    const df = e.target.closest("[data-diff]");
    if (df) { saveRecords(r => { r.diff[df.dataset.diff] = df.dataset.to; }); render(); return; }
    const nr = e.target.closest("[data-nom-reset]");
    if (nr) { saveRecords(r => { delete r.nom[nr.dataset.nomReset]; delete r.diff[nr.dataset.nomReset]; }); toast("Colilla del plan restablecida"); render(); return; }
    const ns = e.target.closest("[data-nom-save]");
    if (ns) { saveNom(ns.dataset.nomSave); return; }
    const xr = e.target.closest("[data-x-del]");
    if (xr) { saveRecords(r => { r.extra = r.extra.filter(x => x.id !== xr.dataset.xDel); }); render(); return; }
    if (e.target.closest("#m-x-add")) { addExtra(); return; }
    if (e.target.closest("#m-bal-save")) { saveBal(); return; }
  });
  el.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("[data-amt]")) { e.preventDefault(); commitAmt(e.target); } });
  el.addEventListener("change", e => {
    if (e.target.matches("[data-neto]")) {
      const v = parse(e.target.value), k = e.target.dataset.neto, plan = +e.target.dataset.plan;
      saveRecords(r => { if (v == null || v === plan) delete r.neto[k]; else r.neto[k] = v; }); render();
    }
  });
}

function commitAmt(inp) {
  if (!inp) return;
  const v = parse(inp.value), key = inp.dataset.amt, plan = +inp.dataset.plan;
  saveRecords(r => { if (v == null || v === plan) delete r.amt[key]; else { r.amt[key] = v; r.checks[key] = 1; } });
  toast(v == null || v === plan ? "Monto del plan" : "Monto real guardado. Todo se recalculó");
  render();
}
function saveNom(bk) {
  const rows = $$(`[data-nom="${CSS.escape(bk)}"]`).map(i => [i.dataset.c, -Math.abs(parse(i.value) ?? 0) * (i.dataset.sign === "+" ? -1 : 1)]);
  saveRecords(r => { r.nom[bk] = rows; });
  toast("Colilla guardada. Todo se recalculó"); render();
}
function addExtra() {
  const f = $("#m-x-form"), a = parse(f.elements.a.value);
  if (!a) { toast("Escribe el monto"); return; }
  const kind = f.elements.kind.value, debt = kind === "abono" ? f.elements.debt.value : null;
  const sign = f.elements.kind.selectedOptions[0].dataset.sign === "-" ? -1 : 1;
  saveRecords(r => { r.extra.push({ id: Math.random().toString(36).slice(2, 12), ym: cur, kind: kind.replace(/-out$/, ""), debt, a: a * sign, note: f.elements.note.value.slice(0, 80) }); });
  toast("Movimiento guardado"); render();
}
function saveBal() {
  const f = $("#m-bal-form"), out = {};
  for (const k of ["tc", "c3", "c2", "c1", "fidu", "mutuo"]) { const v = f.elements[k]?.value; if (v !== "" && v != null) { const n = parse(v); if (n != null) out[k] = n; } }
  saveRecords(r => { if (Object.keys(out).length) r.bal[cur] = out; else delete r.bal[cur]; });
  toast(Object.keys(out).length ? "Saldos reales guardados: el plan se ajustó" : "Saldos reales borrados"); render();
}

export function render() {
  const L = center(); if (!L) return;
  const today = ymOf(new Date());
  const want = new URLSearchParams(location.hash.split("?")[1] || "").get("ym");
  if (want && /^\d{4}-\d{2}$/.test(want) && want >= FIRST && want <= LAST) { cur = want; history.replaceState(null, "", "#mes"); }
  if (!cur) cur = today < FIRST ? FIRST : today > LAST ? LAST : today;
  const chips = $("#m-chips");
  setHTML(chips, months().map(ym => {
    const r = L.byYM[ym], done = r.total && r.checked === r.total;
    return `<button type="button" role="tab" data-ym="${ym}" aria-selected="${ym === cur}" class="${done ? "done" : ""}${ym === today ? " today" : ""}${r.recorded ? " rec" : ""}">${esc(ymLabel(ym).replace(" de ", " "))}</button>`;
  }).join(""));
  const sel = chips.querySelector("[aria-selected=true]");
  if (sel) chips.scrollLeft = sel.offsetLeft - chips.offsetLeft - (chips.clientWidth - sel.offsetWidth) / 2;
  $("#m-prev").disabled = cur <= FIRST; $("#m-next").disabled = cur >= LAST;
  const r = L.byYM[cur];
  setHTML("#m-body", r.src === "plan" ? planMonth(r, L) : projMonth(r, L));
}

// ------------------------------------------------------------------ meses con plan detallado
function planMonth(r, L) {
  const st = { past: ["", "Mes pasado"], now: ["info", "Este mes"], future: ["", "Próximo"] }[r.status];
  const income = r.blocks.reduce((s, b) => s + b.netoReal, 0);
  const by = Object.fromEntries(ORDER.map(g => [g, 0]));
  for (const b of r.blocks) for (const it of b.items) by[it.group] += it.x ? it.fromQ || 0 : it.real;
  for (const b of r.blocks) if (b.rest && b.where === "ti") by.ti += b.rest;
  const spread = ORDER.reduce((s, g) => s + by[g], 0), pend = pendingAdjust(r);
  const p = r.plan;
  return `
  <section class="term-head">
    <div><span class="eyebrow">${esc(st[1])}${r.recorded ? " · con datos reales" : ""}</span><h2>${esc(r.lab)}</h2></div>
    <div class="prog"><span><b class="num">${r.checked}/${r.total}</b> <small class="muted">tachados</small></span><div class="meter"><i data-w="${r.total ? (r.checked / r.total * 100).toFixed(1) : 0}"></i></div></div>
  </section>
  <div class="tiles">
    ${tile("Para ti", COP(r.ti), vs(r.ti, p.ti), "me")}
    ${tile("Deuda al cierre", r.tot < 1 ? "0" : COP(r.tot), vs(r.tot, p.tot, true), r.tot < 1 ? "pos" : "debt")}
    ${tile("Fiducuenta", COP(r.fidu), vs(r.fidu, p.fidu))}
    ${tile("Invierte", r.invest ? COP(r.invest) : "—", r.invest ? "lo que sobra del 20 %" : "aún no", r.invest ? "inv" : "")}
  </div>
  ${pend ? `<div class="alert warn" role="status">${icon("alert")}<div><b>${pend === 1 ? "Hice un ajuste" : `Hice ${pend} ajustes`} por lo que cambiaste.</b> Ya está aplicado lo sugerido; revísalo abajo y confírmalo o elige otra opción.</div></div>` : ""}
  <article class="card"><div class="card-h"><div><h2>Cada peso del mes</h2><p>Lo que manejas y a dónde va.</p></div></div>
    <div class="rows">
      <div class="row"><span>Manejas este mes<small>nómina y otras entradas${income !== r.blocks.reduce((s, b) => s + b.neto, 0) ? " (con tus datos reales)" : ""}</small></span><span class="v num">${COP(income)}</span></div>
    </div>
    <div class="sbar" aria-hidden="true">${ORDER.filter(g => by[g] > 0).map(g => `<i class="g-${g}" data-w="${(by[g] / (income || 1) * 100).toFixed(2)}"></i>`).join("")}</div>
    <div class="rows legend-rows">${ORDER.filter(g => by[g] > 0).map(g => `<div class="row"><span><i class="sw g-${g}"></i>${GROUPS[g]}</span><span class="v num">${COP(by[g])}</span></div>`).join("")}
      <div class="row total"><span>Sin repartir</span><span class="v num ${Math.abs(income - spread) < 1 ? "pos" : "neg"}">${Math.abs(income - spread) < 1 ? `${icon("check")} 0` : COP(income - spread)}</span></div></div>
  </article>
  ${r.blocks.map(b => block(b, r)).join("")}
  ${closeCard(r)}
  ${extrasCard(r, L)}`;
}

function block(b, r) {
  const used = usedOf(b);
  const groups = ORDER.map(g => [g, b.items.filter(i => i.group === g)]).filter(([, a]) => a.length);
  const nomEdited = isNomina(b) && b.netoReal !== b.neto;
  return `<article class="card qb k-${KIND(b).toLowerCase().replace(/\s.*/, "")}">
    <div class="qh"><div><span class="tag">${KIND(b)} · ${esc(b.f)}</span><h3>${esc(isNomina(b) ? "Te llega la nómina" : b.tit)}</h3></div>
      <div class="amt"><small>Llega</small><b class="num">${COP(b.netoReal)}</b>${b.netoReal !== b.neto ? `<small><s>${COP(b.neto)}</s> plan</small>` : ""}</div></div>
    ${b.note ? `<p class="muted">${esc(b.note)}</p>` : ""}
    ${groups.map(([g, its]) => `<div class="grp"><div class="gh">${GROUPS[g]}</div>${its.map(it => itemRow(it, r)).join("")}</div>`).join("")}
    <div class="qf"><span>Repartido</span><span class="num">${COP(used)} de ${COP(b.netoReal)}</span></div>
    ${Math.abs(b.rest) >= 1 ? diffBox(b, r) : ""}
    ${isNomina(b) ? colilla(b, nomEdited) : `<label class="field inline">¿Llegó otro monto?<input type="number" inputmode="numeric" min="0" step="1" data-neto="${esc(b.key)}" data-plan="${b.neto}" value="${b.netoReal !== b.neto ? b.netoReal : ""}" placeholder="${COP(b.neto)}"></label>`}
  </article>`;
}
const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monLab = ym => MES[+ym.slice(5) - 1];
const nextLab = ym => monLab(ymAdd(ym, 1));
function diffBox(b, r) {
  const sobra = b.rest > 0, A = COP(Math.abs(b.rest));
  const opts = sobra
    ? [["ti", "Me la quedé (para ti)"], ["deuda", "La aboné a la deuda"], ["fidu", "A la Fiducuenta"]]
    : [["ti", `Para ti de ${monLab(r.ym)}`], ["next", `Para ti de ${nextLab(r.ym)}`], ["fidu", "De la Fiducuenta"], ["deuda", "Aboné menos a la deuda"]];
  const what = {
    ti: sobra ? `Tu «para ti» de ${monLab(r.ym)} sube ${A}.` : `Sale de tu «para ti» de ${monLab(r.ym)}.`,
    next: `Se descuenta de tu «para ti» de ${nextLab(r.ym)} (lo verás como «Reponer lo que faltó»).`,
    deuda: sobra ? `Se abona ${A} a la primera deuda viva: ahorras intereses.` : `Abonas ${A} menos; el plan lo recupera en los meses siguientes.`,
    fidu: sobra ? `Tu Fiducuenta sube ${A}.` : `Sacas ${A} de la Fiducuenta.`,
  }[b.where];
  const tip = sobra && !b.assigned && b.advice !== "ti" ? `<p class="note">Sugerencia: ${b.advice === "deuda" ? "abónala a la deuda: cada peso que abonas ahora te ahorra intereses" : "llévala a la Fiducuenta"}.</p>` : "";
  return `<div class="diff ${b.assigned ? "" : "open"}"><p><b>${sobra ? `Te sobran ${A}` : `Te faltan ${A}`}</b> frente al plan. ${sobra ? "¿Qué pasó con esa plata?" : "¿De dónde lo cubres?"}</p>
    <div class="seg" role="group" aria-label="Qué hacer con la diferencia">${opts.map(([w, t]) => `<button type="button" data-diff="${esc(b.key)}" data-to="${w}" aria-pressed="${b.where === w}">${esc(t)}${!b.assigned && b.suggest === w ? " · sugerido" : ""}</button>`).join("")}</div>
    <p class="diff-now">${b.assigned ? icon("check") + " " : "Aplicado por ahora: "}${esc(what)}</p>${tip}</div>`;
}
function gapBox(it, r) {
  const g = it.gap, d = DEBTS.find(x => x.k === it.debt), S = COP(g.S);
  const opts = [
    ["ti", `Para ti de ${monLab(r.ym)}`, g.opts.ti, g.opts.ti ? "" : `tu «para ti» de ${monLab(r.ym)} es ${COP(Math.max(0, g.tiNow))}`],
    ...(d ? [["next", `Para ti de ${nextLab(r.ym)}`, true, ""]] : []),
    ["fidu", "De la Fiducuenta", g.opts.fidu, g.opts.fidu ? "" : `la Fiducuenta tiene ${COP(Math.max(0, g.fidu))}`],
    ...(d ? [["none", "No lo cubro", true, ""]] : []),
  ];
  const what = {
    ti: d ? `Se completa el pago con tu «para ti» de ${monLab(r.ym)}.` : `Se completa con tu «para ti» de ${monLab(r.ym)}.`,
    next: `En ${nextLab(r.ym)} pagas ~${COP(g.nextA)} más ${d?.al || ""} (incluye un mes de interés) y tu «para ti» de ${nextLab(r.ym)} baja en lo mismo. Si no alcanza, sigue el mes siguiente.`,
    fidu: `Se completa con ${S} de la Fiducuenta.`,
    none: `Debes ${S} más ${d?.al || ""}; el plan lo absorbe con los abonos siguientes y puede correr la fecha.`,
  }[g.choice];
  return `<div class="diff ${g.chosen ? "" : "open"}"><p><b>A este pago le faltan ${S}</b> porque guardaste menos de lo planeado. ¿De dónde lo cubres?</p>
    <div class="seg" role="group" aria-label="De dónde cubrir">${opts.map(([w, t, ok, why]) => `<button type="button" data-cover="${esc(it.key)}" data-to="${w}" aria-pressed="${g.choice === w}" ${ok ? "" : `disabled title="${esc(`No alcanza: ${why}`)}"`}>${esc(t)}${!g.chosen && g.suggest === w ? " · sugerido" : ""}</button>`).join("")}</div>
    <p class="diff-now">${g.chosen ? icon("check") + " " : "Aplicado por ahora: "}${esc(what)}</p>
    ${opts.some(o => !o[2]) ? `<p class="note">No alcanza: ${esc(opts.filter(o => !o[2]).map(o => o[3]).join("; "))}.</p>` : ""}</div>`;
}
function itemRow(it, r) {
  if (it.cov) return `<div class="ck cov${it.done ? " is-done" : ""}">
    <label class="ckb"><input type="checkbox" data-check="${esc(it.key)}" ${it.done ? "checked" : ""}><span class="lb">${esc(it.l)}<small>Ajuste automático: sale de tu «para ti»</small></span></label>
    <span class="am"><span class="num amt-fix">${COP(it.real)}</span></span></div>`;
  return itemRowBase(it) + (it.gap ? gapBox(it, r) : "");
}
function itemRowBase(it) {
  return `<div class="ck${it.ti ? " me" : ""}${it.x ? " info" : ""}${it.done ? " is-done" : ""}">
    <label class="ckb"><input type="checkbox" data-check="${esc(it.key)}" ${it.done ? "checked" : ""}><span class="lb">${lbl(it.l)}${it.x ? `<small>Sale de plata ya guardada${it.auto ? ` · guardaste ${COP(Math.abs(it.auto))} ${it.auto < 0 ? "menos" : "más"}` : ""}</small>` : ""}${it.cut ? `<small class="neg">−${COP(it.cut)} para cubrir lo que faltó</small>` : ""}</span></label>
    <span class="am">${it.delta ? `<s class="num">${COP(it.a)}</s>` : ""}<button type="button" class="amt-btn num" data-edit-amt="${esc(it.key)}" data-plan="${it.a}" data-real="${it.base ?? it.real}" title="Pagué otro monto">${COP(it.real)}</button>${it.base !== it.a ? `<button type="button" class="x" data-amt-reset="${esc(it.key)}" aria-label="Volver al monto del plan">${icon("x")}</button>` : ""}</span>
  </div>`;
}
function lbl(s) {
  let m = s, sub = "";
  const i = s.indexOf(" — ");
  if (i > 0) { m = s.slice(0, i); sub = s.slice(i + 3); } else { const r = s.match(/^(.*?)\s*\(([^()]*)\)\s*$/); if (r && r[1]) { m = r[1]; sub = r[2]; } }
  return esc(m) + (sub ? `<small>${esc(sub.charAt(0).toUpperCase() + sub.slice(1))}</small>` : "");
}
function colilla(b, edited) {
  return `<details class="colilla"${edited ? " open" : ""}><summary>${edited ? "Tu colilla real" : "Actualizar con tu colilla"}</summary>
    <p class="muted">Escribe cada concepto como sale en tu colilla. Si cambia la cuota de un crédito, el Mutuo o la retención, el plan se ajusta solo.</p>
    <div class="tbl-wrap"><table class="tbl kv"><tbody>${nomRows(b).map(([c, pv, rv]) => `<tr><td>${esc(c)}</td><td class="r"><input type="number" inputmode="numeric" step="1" data-nom="${esc(b.key)}" data-c="${esc(c)}" data-sign="${pv >= 0 ? "+" : "-"}" value="${Math.abs(rv)}" aria-label="${esc(c)}"></td></tr>`).join("")}</tbody></table></div>
    <div class="actions"><button type="button" class="btn sm primary" data-nom-save="${esc(b.key)}">Guardar colilla</button>${edited ? `<button type="button" class="btn sm ghost" data-nom-reset="${esc(b.key)}">Volver a la del plan</button>` : ""}</div>
  </details>`;
}
/** Conceptos de la colilla: [concepto, valor del plan, valor real]. */
function nomRows(b) {
  const recNom = center().rec?.nom?.[b.key];
  const plan = b.nom || [];
  return plan.map(([c, v]) => { const r = recNom?.find(x => x[0] === c); return [c, v, r ? r[1] : v]; });
}

function closeCard(r) {
  const p = r.plan, rb = r.recBal || {};
  const lines = [...DEBTS.map(d => [d.short, p.bal[d.k], r.bal[d.k], d.k, true]), ["Fiducuenta", p.fidu, r.fidu, "fidu", false], ["Mutuo (con lo que pone el banco)", p.mutuo, r.mutuo, "mutuo", false]];
  return `<article class="card"><div class="card-h"><div><h2>Así cierras ${esc(r.lab.toLowerCase())}</h2><p>Plan frente a real (calculado con lo que registraste).</p></div></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Saldo</th><th scope="col" class="r">Plan</th><th scope="col" class="r">Real</th></tr></thead><tbody>
      ${lines.map(([n, pv, rv, , isDebt]) => `<tr><td>${esc(n)}</td><td class="r num">${isDebt && pv < 1 ? "pagado" : COP(pv)}</td><td class="r num ${Math.abs(rv - pv) < 1 ? "" : (isDebt ? rv > pv : rv < pv) ? "neg" : "pos"}">${isDebt && rv < 1 ? "pagado" : COP(rv)}</td></tr>`).join("")}
      <tr class="total"><td>Deuda total</td><td class="r num">${COP(p.tot)}</td><td class="r num">${COP(r.tot)}</td></tr></tbody></table></div>
    <details><summary>Corregir con los saldos del banco</summary>
      <p class="muted">Si tienes el extracto, escribe el saldo real al cierre del mes. Es lo más exacto: el plan parte de ahí. Deja vacío lo que no sepas.</p>
      <form class="form" id="m-bal-form" novalidate>${[...DEBTS.map(d => [d.k, d.short]), ["fidu", "Fiducuenta"], ["mutuo", "Mutuo"]].map(([k, n]) => `<label class="field">${esc(n)}<input name="${k}" type="number" inputmode="numeric" min="0" step="1" value="${rb[k] ?? ""}"></label>`).join("")}</form>
      <div class="actions"><button type="button" class="btn sm primary" id="m-bal-save">Guardar saldos reales</button></div></details>
  </article>`;
}

function extrasCard(r) {
  const rec = center().rec, list = rec.extra.filter(x => x.ym === r.ym);
  return `<article class="card"><div class="card-h"><div><h2>Algo que no estaba en el plan</h2><p>Un abono extra, plata que sacaste o metiste a la Fiducuenta, un aporte extra al Mutuo.</p></div></div>
    ${list.length ? `<div class="rows">${list.map(x => `<div class="row"><span>${esc(x.kind === "abono" ? `Abono extra · ${DEBTS.find(d => d.k === x.debt)?.short || ""}` : x.kind === "fidu" ? (x.a >= 0 ? "Metiste a la Fiducuenta" : "Sacaste de la Fiducuenta") : "Aporte extra al Mutuo")}${x.note ? `<small>${esc(x.note)}</small>` : ""}</span><span class="v num">${COP(Math.abs(x.a))} <button type="button" class="x" data-x-del="${esc(x.id)}" aria-label="Borrar">${icon("x")}</button></span></div>`).join("")}</div>` : ""}
    <form class="form" id="m-x-form" novalidate>
      <label class="field">Qué pasó<select name="kind"><option value="abono">Abono extra a una deuda</option><option value="fidu">Metí plata a la Fiducuenta</option><option value="fidu-out" data-sign="-">Saqué plata de la Fiducuenta</option><option value="mutuo">Aporte extra al Mutuo</option></select></label>
      <label class="field">Deuda<select name="debt">${DEBTS.filter(d => r.bal[d.k] > 0 || r.plan?.bal[d.k] > 0).map(d => `<option value="${d.k}">${esc(d.short)}</option>`).join("") || `<option value="c1">Crédito 1</option>`}</select></label>
      <label class="field">Monto<input name="a" type="number" inputmode="numeric" min="0" step="1"></label>
      <label class="field">Nota (opcional)<input name="note" type="text" maxlength="80"></label>
    </form>
    <div class="actions"><button type="button" class="btn sm" id="m-x-add">${icon("plus")} Agregar</button></div></article>`;
}

// ------------------------------------------------------------------ meses proyectados (2029+)
function projMonth(r, L) {
  const k = v => COP(Math.round(v / 1000) * 1000); // proyección: a miles, como el detalle
  const pa = r.apto.reduce((s, x) => s + x[1], 0);
  return `<section class="term-head"><div><span class="eyebrow">Proyección · estimado</span><h2>${esc(ymLong(r.ym).replace(/^./, c => c.toUpperCase()))} ${phaseTag(r)}</h2></div></section>
  <p class="muted">Desde 2029 no hay plan quincena a quincena: se proyecta con la ley 50/30/20 sobre tu nómina (+2,5 % al año, supuesto) y el plan del apto (entrega: ${esc(ymLong(L.apt.entrega))}).</p>
  <div class="tiles">
    ${tile("Nómina base", k(r.N), "estimada")}
    ${tile("Para ti", k(r.ti), "", "me")}
    ${pa ? tile("Pagas del apto", k(pa), "ver de dónde sale abajo") : tile("Ahorro (20 %)", k(0.2 * r.N), `Mutuo ${k(r.mutOwn)} · resto ${k(Math.max(0, r.fidm))}`)}
    ${tile("Invierte", r.invest ? k(r.invest) : "—", r.invest ? "fondo completo" : r.paused ? "en pausa por el apto" : `fondo ${pct(r.fidu / (r.T || 1))} de la meta`, r.invest ? "inv" : "")}
  </div>
  <article class="card"><div class="card-h"><div><h2>El mes, peso a peso</h2><p>Lo que entra, lo que sale y a dónde va.</p></div></div>${monthDetail(r)}
    <p class="note"><a href="#universo">Ver todos los meses y cómo llegas al apto</a></p></article>
  <article class="card"><div class="card-h"><div><h2>Saldos al cierre</h2></div></div>${bolsas(r)}</article>`;
}

const tile = (l, v, s = "", cls = "") => `<div class="tile ${cls}"><span class="tl">${l}</span><span class="tv num">${v}</span>${s ? `<span class="ts">${s}</span>` : ""}</div>`;
export { tile };
