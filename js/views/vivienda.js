// Vivienda: el plan de entrega del apto (qué pasa, cuánto cuesta, subsidio), «¿te alcanza?» con el mismo motor
// de toda la app y el simulador del crédito (método Bancolombia + ley). Fuente: Especificación, C7 y E6.
import { state } from "../core/model.js";
import { K } from "../core/ledger.js";
import { esc } from "../lib/format.js";
import { setHTML } from "../lib/dom.js";
import { COP, mm } from "./shared.js";
import { tile } from "./mes.js";
import { uni, controls, bindControls, verdict } from "./apto.js";

const V = K.V, CR = K.CR, SUB = K.SUB, TOPE = 7003200, CU = K.CUOTA;
const rng = (a, b) => `~${mm(a)}${Math.round(b / 1e5) !== Math.round(a / 1e5) ? `–${mm(b)}` : ""}`;
const row = (a, v, sb = "") => `<div class="row"><span>${a}${sb ? `<small>${sb}</small>` : ""}</span><span class="v num">${v}</span></div>`;

export function mount(el) {
  el.innerHTML = `<section class="term-head"><div><span class="eyebrow">Colonia · Torre 3 · apto 03Z</span><h2>Tu apto: plan de entrega</h2></div></section>
    <div id="vv-plan"></div>
    <article class="card" id="vv-mm"><div class="card-h"><div><h2>5 · ¿Te alcanza? De dónde sale cada peso</h2><p>Mismo cálculo que Universo, con tu inversión incluida.</p></div></div><div id="vv-ctl"></div><div id="vv-ver"></div><p class="note"><a href="#universo">Ver el mes a mes completo en Universo</a></p></article>
    <div id="vv-after"></div>
    <section class="term-head"><div><span class="eyebrow">Método Bancolombia + ley</span><h2>Simulador del crédito</h2></div></section>
    <p class="muted">Pon los datos como van a estar el día del estudio. Lo que escribas queda guardado solo en este dispositivo.</p>
    <div id="vv-sim"></div>`;
  bindControls(el, render);
  bindSim(el);
}

