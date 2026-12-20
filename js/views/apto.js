// Piezas compartidas del apto: controles de entrega y escenario, el veredicto «¿te alcanza?»,
// dónde está cada peso y el detalle de un mes proyectado. Universo, Vivienda y Mes a mes usan las mismas.
import { center, centerWith, saveRecords } from "../core/model.js";
import { SCN, SRC_NAME, K, ymAdd } from "../core/ledger.js";
import { esc } from "../lib/format.js";
import { icon } from "../lib/dom.js";
import { COP, mm, ymLabel } from "./shared.js";

/** Escenario elegido para probar (no se guarda: el plan siempre usa el base). */
export const VS = { c: "b" };
const r1000 = v => COP(Math.round(v / 1000) * 1000);
const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const ymLong = ym => `${MES[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;

/** El motor con el escenario elegido y la entrega guardada. */
export const uni = () => (VS.c === "b" ? center() : centerWith({ scenario: VS.c }));

export function controls(id) {
  const L = center(), e = L.rec.params.entrega, opts = [];
  for (let ym = "2029-01"; ym <= "2030-12"; ym = ymAdd(ym, 1)) opts.push(`<option value="${ym}" ${ym === e ? "selected" : ""}>${ymLong(ym)}</option>`);
  return `<div class="apto-ctl" id="${id}">
    <div class="form"><label class="field">¿Cuándo entregan el apto?<select data-entrega>${opts.join("")}</select><span class="hint">Se guarda y mueve todo el plan desde 2029.</span></label>
    <div class="field"><span>Escenario para probar</span><div class="seg" role="group" aria-label="Escenario">${Object.entries(SCN).map(([k, v]) => `<button type="button" data-scn="${k}" aria-pressed="${VS.c === k}">${esc(v.n)}</button>`).join("")}</div>
      <span class="hint">${esc(SCN[VS.c].txt)}${VS.c !== "b" ? " Solo es una prueba: tu plan sigue en el base." : ""}</span></div></div></div>`;
}
/** Conecta los controles (delegado). onChange vuelve a pintar la vista. */
export function bindControls(el, onChange) {
  el.addEventListener("change", e => {
    if (!e.target.matches("[data-entrega]")) return;
    const v = e.target.value; saveRecords(r => { r.params.entrega = v; }); onChange();
  });
  el.addEventListener("click", e => {
    const b = e.target.closest("[data-scn]"); if (b) { VS.c = b.dataset.scn; onChange(); return; }
    const p = e.target.closest("[data-pause]"); if (p) { const v = +p.dataset.pause; saveRecords(r => { r.params.pause = v; }); onChange(); }
  });
}

/** Mínimo de meses sin invertir antes de la entrega para pagar el apto sin vender inversión ni tocar el fondo. */
function pauseNeeded() {
  const bad = L => (L.apt.draws.inv || 0) + (L.apt.draws.col || 0) + (L.apt.draws.falta || 0);
  if (bad(centerWith({ scenario: VS.c, pause: 0 })) < 1) return 0;
  for (const n of [3, 6, 9, 12, 18, 24]) if (bad(centerWith({ scenario: VS.c, pause: n })) < 1) return n;
  return null;
}

/** Veredicto corto del apto: [tono, mensaje]. */
export function aptoStatus(L) {
  const d = L.apt.draws;
  return d.falta ? ["neg", `<b>No alcanza:</b> faltan ${r1000(d.falta)} aun usando todo lo que está libre.`]
    : d.col ? ["warn", `Alcanza, pero te comes ${r1000(d.col)} de tu fondo de emergencias. Repónlo con las primas siguientes.`]
    : d.inv ? ["warn", `Alcanza, pero toca vender ~${r1000(d.inv)} de tu inversión (con costos e impuestos).`]
    : d.mut || d.sva ? ["warn", `Alcanza, pero toca sacar ${[d.mut ? `${r1000(d.mut)} del Mutuo` : "", d.sva ? `${r1000(d.sva)} de la SVA` : ""].filter(Boolean).join(" y ")}.`]
    : d.fid ? ["warn", `Alcanza, pero salen ${r1000(d.fid)} de la Fiducuenta (sin tocar tu fondo de emergencias).`]
    : d.ces ? ["pos", `Alcanza con el fondo de vivienda y ${r1000(d.ces)} de cesantías.`]
    : ["pos", "Alcanza solo con el fondo de vivienda."];
}

export function verdict(L) {
  const a = L.apt, d = a.draws, A = a.atE, P = L.rec.params;
  const grp = {}; for (const p of a.pays) { const g = (grp[p.what] ||= { amt: 0, src: {} }); g.amt += p.amt; for (const [k, u] of p.src) g.src[k] = (g.src[k] || 0) + u; }
  const tot = Object.values(grp).reduce((s, x) => s + x.amt, 0);
  const normal = L.rows.filter(r => r.src === "proy" && r.ym <= ymAdd(a.entrega, 12 + a.NC) && !r.ent.some(e => /Bono|Prima|cesantías/.test(e[0])));
  const tiMin = Math.min(...normal.map(r => r.ti));
  const [tone, msg] = aptoStatus(L);
  const need = d.inv || d.col || d.falta ? pauseNeeded() : 0;
  const tip = need ? `<div class="alert info" role="status">${icon("info")}<div><b>Sugerencia:</b> si dejas de invertir ${need} meses antes de la entrega (desde ${esc(ymLong(ymAdd(a.entrega, -need)))}), esa plata se queda en la Fiducuenta y el apto se paga sin vender inversión ni tocar el fondo.
      ${P.pause !== need ? `<div class="actions"><button type="button" class="btn sm primary" data-pause="${need}">Aplicar: pausar ${need} meses</button></div>` : ""}</div></div>`
    : need === null ? (d.falta || d.col
      ? `<div class="alert neg" role="status">${icon("alert")}<div>Ni dejando de invertir 2 años antes de la entrega se evita en este escenario. Revisa la fecha de entrega o los costos.</div></div>`
      : `<p class="note">Dejar de invertir antes de la entrega no lo evita: en este escenario la Fiducuenta no llega a la meta en 2029, así que lo que se vendería es lo que invertiste antes.</p>`)
    : P.pause ? `<p class="note">Tienes la inversión en pausa ${P.pause} meses antes de la entrega. <button type="button" class="btn sm ghost" data-pause="0">Quitar la pausa</button></p>` : "";
  return `<div class="alert ${tone}" role="status">${icon(tone === "pos" ? "check" : "alert")}<div>${msg} En los meses normales, tu «para ti» no baja de <b>${r1000(tiMin)}</b>.</div></div>${tip}
    <h3 class="sub2">Llegas a la entrega (${esc(ymLong(a.entrega))}) con</h3>
    <div class="rows">
      <div class="row"><span>Fondo de vivienda</span><span class="v num">${r1000(A.fv)}</span></div>
      <div class="row"><span>Fiducuenta<small>incluye tu fondo de emergencias (${r1000(a.TE)})</small></span><span class="v num">${r1000(A.fid)}</span></div>
      <div class="row"><span>Cesantías<small>solo vivienda</small></span><span class="v num">${r1000(A.ces)}</span></div>
      <div class="row"><span>Mutuo<small>${A.mutL ? "ya libre (desde abr 2029)" : "amarrado hasta abr 2029"}</small></span><span class="v num">${r1000(A.mut)}</span></div>
      <div class="row"><span>Protección SVA<small>${A.svaL ? `${r1000(A.svaL)} ya libre` : "la primera parte se libera en mar 2030"}</small></span><span class="v num">${r1000(A.sva)}</span></div>
      <div class="row"><span>Inversión<small>lo aportado (~); su valor real depende del mercado</small></span><span class="v num">${r1000(A.inv)}</span></div>
    </div>
    <h3 class="sub2">Todo lo que pagas por el apto y de dónde sale</h3>
    <div class="rows">${Object.entries(grp).map(([w, x]) => `<div class="row"><span>${esc(w)}<small>${Object.entries(x.src).map(([k, u]) => `${esc(SRC_NAME[k])} ${r1000(u)}`).join(" · ")}</small></span><span class="v num">${r1000(x.amt)}</span></div>`).join("")}
      <div class="row total"><span>Total<small>${a.S.subsidy ? `Luego te devuelven tu mitad del subsidio (${r1000(K.SUB / 2)}) al fondo de vivienda.` : "Sin subsidio en este escenario."}</small></span><span class="v num">${r1000(tot)}</span></div></div>
    <p class="note">Estimado: costos de la Especificación (rangos medios o caros según el escenario). Se ajusta con la fecha real y las cotizaciones.</p>`;
}

const BOL = [
  ["fv", "Fondo de vivienda", "Solo para el apto"], ["fidu", "Fiducuenta", "Aquí vive tu fondo de emergencias"],
  ["ces", "Cesantías", "Solo vivienda o estudio"], ["mutuo", "Mutuo", "Libre desde abr 2029"],
  ["sva", "Protección SVA", "Cada bono queda 3 años"], ["inv", "Inversión", "Lo aportado (~)"],
];
export function bolsas(row) {
  const lock = k => k === "mutuo" ? (row.ym >= K.MUT_FREE ? "libre" : "amarrado") : k === "sva" ? (row.svaFree ? `${mm(row.svaFree)} libre` : "amarrado") : k === "ces" ? "" : "libre";
  const free = row.fv + row.fidu + (row.ym >= K.MUT_FREE ? row.mutuo : 0) + row.svaFree + (row.inv || 0);
  return `<div class="rows">${BOL.map(([k, n, s]) => `<div class="row"><span>${n}<small>${s}${lock(k) ? ` · ${lock(k)}` : ""}</small></span><span class="v num">${r1000(row[k] || 0)}</span></div>`).join("")}
    <div class="row"><span>Fondo de emergencias<small>ya va dentro de la Fiducuenta · meta ${r1000(row.T)} · ${row.fidu >= row.T ? "completo" : `faltan ${r1000(row.T - row.fidu)}`}</small></span><span class="v num">${r1000(Math.min(row.T, row.fidu))}</span></div>
    <div class="row total"><span>Libre para usar<small>vivienda + Fiducuenta + Mutuo y SVA ya libres + inversión</small></span><span class="v num">${r1000(free)}</span></div></div>`;
}

const PH = { entrega: "Entrega", cruce: "Cruce", apto: "En el apto" };
export const phaseTag = r => (PH[r.ph] ? `<span class="badge ${r.ph === "cruce" ? "warn" : "info"}">${PH[r.ph]}</span>` : "");
/** Detalle de un mes proyectado: entradas, salidas, pagos del apto (y de dónde salen), ahorros, para ti y saldos. */
export function monthDetail(r) {
  const line = (sign, l, v, sub = "") => `<div class="row"><span>${sign} ${esc(l)}${sub ? `<small>${sub}</small>` : ""}</span><span class="v num">${r1000(v)}</span></div>`;
  return `<div class="rows">
    ${r.ent.map(e => line("+", e[0], e[1])).join("")}
    ${r.sal.map(e => line("−", e[0], e[1])).join("")}
    ${r.apto.map(e => line("Apto:", e[0], e[1], `sale de: ${e[2].map(([k, u]) => `${esc(SRC_NAME[k])} ${r1000(u)}`).join(" · ")}`)).join("")}
    ${r.ah.map(e => line("Ahorro:", e[0], e[1])).join("")}
    <div class="row total"><span>Para ti</span><span class="v num">${r1000(r.ti)}</span></div>
    ${r.libre > 1000 ? line("", "Libre del 50 % (bolsillos; en el apto: administración e imprevistos)", r.libre) : ""}
    <div class="row"><span><small>Saldos · vivienda ${mm(r.fv)} · Fiducuenta ${mm(r.fidu)} · cesantías ${mm(r.ces)} · Mutuo ${mm(r.mutuo)}${r.ym >= K.MUT_FREE ? "" : " (amarrado)"} · SVA ${mm(r.sva)} · inversión ${mm(r.inv || 0)}</small></span><span></span></div>
  </div>`;
}
export { ymLabel };
