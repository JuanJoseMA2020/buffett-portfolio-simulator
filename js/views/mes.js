// Mes a mes: tu plan quincena a quincena. Tachas lo que haces, corriges montos reales, actualizas tu colilla,
// y registras saldos o abonos extra. Cada cambio recalcula deudas, ahorro e inversión en toda la app.
import { center, saveRecords, whatIf } from "../core/model.js";
import { DEBTS, GROUPS, isNomina, ymAdd, ymDiff, usedOf, pendingAdjust } from "../core/ledger.js";
import { esc, pct, ymOf } from "../lib/format.js";
import { setHTML, icon, $, $$, toast, applyDynamicStyles } from "../lib/dom.js";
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
    if (df) { const k = df.dataset.diff, to = df.dataset.to, b = center().byYM[cur].blocks.find(x => x.key === k);
      saveRecords(r => { r.diff[k] = to; if (to === "custom" && !r.split[k]) r.split[k] = { ti: Math.round(b?.split?.ti || 0), fidu: Math.round((b?.split?.fidu || 0) + (b?.split?.mut || 0)) }; });
      if (df.dataset.ok != null) toast("Confirmado: así queda tu plan"); render(); return; }
    const nr = e.target.closest("[data-nom-reset]");
    if (nr) { saveRecords(r => { delete r.nom[nr.dataset.nomReset]; delete r.diff[nr.dataset.nomReset]; delete r.split[nr.dataset.nomReset]; }); toast("Colilla del plan restablecida"); render(); return; }
    const ns = e.target.closest("[data-nom-save]");
    if (ns) { saveNom(ns.dataset.nomSave); return; }
    const xr = e.target.closest("[data-x-del]");
    if (xr) { saveRecords(r => { r.extra = r.extra.filter(x => x.id !== xr.dataset.xDel); }); render(); return; }
    if (e.target.closest("#m-x-add")) { addExtra(); return; }
    if (e.target.closest("#m-bal-save")) { saveBal(); return; }
  });
  el.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("[data-amt]")) { e.preventDefault(); commitAmt(e.target); } });
  // En vivo: mientras escribes el monto, todo se recalcula sin cerrar el teclado.
  el.addEventListener("input", e => {
    const t = e.target; if (!t.matches("[data-neto], [data-split]")) return;
    const right = t.value.slice(t.selectionStart).replace(/\D/g, "").length, d = t.value.replace(/\D/g, "").slice(0, 10);
    t.value = d ? Number(d).toLocaleString("es-CO") : "";
    let i = t.value.length; for (let n = 0; i > 0 && n < right; i--) if (/\d/.test(t.value[i - 1])) n++;
    t.setSelectionRange(i, i);
    commitLive(t); // se guarda al instante; se repinta cuando paras de escribir
    clearTimeout(timer); timer = setTimeout(() => { if (t.isConnected) renderLive(t); }, 250);
  });
}
let timer = 0;
function commitLive(t) {
  const v = t.value.trim() === "" ? null : parse(t.value);
  if (t.dataset.neto) { const k = t.dataset.neto, plan = +t.dataset.plan; saveRecords(r => { if (v == null || v === plan) { delete r.neto[k]; delete r.diff[k]; delete r.split[k]; } else { if (Math.sign(v - plan) !== Math.sign((r.neto[k] ?? plan) - plan)) delete r.diff[k]; r.neto[k] = v; } }); } // de sobrar a faltar: la decisión anterior ya no aplica
  else { const [k, f] = t.dataset.split.split("/"); saveRecords(r => { r.split[k] = { ti: 0, fidu: 0, ...r.split[k], [f]: v || 0 }; }); }
}
/** Repinta el mes alrededor del campo donde escribes: el campo no se toca, así no se pierde el cursor ni el teclado. */
function renderLive(inp) {
  const r = center().byYM[cur], box = $("#m-body"), sel = inp.dataset.neto ? `[data-neto="${CSS.escape(inp.dataset.neto)}"]` : `[data-split="${CSS.escape(inp.dataset.split)}"]`;
  const next = document.createElement("div"); next.innerHTML = planMonth(r, center()); applyDynamicStyles(next);
  const twin = next.querySelector(sel); if (!twin) { render(); return; }
  const open = new Set($$("details[open][data-k]", box).map(d => d.dataset.k)); next.querySelectorAll("details[data-k]").forEach(d => { d.open = open.has(d.dataset.k); });
  const path = (n, root) => { const out = []; for (; n !== root; n = n.parentNode) out.unshift(n); return out; };
  const A = path(inp, box), B = path(twin, next);
  if (A.length !== B.length) { render(); return; }
  let po = box, pn = next;
  A.forEach((a, i) => {
    const b = B[i], before = [], after = []; let seen = false;
    for (const c of [...pn.childNodes]) { if (c === b) seen = true; else (seen ? after : before).push(c); }
    for (const c of [...po.childNodes]) if (c !== a) c.remove();
    a.before(...before); a.after(...after);
    if (a !== inp) a.className = b.className;
    po = a; pn = b;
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
  saveRecords(r => { r.nom[bk] = rows; delete r.neto[bk]; });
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
  for (const b of r.blocks) for (const it of b.items) if (!(it.cov && !it.debt && it.cov.from === r.ym)) by[it.group] += it.x ? it.fromQ || 0 : it.real; // reponer dentro del mismo mes no es un gasto nuevo
  const spread = ORDER.reduce((s, g) => s + by[g], 0), pend = pendingAdjust(r), falta = income - spread;
  const stock = r.blocks.reduce((s, b) => s + (b.fromFidu || 0), 0);
  const p = r.plan;
  return `
  <section class="term-head">
    <div><span class="eyebrow">${esc(st[1])}${r.recorded ? " · con datos reales" : ""}</span><h2>${esc(r.lab)}</h2></div>
    <div class="prog"><span><b class="num">${r.checked}/${r.total}</b> <small class="muted">tachados</small></span><div class="meter"><i data-w="${r.total ? (r.checked / r.total * 100).toFixed(1) : 0}"></i></div></div>
  </section>
  <div class="tiles">
    ${tile("Para ti", COP(r.ti + r.tiX), vs(r.ti + r.tiX, p.ti + p.tiX), "me")}
    ${tile("Deuda al cierre", r.tot < 1 ? "0" : COP(r.tot), vs(r.tot, p.tot, true), r.tot < 1 ? "pos" : "debt")}
    ${tile("Fiducuenta", COP(r.fidu), vs(r.fidu, p.fidu))}
    ${tile("Invierte", r.invest ? COP(r.invest) : "—", r.invest ? "lo que sobra del 20 %" : "aún no", r.invest ? "inv" : "")}
  </div>
  ${pend ? `<div class="alert warn" role="status">${icon("alert")}<div><b>${pend === 1 ? "Hice un ajuste" : `Hice ${pend} ajustes`} por lo que cambiaste.</b> Ya está aplicado lo sugerido; revísalo abajo y confírmalo o elige otra opción.</div></div>` : ""}
  ${movesBox(r)}
  <article class="card"><div class="card-h"><div><h2>Cada peso del mes</h2><p>Lo que manejas y a dónde va.</p></div></div>
    <div class="rows">
      <div class="row"><span>Manejas este mes<small>nómina y otras entradas${income !== r.blocks.reduce((s, b) => s + b.neto, 0) ? " (con tus datos reales)" : ""}</small></span><span class="v num">${COP(income)}</span></div>
    </div>
    <div class="sbar" aria-hidden="true">${ORDER.filter(g => by[g] > 0).map(g => `<i class="g-${g}" data-w="${(by[g] / (income || 1) * 100).toFixed(2)}"></i>`).join("")}</div>
    <div class="rows legend-rows">${ORDER.filter(g => by[g] > 0).map(g => `<div class="row"><span><i class="sw g-${g}"></i>${GROUPS[g]}</span><span class="v num">${COP(by[g])}</span></div>`).join("")}
      <div class="row total"><span>${falta <= -1 ? `Lo que falta${stock ? ` <small>${COP(stock)} salen de la Fiducuenta${-falta - stock >= 1 ? "; el resto, de los meses siguientes" : ""}</small>` : "<small>se repone en los meses siguientes</small>"}` : "Sin repartir"}</span><span class="v num ${Math.abs(falta) < 1 ? "pos" : "neg"}">${Math.abs(falta) < 1 ? `${icon("check")} 0` : COP(Math.abs(falta))}</span></div></div>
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
    ${isNomina(b) && center().rec.nom[b.key] ? "" : `<label class="field inline neto">¿Te llegó otro monto?<input type="text" inputmode="numeric" autocomplete="off" data-neto="${esc(b.key)}" data-plan="${b.neto}" value="${center().rec.neto[b.key] != null ? center().rec.neto[b.key].toLocaleString("es-CO") : ""}" placeholder="${b.neto.toLocaleString("es-CO")}"></label>`}
    ${b.off ? entryBox(b, r) : ""}
    ${groups.map(([g, its]) => `<div class="grp"><div class="gh">${GROUPS[g]}</div>${its.map(it => itemRow(it, r)).join("")}</div>`).join("")}
    <div class="qf"><span>Repartido</span><span class="num">${COP(used)} de ${COP(b.netoReal)}</span></div>
    ${isNomina(b) ? colilla(b, nomEdited) : ""}
  </article>`;
}
const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monLab = ym => MES[+ym.slice(5) - 1];
const nextLab = ym => monLab(ymAdd(ym, 1));
const short = k => DEBTS.find(d => d.k === k)?.short || k;
/** Avisos del mes: abonos que cambian de destino porque una deuda terminó antes o va atrasada. */
function movesBox(r) {
  const L = (r.moves || []).filter(m => m.a >= 1000); if (!L.length) return "";
  const t = m => m.why === "late" ? `<b>${COP(m.a)}</b> que iban a la Fiducuenta pagan el ${short(m.to)}, que todavía no termina.`
    : m.why === "owe" ? `<b>${COP(m.a)}</b> del abono (${short(m.from)}) van primero a: ${short(m.to)}, que debe más que en el plan.`
    : `<b>${COP(m.a)}</b> que iban a: ${short(m.from)} (ya pagada) pasan a: ${m.to === "fidu" ? "tu Fiducuenta" : short(m.to)}.`;
  return `<div class="alert info" role="status">${icon("info")}<div><b>Este mes cambia por lo que registraste</b><ul class="mv-list">${L.map(m => `<li>${t(m)}</li>`).join("")}</ul></div></div>`;
}
const PLUS_T = { regla: "Repartirlo con tu regla", deuda: "Todo a la deuda", ti: "Todo para mí", fidu: "Todo a la Fiducuenta", fv: "Todo al fondo de vivienda", custom: "A mi manera" };
const MINUS_T = { auto: "Recortar lo que se puede mover", deuda: "Abonar menos a la deuda", ti: "De mi «para ti»", next: "De los meses siguientes", fidu: "De la Fiducuenta" };
/** A dónde va (o de dónde sale) cada peso de la diferencia. */
function parts(b, r) {
  const c = v => COP(Math.round(v));
  if (b.off > 0) return b.items.filter(i => i.add).sort((x, y) => (y.debt ? 1 : 0) - (x.debt ? 1 : 0)).map(i => `${i.debt ? short(i.debt) : { fidu: "Fiducuenta", ti: "para ti", fv: "fondo de vivienda", mut: "Mutuo" }[i.add]} ${c(i.real + (i.cut || 0))}`).join(" · ");
  const out = b.items.filter(i => i.autocut).map(i => `${i.ti ? "para ti" : i.debt ? `abono ${short(i.debt)}` : i.l.split(/[:(—]/)[0].trim()} −⁠${c(i.autocut)}`);
  if (b.fromFidu) out.push(`Fiducuenta −⁠${c(b.fromFidu)}`);
  if (b.left >= 1) out.push(b.where === "auto" ? `abonos, ahorro y «para ti» desde ${monLab(r.ym)} −⁠${c(b.left)}` : `«para ti» ${b.where === "next" ? `desde ${nextLab(r.ym)}` : `desde ${monLab(r.ym)}`} −⁠${c(b.left)}`);
  return out.join(" · ");
}
/** Qué cambia en deudas frente a que hubiera llegado lo del plan. */
function effect(X, base) {
  if (!base.debtFree || !X.debtFree) return "";
  const n = ymDiff(base.debtFree, X.debtFree), i = Math.round((X.interest - base.interest) / 1000) * 1000;
  if (!n && !i) return "";
  return `Sin deudas: <b>${esc(ymLong(X.debtFree))}</b>${n ? ` (${Math.abs(n)} ${Math.abs(n) === 1 ? "mes" : "meses"} ${n < 0 ? "antes" : "después"})` : ""}${i ? ` · ${i < 0 ? "ahorras" : "pagas"} ~${COP(Math.abs(i))} ${i < 0 ? "de" : "más de"} intereses` : ""}`;
}
function entryBox(b, r) {
  const L = center(), k = b.key, up = b.off > 0, A = COP(Math.abs(b.off)), changed = Math.abs(b.netoReal - b.neto) >= 1;
  const base = whatIf(`base|${k}`, R => { delete R.neto[k]; delete R.nom[k]; delete R.diff[k]; delete R.split[k]; for (const i of Object.keys(R.amt)) if (i.startsWith(`${k}|`)) delete R.amt[i]; });
  const modes = up ? ["regla", "deuda", "ti", "fidu", ...(b.debts ? [] : ["fv"]), "custom"].filter(m => b.debts || m !== "deuda") : ["auto", ...(b.items.some(i => i.debt && !i.x) ? ["deuda"] : []), "ti", "next", "fidu"];
  const seen = new Set();
  const opts = modes.map(m => {
    if (m === "custom" && b.where !== m) return [m, `Escribes cuánto para ti y cuánto a la Fiducuenta; el resto va ${b.debts ? "a la deuda" : "al fondo de vivienda"}`, ""];
    const X = m === b.where ? L : whatIf(`${k}|${m}`, R => { R.diff[k] = m; }), xr = X.byYM[r.ym], xb = xr.blocks.find(x => x.key === k), p = parts(xb, r);
    const dup = m !== "custom" && m !== b.where && m !== b.suggest && (seen.has(p) || p === parts(b, r)); seen.add(p); // si da lo mismo que otra, no se repite
    // no se ofrece lo que no alcanza a cubrirlo
    const no = !up && m !== b.where && ((m === "fidu" && xb.left >= 1) || (m === "deuda" && (xb.left >= 1 || !xb.items.some(i => i.debt && i.autocut))) || X.rows.some(x => x.ti + x.tiX < -1));
    return dup || no ? null : [m, p, effect(X, base)];
  }).filter(Boolean);
  const T = up ? PLUS_T : MINUS_T;
  const why = up
    ? (b.suggest === "regla" ? (b.debts ? "50 % a la deuda que toca, 20 % al fondo de emergencias y 30 % para ti." : "Sin deudas: 50 % al fondo de vivienda, 20 % al ahorro y 30 % para ti.") : b.suggest === "deuda" ? "Esta plata era para la deuda." : "Pagaste menos de lo planeado y no llegó plata extra: se queda contigo.")
    : (b.suggest === "auto" ? (b.debts ? "Primero baja tu parte (sin dejarla en cero) y después los abonos, desde la deuda más barata." : "Baja en proporción a la ley: tu parte y el ahorro.") : "Gastaste más de lo planeado: sale de tu «para ti».");
  const cs = L.rec.split[k] || { ti: 0, fidu: 0 }, fld = (f, t) => `<label class="field">${t}<input type="text" inputmode="numeric" autocomplete="off" data-split="${esc(k)}/${f}" value="${cs[f] ? cs[f].toLocaleString("es-CO") : ""}" placeholder="0"></label>`;
  return `<div class="entry ${b.assigned ? "" : "open"}">
    <p class="eh"><b class="${up ? "pos" : "neg"}">${up ? (changed && b.netoReal > b.neto ? "Te llegaron" : "Te sobran") : (changed && b.netoReal < b.neto ? "Te faltan" : "Te pasaste por")} ${A}${up && changed && b.netoReal > b.neto ? " de más" : ""}</b>${up ? ". Mira qué hacer:" : ". Así se ajusta:"}</p>
    <div class="eopts" role="group" aria-label="Qué hacer con la diferencia">${opts.map(([m, p, e]) => `<button type="button" data-diff="${esc(k)}" data-to="${m}" aria-pressed="${b.where === m}"><span class="et">${esc(T[m])}${b.suggest === m ? ` <span class="badge pos">sugerido</span>` : ""}</span>${p ? `<span class="ep">${esc(p.charAt(0).toUpperCase() + p.slice(1))}</span>` : ""}${e ? `<span class="ee">${e}</span>` : ""}</button>`).join("")}</div>
    ${b.where === "custom" ? `<div class="form ecustom">${fld("ti", "Para mí")}${fld("fidu", "A la Fiducuenta")}</div><p class="note">El resto (${COP(b.off - Math.min(b.off, (b.split?.ti || 0) + (b.split?.fidu || 0)))}) va ${b.debts ? "a la deuda que toca" : "al fondo de vivienda"}.</p>` : ""}
    <p class="note"><b>Por qué lo sugiero:</b> ${why}${up ? "" : " No se tocan arriendo, inicial del apto, celular, abuela, renta, el mínimo de la tarjeta, lo que ya tachaste ni lo que escribiste a mano."}</p>
    ${b.left >= 1 && changed ? `<p class="note neg">Lo que se puede recortar aquí no alcanza para lo obligatorio: faltan ${COP(b.left)}. ${b.where === "auto" ? "Los repongo con los abonos extra, el ahorro y hasta la mitad de tu «para ti» de cada mes" : "Los descuento de tu «para ti» de los meses siguientes"}. Ojo: esa plata la necesitas ya; antes de prestar, pide plazo para ese pago.</p>` : ""}
    ${b.assigned ? `<p class="diff-now">${icon("check")} Confirmado. Si cambias el monto, se recalcula.</p>` : `<div class="actions"><button type="button" class="btn sm primary" data-diff="${esc(k)}" data-to="${b.where}" data-ok>Aceptar lo sugerido</button></div>`}
    ${monthsTable(L, base, k)}</div>`;
}
/** Mes a mes: qué cambia en los meses siguientes por esta entrada. */
function monthsTable(L, base, k) {
  const ch = (a, b) => Math.abs(a - b) >= 1000, cell = (a, b) => `${COP(Math.round(a))}${ch(a, b) ? `<small class="muted">${a > b ? "+" : "−"}${COP(Math.round(Math.abs(a - b)))}</small>` : ""}`;
  const rows = L.rows.filter(r => r.ym >= cur && r.ym <= "2028-12").map(r => [r, base.byYM[r.ym]]).filter(([r, b]) => ch(r.ti + r.tiX, b.ti + b.tiX) || ch(r.tot, b.tot) || ch(r.fidu, b.fidu) || ch(r.fv, b.fv));
  if (!rows.length) return "";
  const fv = rows.some(([r, b]) => ch(r.fv, b.fv));
  return `<details data-k="mt-${esc(k)}"><summary>Cómo cambian tus meses (${rows.length})</summary>
    <p class="muted">Cierre de cada mes con este monto. Debajo, la diferencia frente a que llegara lo del plan. Estimado.</p>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Mes</th><th scope="col" class="r">Para ti</th><th scope="col" class="r">Deuda</th><th scope="col" class="r">Fiducuenta</th>${fv ? `<th scope="col" class="r">Vivienda</th>` : ""}</tr></thead><tbody>
      ${rows.map(([r, b]) => `<tr><td>${esc(r.lab)}</td><td class="r num">${cell(r.ti + r.tiX, b.ti + b.tiX)}</td><td class="r num">${cell(r.tot, b.tot)}</td><td class="r num">${cell(r.fidu, b.fidu)}</td>${fv ? `<td class="r num">${cell(r.fv, b.fv)}</td>` : ""}</tr>`).join("")}</tbody></table></div></details>`;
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
    <label class="ckb"><input type="checkbox" data-check="${esc(it.key)}" ${it.done ? "checked" : ""}><span class="lb">${esc(it.l)}<small>Ajuste automático: sale de ${it.covFrom === "ti" ? "tu «para ti»" : it.covFrom === "fidu" ? "tu ahorro del mes" : "el abono extra"}</small></span></label>
    <span class="am"><span class="num amt-fix">${COP(it.real)}</span></span></div>`;
  if (it.add) return `<div class="ck cov plus${it.ti ? " me" : ""}${it.done ? " is-done" : ""}">
    <label class="ckb"><input type="checkbox" data-check="${esc(it.key)}" ${it.done ? "checked" : ""}><span class="lb">${esc(it.l)}<small>${it.cut ? `−⁠${COP(it.cut)} para cubrir lo que faltó` : "Con lo que sobró"}</small></span></label>
    <span class="am"><span class="num amt-fix">${COP(it.real)}</span></span></div>`;
  return itemRowBase(it) + (it.gap ? gapBox(it, r) : "");
}
function itemRowBase(it) {
  return `<div class="ck${it.ti ? " me" : ""}${it.x ? " info" : ""}${it.done ? " is-done" : ""}">
    <label class="ckb"><input type="checkbox" data-check="${esc(it.key)}" ${it.autocut ? `data-freeze="${Math.round(it.base)}"` : ""} ${it.done ? "checked" : ""}><span class="lb">${lbl(it.l)}${it.autocut ? `<small class="neg">Ajuste automático: −⁠${COP(it.autocut)}</small>` : ""}${it.x ? `<small>Sale de plata ya guardada${it.auto ? ` · guardaste ${COP(Math.abs(it.auto))} ${it.auto < 0 ? "menos" : "más"}` : ""}</small>` : ""}${it.cut ? `<small class="neg">−⁠${COP(it.cut)} para cubrir lo que faltó</small>` : ""}</span></label>
    <span class="am">${it.delta ? `<s class="num">${COP(it.a)}</s>` : ""}<button type="button" class="amt-btn num" data-edit-amt="${esc(it.key)}" data-plan="${it.a}" data-real="${Math.round(it.base ?? it.real)}" title="Pagué otro monto">${COP(it.real)}</button>${it.edited ? `<button type="button" class="x" data-amt-reset="${esc(it.key)}" aria-label="Volver al monto del plan">${icon("x")}</button>` : ""}</span>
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