function planHTML() {
  const esc0 = [["Notaría de la compraventa (0,27 %)", 0.0027 * V, 0.0027 * V], ["Beneficencia y registro (1,67–2 %)", 0.0167 * V, 0.02 * V], ["Notaría de la hipoteca (0,27–0,30 % del crédito)", 0.0027 * CR, 0.003 * CR], ["Avalúo del banco", 4e5, 12e5], ["4x1000 del desembolso (puede aplicar)", 0.004 * CR, 0.004 * CR]];
  const f1 = [["Pisos (~55 m², porcelanato instalado)", 10e6, 14e6], ["Estuco y pintura de muros y techos", 4e6, 6e6], ["Baño principal completo", 5.5e6, 8e6], ["Calentador y lámparas", 2e6, 3e6]];
  const f2 = [["Puertas interiores y closets", 6e6, 10e6], ["Muebles altos de cocina", 3e6, 5e6], ["Zócalos y detalles", 1e6, 2e6]];
  const sL = a => a.reduce((s, x) => s + x[1], 0), sH = a => a.reduce((s, x) => s + x[2], 0), eL = sL(esc0), eH = sH(esc0), sub1 = 0.01 * CR;
  const dia = [[eL / 2, eH / 2], [0.6 * sub1, 1.2 * sub1], [sL(f1) / 2, sH(f1) / 2], [3 * CU, 3 * CU]];
  const dL = dia.reduce((s, x) => s + x[0], 0), dH = dia.reduce((s, x) => s + x[1], 0), f2L = sL(f2) / 2, f2H = sH(f2) / 2;
  return `<div class="tiles six">
      ${tile("Área (bruta)", `67 m²`, `incluye muros`)}
      ${tile("Valor total", `${mm(V)}`, `con parqueadero y útil`)}
      ${tile("Crédito (70 %)", `${mm(CR)}`, `tasa de empleado ~7 % a 20 años`)}
      ${tile("Cuota", `60 / 40`, `tú · Isabel`)}
      ${tile("Escrituras y acabados", `50 / 50`, `entre los dos`)}
      ${tile("Entrega", `2029–2030`, `36 meses de obra + hasta 12 de prórroga`)}</div>
    <article class="card"><h2>1 · Qué pasa y en qué orden</h2><ol class="olist">
      <li><b>31 jul 2028</b> · Terminan la cuota inicial. Desde sep 2028 esa plata queda libre en el plan.</li>
      <li><b>2029–2030</b> · Entregan el apto en obra gris. Desde ese día corren los <b>intereses de subrogación</b> hasta que el banco desembolse.</li>
      <li><b>Ese mes o el siguiente</b> · Firman la escritura y el banco desembolsa (puede tardar más de un mes). Aquí se pagan notaría, beneficencia y registro.</li>
      <li><b>~1 mes después del desembolso</b> · Llega la primera cuota: tu 60 % ≈ ${COP(CU)} al mes.</li>
      <li><b>1–2 meses</b> · Acabados fase 1, lo necesario para vivir. Siguen pagando arriendo: son los meses de cruce.</li>
      <li><b>Mudanza</b> · Termina el arriendo. Lo ideal es que coincida con el 14 de agosto (fin del contrato) avisando por escrito antes del 14 de mayo. Si salen antes, la ley pide 3 meses de aviso y 3 de canon de indemnización.</li>
      <li><b>Los meses siguientes</b> · Acabados fase 2, pagados mes a mes con lo que dejan de pagar de arriendo.</li></ol></article>
    <article class="card"><h2>2 · Qué trae el apto y qué falta</h2>
        <h3 class="sub2">Ya viene</h3><ul><li>Baño social terminado (porcelanato, sanitario, mueble, grifería, cabina)</li><li>Cocina: mesón en granito, mueble inferior, pozuelo y estufa a gas</li><li>Ventanas, puerta de entrada y balcón enchapado</li><li>Redes de gas y luz con medidores</li></ul>
        <h3 class="sub2">Les toca a ustedes</h3><ul><li>Pisos de sala, comedor, alcobas, cocina, ropas y baño principal</li><li>Estuco y pintura</li><li>Baño principal</li><li>Puertas interiores y closets</li><li>Muebles altos de cocina y calentador</li></ul>
        <p class="note">Según el anexo de especificaciones (Colonia T3, 2025). La constructora puede cambiar un acabado por otro de valor parecido.</p></article>
    <article class="card"><h2>3 · Cuánto cuesta</h2><p class="muted">Cifras con ~ son estimados: se ajustan con la fecha real y las cotizaciones.</p>
      <div class="grid g2"><div><h3 class="sub2">Escrituras (entre los dos)</h3><div class="rows">${esc0.map(x => row(esc(x[0]), rng(x[1], x[2]))).join("")}
        ${row("<b>Total</b>", `<b>${rng(eL, eH)}</b>`)}${row("Subsidio del banco (lo devuelven después)", `−${COP(SUB)}`)}${row("<b>Tu 50 % después del subsidio</b>", `<b>${rng((eL - SUB) / 2, (eH - SUB) / 2)}</b>`)}</div></div>
      <div><h3 class="sub2">Acabados (entre los dos, estimado)</h3><div class="rows">${f1.map(x => row(esc(x[0]), rng(x[1], x[2]), "fase 1")).join("")}${f2.map(x => row(esc(x[0]), rng(x[1], x[2]), "fase 2")).join("")}
        ${row("<b>Tu 50 %</b>", `<b>${rng((sL(f1) + sL(f2)) / 2, (sH(f1) + sH(f2)) / 2)}</b>`)}</div></div></div>
      <h3 class="sub2">Gastos de la entrega (tu parte)</h3><div class="rows">${row("Intereses de subrogación, 1–2 meses", rng(0.6 * sub1, 1.2 * sub1), "Tu 60 %. Supone ~1 % al mes sobre el crédito: pide la tasa real a la constructora")}${row("3 meses de arriendo + cuota a la vez", COP(3 * CU), "Tu 60 % de la cuota; el arriendo ya está en tu aporte al hogar")}
        ${row("<b>Todo lo tuyo</b>", `<b>${rng(dL + f2L - SUB / 2, dH + f2H - SUB / 2)}</b>`)}</div></article>
    <article class="card"><h2>4 · Subsidio de escrituras del banco</h2>
        <p>Bancolombia reconoce hasta <b>${COP(SUB)}</b> de notaría, rentas y registro. Solo lo puede pedir <b>una</b> persona.</p>
        <div class="rows">${row("Crédito con tasa de empleado y ser titular", "Los dos")}${row(`Sueldo hasta ${COP(TOPE)} (tope vigente)`, "Tú: en riesgo", "Con +2,5 % en 2027 quedarías en ~7.020.000 y pasarías el tope, salvo que el tope también suba.")}${row("Isabel con el mismo tope", "Ella: sí", "Gana ~5,6–5,8 M: queda debajo.")}</div>
        <p><b>Recomendación: que lo pida Isabel</b> y se reparten el subsidio 50/50, como las escrituras.</p>
        <p class="note">Se pide por Conectados con el acta de aprobación del crédito, el visto bueno de la tasa especial y las facturas a nombre de quien está en el crédito (máximo 9 meses). No cubre avalúo, abogado ni retención. Si el crédito sale con tasa comercial y luego pasa a especial, no aplica. No se sabe si el tope sube cada año: pregúntalo.</p></article>`;
}
const AFTER = `<article class="card"><h2>6 · Qué hacer y cuándo</h2><div class="rows">
    ${row("<b>Ahora</b>", "", "Pedir a la constructora la fecha de inicio de obra (de ahí sale la entrega de contrato) y el área privada del 03Z.")}
    ${row("<b>2028</b>", "", `Preguntar en Conectados si el tope de ${COP(TOPE)} sube cada año. Pedir a la constructora la tasa del crédito constructor (subrogación).`)}
    ${row("<b>6 meses antes</b>", "", "Hacer 2–3 cotizaciones de acabados con el área real y separar fase 1 y fase 2.")}
    ${row("<b>3 meses antes</b>", "", "Avisar por escrito al arrendador que no renuevan.")}
    ${row("<b>Escritura</b>", "", "Que el crédito salga con tasa de empleado desde el principio. Facturas de notaría, rentas y registro a nombre de Isabel.")}
    ${row("<b>Hasta 9 meses después</b>", "", "Isabel radica el subsidio por Conectados y te pasa tu mitad.")}</div></article>
  <details class="card"><summary>Fuentes de esta parte</summary><div class="prose">
    <p><b>Tus documentos.</b> Cotizador de la constructora (67 m² brutos, 561.450.000, crédito 393.015.000, inicial hasta 31 jul 2028). Orden de promesa (entrega en 36 meses desde el inicio + 12 de prórroga; obra gris; intereses de subrogación). Anexo de especificaciones Colonia T3.</p>
    <p><b>Escrituras.</b> Notaría 0,27 % comprador, hipoteca +0,27–0,30 %, beneficencia y registro 1,67–2 % (blog Bancolombia, Metrocuadrado). Avalúo 400.000–1.200.000. 4x1000 del desembolso.</p>
    <p><b>Acabados.</b> En Medellín, porcelanato instalado desde 180.000/m² y un baño desde 5.500.000 (2026). Las demás partidas son estimados: confírmalas con cotizaciones.</p>
    <p><b>Subsidio.</b> Respuesta de Beneficios de empleado (14 dic 2026). <b>Arriendo.</b> Ley 820 de 2003, art. 24.</p></div></details>`;

// ------------------------------------------------------------------ simulador del crédito (Especificación E6)
const KEY = "cp.sim.v1";
const S0 = () => ({ fecha: "2028-09-01", quien: "dos", p: [{ bruto: 0, neto: 0, nac: "", ing: "2026-02-02" }, { bruto: 5820000, neto: 5179800, nac: "", ing: "2024-10-04" }],
  deu: [{ q: 1, l: "Deudas de ella", s: 0, c: 400000 }], tc: [{ q: 0, l: "Tarjeta Bancolombia", cupo: 16000000, usado: 0 }], ctc: 1, tcp: 4,
  arr: 0, serv: 400000, comida: 1500000, otros: 0, ini: 0, carr: 1, cini: 1, valor: V, smmlv: 1750905, monto: 393000000, tasa: 7, plazo: 20, emp: true, segAuto: 1, segMan: 250000, src: null });
const n0 = v => (Number.isFinite(+v) && +v >= 0 ? Math.round(+v) : 0);
const d0 = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : "");
function loadS() {
  let x = null; try { x = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { x = null; }
  const S = S0(); if (!x || typeof x !== "object") return { S, fresh: true };
  S.fecha = d0(x.fecha) || S.fecha; S.quien = ["dos", "yo", "ella"].includes(x.quien) ? x.quien : "dos";
  if (Array.isArray(x.p)) S.p = [0, 1].map(i => ({ bruto: n0(x.p[i]?.bruto), neto: n0(x.p[i]?.neto), nac: d0(x.p[i]?.nac), ing: d0(x.p[i]?.ing) }));
  if (Array.isArray(x.deu)) S.deu = x.deu.slice(0, 20).map(d => ({ q: +d.q ? 1 : 0, l: String(d.l || "").slice(0, 60), s: n0(d.s), c: n0(d.c) }));
  if (Array.isArray(x.tc)) S.tc = x.tc.slice(0, 10).map(d => ({ q: +d.q ? 1 : 0, l: String(d.l || "").slice(0, 60), cupo: n0(d.cupo), usado: n0(d.usado) }));
  for (const k of ["arr", "serv", "comida", "otros", "ini", "valor", "smmlv", "monto", "segMan"]) if (x[k] != null) S[k] = n0(x[k]);
  for (const k of ["ctc", "carr", "cini", "segAuto"]) if (x[k] != null) S[k] = +x[k] ? 1 : 0;
  S.tcp = Number.isFinite(+x.tcp) ? Math.min(20, Math.max(0, +x.tcp)) : 4; S.tasa = Number.isFinite(+x.tasa) ? Math.min(40, Math.max(0, +x.tasa)) : 7;
  S.plazo = [5, 10, 15, 20].includes(+x.plazo) ? +x.plazo : 20; S.emp = x.emp !== false;
  S.src = x.src && typeof x.src.mes === "string" ? { mes: x.src.mes.slice(0, 7), lab: String(x.src.lab || "").slice(0, 60), edit: !!x.src.edit } : null;
  return { S, fresh: false };
}
let S, fresh;
const saveS = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* sin espacio: se pierde solo lo del simulador */ } };
const MESL = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const TCMIN = { "2026-12": 208000, "2027-01": 207600, "2027-02": 177000, "2027-03": 100000 };
/** Datos tuyos de un mes del plan: sueldo y neto de la colilla, cuotas FEBANC, mínimo de la tarjeta, arriendo, inicial, fijos. */
function fromPlan(mo) {
  const nb = mo.blocks.filter(b => b.tit === "Nómina" && b.nom); if (!nb.length) return null;
  const nom = nb[nb.length - 1].nom, g = k => nom.filter(([x]) => x.startsWith(k)).reduce((s, [, v]) => s + v, 0);
  const sueldo = g("Sueldo"), neto = 2 * (sueldo + g("Subsidio") + g("Salud") + g("Pensión") + g("Retención"));
  const CRED = { 1: "Crédito 1 FEBANC", 2: "Crédito 2 FEBANC", 3: "Crédito 3 FEBANC" }, CK = { 1: "c1", 2: "c2", 3: "c3" };
  const deu = []; [1, 2, 3].forEach(n => { const c = -2 * g(`Cuota Crédito ${n}`); if (c > 0) deu.push({ q: 0, l: CRED[n], s: Math.round(mo.d[CK[n]]), c }); });
  if (TCMIN[mo.id]) deu.push({ q: 0, l: "Tarjeta Bancolombia (mínimo)", s: Math.round(mo.d.tc), c: TCMIN[mo.id] });
  const its = nb.flatMap(b => b.items);
  if (mo.id === "2026-12") deu.splice(0, deu.length, { q: 0, l: CRED[1], s: 33619669, c: 698614 }, { q: 0, l: CRED[2], s: 9406286, c: 159960 }, { q: 0, l: CRED[3], s: 7430018, c: 402550 }, { q: 0, l: "Tarjeta Bancolombia (mínimo)", s: 3000000, c: 208000 });
  return { lab: mo.id === "2026-12" ? "diciembre 2026 (saldos de hoy)" : `${MESL[mo.m - 1]} ${mo.y}`, bruto: Math.round(2 * sueldo), neto: Math.round(neto), deu, arr: its.filter(i => /^Aporte al hogar/.test(i.l)).reduce((s, i) => s + i.a, 0), ini: its.some(i => /^Inicial del apto/.test(i.l)) ? 2521000 : 0, otros: Math.round(75000 - 2 * g("Póliza SURA")) };
}
function fillPlan(mid) {
  const mo = state.planData?.months.find(m => m.id === mid), sm = mo && fromPlan(mo); if (!sm) return false;
  S.p[0].bruto = sm.bruto; S.p[0].neto = sm.neto; S.arr = sm.arr; S.ini = sm.ini; S.otros = sm.otros;
  S.deu = [...sm.deu, ...S.deu.filter(d => +d.q === 1)]; S.src = { mes: mid, lab: sm.lab, edit: false }; return true;
}
const P1 = x => `${Number.isFinite(x) ? (x * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 }) : "—"} %`;
const dp = s => { const [y, m, d] = String(s || "").split("-").map(Number); return y ? { y, m: m || 1, d: d || 1 } : null; };
const ageAt = (nac, f) => { const a = dp(nac), b = dp(f); if (!a || !b) return null; let k = b.y - a.y; if (b.m < a.m || (b.m === a.m && b.d < a.d)) k--; return k; };
const monthsAt = (ing, f) => { const a = dp(ing), b = dp(f); if (!a || !b) return null; let k = (b.y - a.y) * 12 + (b.m - a.m); if (b.d < a.d) k--; return k; };
const yTxt = mo => `${Math.floor(mo / 12)} años y ${mo % 12} ${mo % 12 === 1 ? "mes" : "meses"}`;
const vidaRate = a => (0.005 + 0.0004 * Math.max(0, (a == null ? 30 : a) - 18)) / 100; // estimado entre las tarifas publicadas
const NM = ["Tú", "Ella"];
const inP = i => S.quien === "dos" || (S.quien === "yo" && i === 0) || (S.quien === "ella" && i === 1);

function calc() {
  const f = S.fecha, P = [0, 1].filter(inP);
  const bruto = P.reduce((s, i) => s + S.p[i].bruto, 0), neto = P.reduce((s, i) => s + S.p[i].neto, 0);
  const dP = S.deu.filter(d => P.includes(+d.q) && (d.c || d.s)), cuotas = dP.reduce((s, d) => s + d.c, 0), saldos = dP.reduce((s, d) => s + d.s, 0);
  const G = [["Arriendo", S.carr ? S.arr : 0], ["Servicios e internet", S.serv], ["Comida y mercado", S.comida], ["Otros fijos", S.otros], ["Inicial del apto", S.cini ? S.ini : 0]];
  const tP = S.tc.filter(d => P.includes(+d.q) && d.cupo), libre = tP.reduce((s, d) => s + Math.max(0, d.cupo - d.usado), 0), tcp = S.tcp / 100, tcImp = S.ctc ? Math.round(libre * tcp) : 0;
  const fijos = G.reduce((s, x) => s + x[1], 0) + tcImp, cap = neto - fijos - cuotas, tope = 0.4 * bruto, cmax = Math.min(cap, tope);
  const ea = S.tasa / 100, n = S.plazo * 12, r = Math.pow(1 + ea, 1 / 12) - 1, fac = r > 0 ? r / (1 - Math.pow(1 + r, -n)) : 1 / n;
  const ages = P.map(i => ageAt(S.p[i].nac, f)), inc = S.segAuto ? S.valor * 0.0001378 * 1.19 : 0, vr = S.segAuto ? ages.reduce((s, a) => s + vidaRate(a), 0) : 0;
  const seg = m => (S.segAuto ? inc + vr * m : S.segMan);
  const vis = S.valor <= 150 * S.smmlv, pct = vis ? 0.8 : 0.7, maxFin = pct * S.valor;
  const mCuota = Math.max(0, S.segAuto ? (cmax - inc) / (fac + vr) : (cmax - S.segMan) / fac), maxM = Math.min(mCuota, maxFin);
  const lim = mCuota >= maxFin ? `el ${Math.round(pct * 100)} % del valor del apto` : cap <= tope ? "su capacidad de pago" : "el tope legal del 40 %";
  const cuotaP = fac * S.monto + seg(S.monto), carga = (cuotas + tcImp + cuotaP) / (bruto || 1), margen = cap - cuotaP;
  return { f, P, bruto, neto, dP, cuotas, saldos, tP, libre, tcp, tcImp, G, fijos, cap, tope, cmax, ea, fac, ages, inc, vr, seg, vis, pct, maxFin, mCuota, maxM, lim, cuotaP, carga, margen };
}
function reqs(c) {
  const R = [], add = (ok, t, src, vv, hard) => R.push({ ok, t, src, vv, hard }), f = c.f;
  c.P.forEach((i, k) => { const a = c.ages[k]; add(a == null ? null : a >= 23 && a <= 74, `${i ? "Edad de ella" : "Tu edad"}: de 23 a 74 años`, "Bancolombia", a == null ? "falta la fecha de nacimiento" : `${a} años`, true); });
  const pi = c.P.reduce((x, i) => (S.p[i].bruto > S.p[x].bruto ? i : x), c.P[0]);
  add(S.p[pi].bruto >= 3 * S.smmlv, `Deudor principal (${pi ? "ella" : "tú"}): mínimo 3 salarios mínimos`, "Bancolombia", `${COP(S.p[pi].bruto)} de ${COP(3 * S.smmlv)}`, true);
  c.P.forEach(i => { const mo = monthsAt(S.p[i].ing, f); add(mo == null ? null : mo >= 12, `${i ? "Antigüedad de ella" : "Tu antigüedad"}: mínimo 1 año`, "Bancolombia", mo == null ? "falta la fecha de ingreso" : yTxt(Math.max(mo, 0)), true); });
  add(S.monto <= c.maxFin + 1, `Monto: máximo el ${Math.round(c.pct * 100)} % del valor (${c.vis ? "VIS" : "No VIS"})`, "Bancolombia y ley de vivienda", `${COP(S.monto)} de ${COP(c.maxFin)}`, true);
  add(S.plazo >= 5 && S.plazo <= 20, "Plazo: de 5 a 20 años en pesos", "Bancolombia", `${S.plazo} años`, true);
  add(c.cuotaP <= c.tope, "Cuota: máximo 40 % de lo que ganan en bruto", "Decreto 0583 de 2025", `${P1(c.cuotaP / (c.bruto || 1))} (${COP(c.cuotaP)})`, true);
  add(c.cuotaP <= c.cap, "Cuota: cabe en la capacidad de pago", "Método Bancolombia", `${COP(c.cuotaP)} de ${COP(c.cap)}`, true);
  if (S.emp) {
    c.P.forEach(i => { const mo = monthsAt(S.p[i].ing, f); add(mo == null ? null : mo >= 24, `Tasa de empleado: ${i ? "ella lleva" : "llevas"} 2 años en el banco`, "Beneficio de empleados", mo == null ? "falta la fecha de ingreso" : yTxt(Math.max(mo, 0)), false); });
    add(S.plazo <= 20, "Tasa de empleado: plazo de máximo 20 años", "Beneficio de empleados", `${S.plazo} años`, false);
  }
  const a2 = c.ages.filter(a => a != null); if (a2.length) add(Math.max(...a2) + S.plazo <= 75, "Seguro de vida: cubre hasta los 75 años", "Bancolombia", `edad al terminar: ${Math.max(...a2) + S.plazo}`, false);
  return R;
}

const fmtN = v => (v ? Math.round(v).toLocaleString("es-CO") : "");
const digits = v => n0(String(v).replace(/\D/g, ""));
const money = (path, label, hint = "") => `<label class="field">${label}<input type="text" class="money" inputmode="numeric" autocomplete="off" data-s="${path}" value="${fmtN(get(path))}">${hint ? `<span class="hint">${hint}</span>` : ""}</label>`;
const get = p => p.split(".").reduce((o, k) => o?.[k], S);
const set = (p, v) => { const ks = p.split("."), l = ks.pop(); ks.reduce((o, k) => o[k], S)[l] = v; };
const seg = (key, opts) => `<div class="seg" role="group">${opts.map(([v, t]) => `<button type="button" data-sk="${key}" data-v="${v}" aria-pressed="${String(S[key]) === String(v)}">${t}</button>`).join("")}</div>`;

function simForm() {
  const mid = S.fecha.slice(0, 7), canLoad = !!state.planData?.months.some(m => m.id === mid);
  return `<details class="card" open><summary><b>1 · Fecha e ingresos</b></summary><div class="form">
      <label class="field">Fecha del estudio<input type="date" data-s="fecha" value="${S.fecha}"></label>
      <div class="field"><span>¿Quién pide el crédito?</span>${seg("quien", [["dos", "Los dos"], ["yo", "Solo yo"], ["ella", "Solo ella"]])}</div></div>
      <p class="hint">${canLoad ? `Al cambiar la fecha se cargan tus datos del plan de ese mes (sueldo, cuotas, arriendo, inicial, fijos). Lo de ella no cambia.` : "Esta fecha está fuera del plan (dic 2026 a dic 2028): revisa tus datos a mano."}</p>
      ${canLoad ? `<button type="button" class="btn sm ghost" data-sim="load">Volver a cargar mis datos del plan</button>` : ""}
      <div class="grid g2">${[0, 1].map(i => `<div class="${inP(i) ? "" : "dim"}"><h3 class="sub2">${NM[i]}${inP(i) ? "" : " · no pide"}</h3><div class="form">
        ${money(`p.${i}.bruto`, "Sueldo bruto al mes")}${money(`p.${i}.neto`, "Sueldo neto al mes")}
        <label class="field">Fecha de nacimiento<input type="date" data-s="p.${i}.nac" value="${S.p[i].nac}"></label>
        <label class="field">Entró a trabajar<input type="date" data-s="p.${i}.ing" value="${S.p[i].ing}"></label></div>
        <button type="button" class="btn sm ghost" data-sim="est" data-i="${i}">Estimar el neto (89 % del bruto)</button></div>`).join("")}</div></details>
    <details class="card"><summary><b>2 · Deudas y tarjetas</b></summary>
      <p class="muted">Una fila por crédito, tarjeta o libranza que tengan ese día. El banco usa la cuota mensual.</p>
      ${S.deu.map((d, i) => `<div class="form sim-row"><label class="field">De quién<select data-d="${i}" data-k="q"><option value="0" ${+d.q === 0 ? "selected" : ""}>Tú</option><option value="1" ${+d.q === 1 ? "selected" : ""}>Ella</option></select></label>
        <label class="field">Deuda<input type="text" maxlength="60" data-d="${i}" data-k="l" value="${esc(d.l)}"></label>
        <label class="field">Saldo<input type="text" class="money" inputmode="numeric" autocomplete="off" data-d="${i}" data-k="s" value="${fmtN(d.s)}"></label>
        <label class="field">Cuota al mes<input type="text" class="money" inputmode="numeric" autocomplete="off" data-d="${i}" data-k="c" value="${fmtN(d.c)}"></label>
        <button type="button" class="btn sm ghost" data-sim="del" data-i="${i}">Quitar</button></div>`).join("") || `<p class="muted">Sin deudas.</p>`}
      <button type="button" class="btn sm" data-sim="add">Agregar deuda</button>
      <h3 class="sub2">Cupos de tarjetas</h3><p class="muted">El banco puede ver el cupo libre como deuda posible.</p>
      ${S.tc.map((d, i) => `<div class="form sim-row"><label class="field">De quién<select data-t="${i}" data-k="q"><option value="0" ${+d.q === 0 ? "selected" : ""}>Tú</option><option value="1" ${+d.q === 1 ? "selected" : ""}>Ella</option></select></label>
        <label class="field">Tarjeta<input type="text" maxlength="60" data-t="${i}" data-k="l" value="${esc(d.l)}"></label>
        <label class="field">Cupo total<input type="text" class="money" inputmode="numeric" autocomplete="off" data-t="${i}" data-k="cupo" value="${fmtN(d.cupo)}"></label>
        <label class="field">Usado<input type="text" class="money" inputmode="numeric" autocomplete="off" data-t="${i}" data-k="usado" value="${fmtN(d.usado)}"></label>
        <button type="button" class="btn sm ghost" data-sim="deltc" data-i="${i}">Quitar</button></div>`).join("") || `<p class="muted">Sin tarjetas.</p>`}
      <button type="button" class="btn sm" data-sim="addtc">Agregar tarjeta</button>
      <div class="form"><div class="field"><span>¿El banco cuenta el cupo libre?</span>${seg("ctc", [[1, "Sí (prudente)"], [0, "No"]])}</div>
        <label class="field">Cuota que le asigna al cupo libre (% al mes)<input type="number" min="0" max="20" step="0.1" data-s="tcp" value="${S.tcp}"><span class="hint">Lo típico es 4–5 %; los más flexibles, ~0,6 %.</span></label></div></details>
    <details class="card"><summary><b>3 · Gastos fijos</b></summary><div class="form">
      ${money("arr", "Arriendo")}${money("serv", "Servicios e internet")}${money("comida", "Comida y mercado")}${money("otros", "Otros fijos", "Celular, ayudas, pólizas, transporte")}${money("ini", "Inicial del apto que aún pagan", "0 si ya terminaron")}
      <div class="field"><span>¿El banco resta el arriendo?</span>${seg("carr", [[1, "Sí (prudente)"], [0, "No"]])}</div>
      <div class="field"><span>¿El banco resta la inicial?</span>${seg("cini", [[1, "Sí (prudente)"], [0, "No"]])}</div></div>
      <p class="hint">No se sabe si Bancolombia resta el arriendo y la inicial. Pregúntalo en el estudio.</p></details>
    <details class="card"><summary><b>4 · Apartamento y crédito</b></summary><div class="form">
      ${money("valor", "Valor del apartamento")}${money("smmlv", "Salario mínimo de ese año", "2026: 1.750.905. Actualízalo cada enero.")}${money("monto", "Monto que van a pedir")}
      <label class="field">Tasa (% efectivo anual)<input type="number" min="0" max="40" step="0.1" data-s="tasa" value="${S.tasa}"></label>
      <div class="field"><span>Tasas de referencia</span>${seg("tasa", [[7, "7 % empleado"], [13, "13 %"], [15.4, "15,4 % normal"]])}</div>
      <div class="field"><span>Plazo</span>${seg("plazo", [[10, "10 años"], [15, "15 años"], [20, "20 años"]])}</div>
      <label class="field inline"><input type="checkbox" data-s="emp" ${S.emp ? "checked" : ""}> Es la tasa de empleado (2 años en el banco y máximo 20 años)</label>
      <div class="field"><span>Seguros</span>${seg("segAuto", [[1, "Tarifas de Bancolombia"], [0, "A mano"]])}</div>
      ${S.segAuto ? "" : money("segMan", "Seguros al mes")}</div>
      <button type="button" class="btn sm ghost" data-sim="max">Poner el máximo que financia el banco</button></details>
    <article class="card" id="vv-res"></article>`;
}
function resultHTML() {
  const c = calc(), R = reqs(c), hard = R.filter(x => x.hard && x.ok === false), miss = R.filter(x => x.ok === null), soft = R.filter(x => !x.hard && x.ok === false);
  const otherHard = hard.filter(x => !x.t.startsWith("Cuota: cabe")), capFail = c.cuotaP > c.cap;
  const st = otherHard.length ? "n" : capFail ? "b" : c.margen < 500000 || c.carga > 0.35 ? "m" : "a";
  const PB = { a: ["pos", "Probabilidad alta"], m: ["warn", "Probabilidad media"], b: ["neg", "Probabilidad baja"], n: ["neg", "No pasa"] }[st], ok = c.maxM >= S.monto;
  const why = st === "n" ? otherHard.map(x => `${esc(x.t)} · ${esc(x.vv)}`).join("<br>")
    : st === "b" ? `La cuota de ${COP(c.cuotaP)} supera la capacidad de pago (${COP(c.cap)}) por <b>${COP(-c.margen)}</b>. Para que quepa: bajar gastos o cuotas en ese valor, o pedir hasta ${mm(c.maxM)}.`
    : st === "m" ? (c.margen < 500000 ? `Cabe, pero solo sobran <b>${COP(c.margen)}</b> de capacidad.` : `Cabe, pero todas las cuotas juntas serían el <b>${P1(c.carga)}</b> de lo que ganan en bruto (tu límite: 35 %).`)
    : `Cabe: les quedan libres <b>${COP(c.margen)}</b> al mes después de gastos, deudas e hipoteca.`;
  const src = S.src ? (S.src.edit ? `datos del plan de ${S.src.lab}, editados` : `datos del plan de ${S.src.lab}`) : "datos puestos a mano";
  return `<div class="card-h"><div><h2>Resultado</h2><p>${esc(src)} · ${(c.ea * 100).toLocaleString("es-CO")} % · ${S.plazo} años</p></div><span class="badge ${PB[0]}">${PB[1]}</span></div>
    <div class="tiles">${tile("Les prestarían hasta", `<span class="${ok ? "pos" : "neg"}">${mm(c.maxM)}</span>`, `lo limita ${esc(c.lim)}`)}
      ${tile("Cuota con seguros", COP(c.cuotaP), `${P1(c.cuotaP / (c.bruto || 1))} del bruto`)}
      ${tile("Tu 60 %", `${COP(0.6 * c.cuotaP)}`, `lo que usa tu plan: ${COP(CU)}`)}</div>
    <p>${ok ? `<b class="pos">Alcanza</b> para los ${mm(S.monto)}.` : `Para los ${mm(S.monto)} <b class="neg">faltan ${mm(S.monto - c.maxM)}</b>.`}</p>
    <div class="alert ${PB[0]}" role="status"><div>${why}${soft.length ? `<br>${soft.map(x => `Aviso: ${esc(x.t)} · ${esc(x.vv)}`).join("<br>")}` : ""}${miss.length ? `<br>Faltan datos: ${[...new Set(miss.map(x => x.vv))].map(esc).join(", ")}.` : ""}</div></div>
    <h3 class="sub2">Prueba 1 · la ley (sobre lo bruto)</h3><div class="rows">${row("Lo que ganan en bruto", COP(c.bruto))}${row("Cuota de la hipoteca con seguros", COP(c.cuotaP))}${row("<b>Cuota ÷ bruto</b> (máximo 40 %)", `<span class="${c.cuotaP > c.tope ? "neg" : "pos"}">${P1(c.cuotaP / (c.bruto || 1))}</span>`)}</div>
    <h3 class="sub2">Prueba 2 · capacidad de pago (sobre lo neto)</h3><div class="rows">${row("Lo que ganan neto", COP(c.neto))}${row(`− Gastos fijos${c.tcImp ? " y cupos de tarjeta" : ""}`, COP(c.fijos))}${row("− Cuotas de deudas", COP(c.cuotas))}${row("<b>= Capacidad de pago</b>", COP(c.cap))}${row("− Cuota de la hipoteca", COP(c.cuotaP))}${row("<b>= Les queda libre</b>", `<span class="${c.margen < 0 ? "neg" : "pos"}">${COP(c.margen)}</span>`)}</div>
    <h3 class="sub2">Prueba 3 · tu regla (todas las cuotas sobre lo bruto)</h3><div class="rows">${row(`Deudas${c.tcImp ? " + cupos" : ""} + hipoteca`, COP(c.cuotas + c.tcImp + c.cuotaP))}${row("<b>÷ bruto</b> (tu límite 35 %)", `<span class="${c.carga > 0.35 ? "neg" : "pos"}">${P1(c.carga)}</span>`)}</div>
    <details><summary>Requisitos · ${R.filter(x => x.ok).length} de ${R.length} cumplen</summary><div class="rows req">${R.map(x => `<div class="row"><span><b class="${x.ok === null ? "" : x.ok ? "pos" : "neg"}">${x.ok === null ? "?" : x.ok ? "Sí" : "No"}</b> ${esc(x.t)}<small>${esc(x.src)}${x.hard ? "" : " · aviso"}</small></span><span class="v">${esc(x.vv)}</span></div>`).join("")}</div></details>
    <details><summary>Fuentes y supuestos</summary><div class="prose">
      <p><b>40 % de los ingresos.</b> La primera cuota no puede pasar del 40 % de los ingresos familiares (Decreto 0583 de 2025).</p>
      <p><b>Capacidad de pago.</b> Ingresos netos − gastos fijos (cuotas, tarjetas, arriendo, servicios, comida). Guía de capacidad de endeudamiento, blog Bancolombia.</p>
      <p><b>Financiación.</b> Hasta 70 % del valor en No VIS y 80 % en VIS. <b>VIS en Medellín:</b> hasta 150 salarios mínimos.</p>
      <p><b>Condiciones.</b> Plazo de 5 a 20 años en pesos, edad de 23 a 74 años, deudor principal con mínimo 3 salarios mínimos y 1 año de antigüedad.</p>
      <p><b>Seguros.</b> Incendio y terremoto 0,1378 por mil al mes + IVA sobre el valor; vida deudor 0,0050 % al mes a los 18 años y +0,0004 % por año (estimado).</p>
      <p><b>Tasa de empleado 7 %.</b> 2 años de antigüedad y máximo 20 años: dato tuyo, confírmalo por escrito.</p>
      <p><b>Probabilidad.</b> Criterio del simulador; el banco además revisa centrales de riesgo y políticas internas.</p></div></details>`;
}
/** Repinta sin cerrar las secciones que estaban abiertas. */
function keepOpen(sel, paint) {
  const open = [...document.querySelectorAll(`${sel} details`)].map(d => d.open);
  paint();
  document.querySelectorAll(`${sel} details`).forEach((d, i) => { if (open[i] != null) d.open = open[i]; });
}
const renderRes = () => keepOpen("#vv-res", () => setHTML("#vv-res", resultHTML()));
const renderSim = () => keepOpen("#vv-sim", () => { setHTML("#vv-sim", simForm()); setHTML("#vv-res", resultHTML()); });
function bindSim(el) {
  const touched = () => { if (S.src) S.src.edit = true; };
  const update = () => { saveS(); renderRes(); };
  el.addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.s) {
      const p = t.dataset.s;
      if (t.type === "checkbox") set(p, t.checked);
      else if (t.type === "date") {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(t.value)) return;
        set(p, t.value);
        if (p === "fecha") { const mid = t.value.slice(0, 7); if (!S.src || S.src.mes !== mid) { if (!fillPlan(mid)) touched(); saveS(); renderSim(); return; } }
      }
      else if (p === "tcp" || p === "tasa") set(p, Math.max(0, +t.value || 0));
      else { set(p, digits(t.value)); touched(); }
      update(); return;
    }
    if (t.dataset.d != null) { const d = S.deu[+t.dataset.d], k = t.dataset.k; d[k] = k === "l" ? t.value.slice(0, 60) : k === "q" ? +t.value : digits(t.value); touched(); update(); return; }
    if (t.dataset.t != null) { const d = S.tc[+t.dataset.t], k = t.dataset.k; d[k] = k === "l" ? t.value.slice(0, 60) : k === "q" ? +t.value : digits(t.value); update(); }
  });
  el.addEventListener("change", e => {
    const t = e.target;
    if (t.classList.contains("money")) t.value = fmtN(digits(t.value)); // al salir del campo: con puntos de miles
  });
  el.addEventListener("click", e => {
    const b = e.target.closest("[data-sk]");
    if (b) { const k = b.dataset.sk, v = b.dataset.v; S[k] = k === "quien" ? v : +v; saveS(); renderSim(); return; }
    const a = e.target.closest("[data-sim]"); if (!a) return;
    const i = +a.dataset.i;
    switch (a.dataset.sim) {
      case "load": fillPlan(S.fecha.slice(0, 7)); break;
      case "est": S.p[i].neto = Math.round(S.p[i].bruto * 0.89); touched(); break;
      case "add": S.deu.push({ q: 0, l: "", s: 0, c: 0 }); break;
      case "del": S.deu.splice(i, 1); touched(); break;
      case "addtc": S.tc.push({ q: 0, l: "", cupo: 0, usado: 0 }); break;
      case "deltc": S.tc.splice(i, 1); break;
      case "max": S.monto = Math.floor((S.valor <= 150 * S.smmlv ? 0.8 : 0.7) * S.valor); break;
    }
    saveS(); renderSim();
  });
}

let planDone = false;
export function render() {
  const L = uni(); if (!L) return;
  if (!S) { ({ S, fresh } = loadS()); if (fresh && fillPlan("2028-09")) saveS(); }
  if (!planDone) { setHTML("#vv-plan", planHTML()); setHTML("#vv-after", AFTER); renderSim(); planDone = true; }
  setHTML("#vv-ctl", controls("vv-c"));
  setHTML("#vv-ver", verdict(L));
}
