// Motor del plan: une el plan quincena a quincena (data/plan.json) con lo que de verdad pasó (lo que tachas,
// los montos reales, tus colillas, saldos y tasas nuevas) y proyecta hacia adelante: deudas, Fiducuenta,
// Mutuo, fondo de vivienda e inversión. Es la única fuente de verdad: todas las secciones leen de aquí.
//
// Idea central (fácil de auditar): el saldo real = el saldo del plan + una diferencia acumulada.
// Esa diferencia crece con el interés de cada deuda y cambia cuando pagas más o menos de lo planeado.

export const DEBTS = [
  { k: "tc", name: "Tarjeta Bancolombia", short: "Tarjeta", al: "a la Tarjeta", ea: Math.pow(1.021003, 12) - 1, rate: "2,1003 % mensual", re: /tarjeta/i, nom: null, start: 3000000 },
  { k: "c3", name: "Crédito 3 · libre inversión", short: "Crédito 3", al: "al Crédito 3", ea: 0.132, rate: "13,2 % E.A.", re: /Crédito 3/, nom: /^Cuota Crédito 3/, start: 7430018 },
  { k: "c2", name: "Crédito 2 · unifica variable", short: "Crédito 2", al: "al Crédito 2", ea: 0.162, rate: "16,2 % E.A.", re: /Crédito 2/, nom: /^Cuota Crédito 2/, start: 9406286 },
  { k: "c1", name: "Crédito 1 · unifica fija", short: "Crédito 1", al: "al Crédito 1", ea: Math.pow(1 + 0.1 / 12, 12) - 1, rate: "10 % N.A.", re: /Crédito 1/, nom: /^Cuota Crédito 1/, start: 33619669 },
];
export const DEBT_START = DEBTS.reduce((s, d) => s + d.start, 0); // saldos al 14 dic 2026

// Constantes del plan (Especificación, parte E). Todo lo proyectado desde 2029 es estimado.
export const K = {
  MUT0: 3294247, FEB0: 7924126, CES0: 6718083, CES_APTO: 4880000, CES_2027: 7020225,
  N2028: 6489598, RAISE: 0.025, MUT_OWN_2028: 326000, BONO: 23325000, SVA_BONO: 11250000, PRIMA: 12758030, INT_CES: 842000,
  FIDU_EA: 0.0875, RENTA: 4e6, MUT_FREE: "2029-04", END: "2040-12",
  RENT: 3036139, FIX: 118200, CES_YEAR: 6849000 * 1.025, SUB: 3467995, V: 561450000, CR: 393015000, CUOTA: 1866000,
};
const mRate = ea => Math.pow(1 + ea, 1 / 12) - 1;

// Escenarios del apto (Especificación E5). Base = el plan; los otros sirven para probar qué pasa si sale peor.
export const SCN = {
  b: { n: "Base", raise: 0.025, rent: 0.08, bono: 1, fy: 0.0875, cost: "m", k: 1, cruce: 3, subm: 1.5, subsidy: 1, start: 1, ces: 1, imp: 0, mutg: 1,
    txt: "Sueldo +2,5 %/año, arriendo +8 %, bono como 2028, costos medios, 3 meses de cruce, con subsidio." },
  p: { n: "Pesimista", raise: 0, rent: 0.1, bono: 0.6, fy: 0.06, cost: "h", k: 1.25, cruce: 6, subm: 3, subsidy: 0, start: 0.75, ces: 1, imp: 5e6, mutg: 0,
    txt: "Sin aumentos, arriendo +10 %/año, bono 40 % más bajo, arranca 2029 con 25 % menos en vivienda y Fiducuenta, Fiducuenta al 6 %, acabados caros +25 %, escrituras +10 %, 6 meses de cruce, 3 de subrogación, sin subsidio y 5 M de imprevistos." },
  x: { n: "Muy pesimista", raise: 0, rent: 0.12, bono: 0, fy: 0.05, cost: "h", k: 1.5, cruce: 6, subm: 3, subsidy: 0, start: 0.5, ces: 0, imp: 10e6, mutg: 0,
    txt: "Sin aumentos, arriendo +12 %/año, sin bono en 2029–2030, arranca 2029 con la mitad en vivienda y Fiducuenta, sin cesantías, Fiducuenta al 5 %, acabados caros +50 %, cuota +5 %, 6 meses de cruce, 3 de subrogación, sin subsidio y 10 M de imprevistos." },
};
/** Costos de la entrega para tu parte (escrituras 50 %, subrogación 60 %, acabados 50 %). Rangos de la Especificación. */
export function aptoCosts(S) {
  const V = 561450000, CR = 393015000;
  const eL = 0.0027 * V + 0.0167 * V + 0.0027 * CR + 4e5 + 0.004 * CR, eH = 0.0027 * V + 0.02 * V + 0.003 * CR + 12e5 + 0.004 * CR, hi = S.cost === "h";
  return { esc: ((hi ? eH : (eL + eH) / 2) / 2) * (S.k > 1 ? 1.1 : 1), sub: 0.6 * 0.01 * CR * S.subm, f1: (hi ? 15.5e6 : 13.125e6) * S.k, f2: (hi ? 8.5e6 : 6.75e6) * S.k, imp: S.imp, cuota: 1866000 * (S.k > 1 ? 1.05 : 1), eL, eH };
}
/** De dónde sale cada pago del apto, en este orden. La inversión va casi al final: venderla tiene costos e impuestos. */
export const SRC_ORDER = ["fv", "ces", "fid", "mut", "sva", "inv", "col"];
export const SRC_NAME = { fv: "Fondo de vivienda", ces: "Cesantías", fid: "Fiducuenta (sobre el fondo de emergencias)", mut: "Mutuo (ya libre)", sva: "SVA (ya libre)", inv: "Vender inversión (~lo aportado)", col: "Tu fondo de emergencias", falta: "No hay de dónde", mes: "Plata del mes (lo que era el arriendo)" };
const snapB = (B, sva, ym) => { const sv = sva.reduce((s, x) => s + x.a, 0), svL = sva.filter(x => ym >= x.free).reduce((s, x) => s + x.a, 0), mutL = ym >= K.MUT_FREE ? B.mut : 0; return { fv: B.fv, fid: B.fid, ces: B.ces, mut: B.mut, mutL, sva: sv, svaL: svL, inv: B.inv }; };
export const ymAdd = (ym, n) => { const [y, m] = ym.split("-").map(Number), d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
export const ymDiff = (a, b) => { const [ay, am] = a.split("-").map(Number), [by, bm] = b.split("-").map(Number); return (by - ay) * 12 + bm - am; };

// ------------------------------------------------------------------ clasificación de ítems y bloques
export const blockKey = (mo, bi) => `${mo.id}|${bi}`;
export const itemKey = (mo, bi, ii) => `${mo.id}|${bi}|${ii}`;
export const isNomina = b => b.tit === "Nómina";
const PAY = /^(Abono|Pagar la tarjeta|Pagar el saldo|Completar la cancelación|Último pago)/;
export function debtOf(it) {
  if (!PAY.test(it.l)) return null;
  const d = DEBTS.find(x => x.re.test(it.l));
  return d ? d.k : null;
}
export function groupOf(it) {
  if (it.ti) return "ti";
  if (/^(Inicial|Celular|Ayuda|Aporte al hogar)/.test(it.l)) return "fijos";
  if (debtOf(it) || /^Guardar para el (abono|mínimo)|^Isabel abona/.test(it.l)) return "deudas";
  if (/Fiducuenta|^Mutuo|^Colchón|^Bolsillos|^Apartado|^Pagar la declaración/.test(it.l)) return "ahorro";
  return "apto";
}
export const GROUPS = { fijos: "Gastos fijos", deudas: "Deudas", ahorro: "Ahorro y reservas", apto: "Apartamento", ti: "Para ti" };
const isFidu = it => !it.ti && /Fiducuenta/.test(it.l);
const isMutX = it => /^Mutuo: aporte extraordinario/.test(it.l);
const isFV = it => /^Fondo (vivienda|para la hipoteca)/.test(it.l);
const nomSum = (nom, re) => (nom || []).filter(([c]) => re.test(c)).reduce((s, [, v]) => s + v, 0);

/** Meta del fondo de emergencias: máx(4 M, k × 50 % de la nómina base). k = 0 antes de mar 2028, 3 en 2028, luego `months`. */
export const fundTarget = (ym, half, months = 6) => Math.max(4e6, (ym < "2028-03" ? 0 : ym <= "2028-12" ? 3 : months) * half);

// ------------------------------------------------------------------ enlaces: plata guardada → el pago que la usa
// Si guardas menos de lo planeado, el pago que se hace con esa plata queda corto y hay que cubrirlo.
// Lista explícita (no adivinada): mes e id del ítem en data/plan.json.
export const LINKS = [
  { to: ["2026-12", "c3x"], from: [["2026-12", "g1"], ["2026-12", "g2"], ["2026-12", "q1g"]] },
  { to: ["2027-01", "q0swtc16"], from: [["2026-12", "q1tc"]] },
  { to: ["2027-09", "renta"], from: [["2027-06", "eApartado p"]] },
  { to: ["2028-01", "q1col"], from: [["2027-03", "eColchón de"]] },
  { to: ["2028-09", "renta"], from: [["2028-03", "renta"]] },
];
const linkCache = new WeakMap();
export function links(plan) {
  if (linkCache.has(plan)) return linkCache.get(plan);
  const M = plan.months, planA = {}, where = {};
  M.forEach(mo => mo.blocks.forEach((b, bi) => b.items.forEach((it, ii) => { const k = itemKey(mo, bi, ii); planA[k] = it.a; if (!where[`${mo.id}/${it.id}`]) where[`${mo.id}/${it.id}`] = k; })));
  const target = {}, source = {};
  for (const l of LINKS) {
    const t = where[l.to.join("/")], fs = l.from.map(f => where[f.join("/")]);
    if (!t || fs.some(x => !x)) continue;
    target[t] = fs; for (const f of fs) source[f] = t;
  }
  const out = { target, source, planA };
  linkCache.set(plan, out);
  return out;
}
/** Lo que una entrada ya repartió: ítems normales + lo que pusiste de la quincena en pagos con plata guardada. */
export const usedOf = b => b.items.reduce((s, i) => s + (i.x ? i.fromQ || 0 : i.real), 0);
/** Ajustes que el motor hizo solo y aún no confirmas (diferencias de plata y pagos que quedaron cortos). */
export const pendingAdjust = row => (row?.blocks || []).reduce((n, b) => n + (Math.abs(b.off) >= 1 && !b.assigned ? 1 : 0) + b.items.filter(i => i.gap && !i.gap.chosen).length, 0);
export const COVER = ["ti", "next", "fidu", "none"];

// ------------------------------------------------------------------ una entrada llegó distinta: cómo se reparte o se recorta
// Sobra (tu regla): con deudas, 50 % a la deuda que toca, 20 % a la Fiducuenta y 30 % para ti;
// sin deudas, 50 % al fondo de vivienda, 30 % para ti y 20 % a la Fiducuenta (o al Mutuo si el fondo ya está lleno).
export const PLUS = ["regla", "deuda", "ti", "fidu", "fv", "custom"], MINUS = ["auto", "deuda", "ti", "next", "fidu"];
export const TAJADA_MIN = 1e6; // tu piso del «para ti» en bono y primas cuando llegan más bajos (Especificación, «Si el bono sale distinto»)
const ADD = { tc: 0, c3: 1, c2: 2, c1: 3, fidu: 4, ti: 5, fv: 6, mut: 7 };
/** Reparte lo que sobró: { deuda, fidu, ti, fv, mut } suma exactamente S. `back`: parte que debía ir a la deuda (cuota más baja). */
export function splitPlus(S, mode, { debts, fundFull, custom = {}, back = 0 }) {
  const o = { deuda: 0, fidu: 0, ti: 0, fv: 0, mut: 0 }, save = debts ? "deuda" : "fv";
  if (mode === "custom") { o.ti = Math.min(S, custom.ti || 0); o.fidu = Math.min(S - o.ti, custom.fidu || 0); o[save] = S - o.ti - o.fidu; return o; }
  if (mode === "deuda") { o[save] = S; return o; }
  if (mode !== "regla") { o[mode] = S; return o; }
  const b = debts ? Math.min(S, back) : 0, R = S - b, half = Math.round(0.5 * R), fifth = Math.round(0.2 * R);
  o[save] = half + b; o[debts || !fundFull ? "fidu" : "mut"] = fifth; o.ti = R - half - fifth;
  return o;
}
/** Recorta S de los rubros que se pueden mover. caps: [{ i, kind: ti|deuda|ahorro|reserva, a, rank }]. Devuelve { cut: {i: monto}, left }. */
export function cutMinus(S, mode, caps, { debts, lump, back = 0 }) {
  const cut = {}, room = c => c.a - (cut[c.i] || 0);
  let left = S;
  const take = (list, max = Infinity) => { for (const c of list) { const u = Math.min(room(c), left, max); if (u > 0) { cut[c.i] = (cut[c.i] || 0) + u; left -= u; max -= u; } } };
  const of = k => caps.filter(c => c.kind === k).sort((x, y) => x.rank - y.rank), sum = l => l.reduce((t, c) => t + room(c), 0);
  if (mode === "next" || mode === "fidu") return { cut, left };
  if (back) take(of("deuda"), Math.min(left, back));
  if (mode === "ti") { take(of("ti")); return { cut, left }; }
  if (mode === "deuda") take(of("deuda"));
  else if (debts) {
    const T = sum(of("ti")), floor = lump ? Math.min(T, TAJADA_MIN) : T / 2; // primero tu parte, sin dejarla en cero
    take(of("ti"), Math.round(T - floor)); take(of("deuda"));
  } else {
    // sin deudas: se recorta en proporción a la ley (30 para ti; el ahorro pone el resto)
    const ti = sum(of("ti")), ah = sum(of("ahorro")), x = Math.min(left, ti + ah);
    if (ti + ah > 0) take(of("ti"), Math.round(x * ti / (ti + ah)));
  }
  take(of("ahorro")); take(of("ti")); take(of("deuda")); take(of("reserva"));
  return { cut, left };
}

// ------------------------------------------------------------------ registros del usuario
export const EMPTY = () => ({ v: 1, checks: {}, amt: {}, nom: {}, neto: {}, diff: {}, split: {}, cover: {}, extra: [], bal: {}, rates: {}, params: { investShare: 100, fundMonths: 6, entrega: "2029-12", pause: 0 } });
const isYM = v => /^\d{4}-\d{2}$/.test(v);
const num = v => (Number.isFinite(+v) ? +v : 0);
/** Valida lo guardado en el dispositivo (o un respaldo) y descarta lo que no cumpla el esquema. */
export function sanitizeRecords(o) {
  const r = EMPTY(); if (!o || typeof o !== "object") return r;
  const keyOK = k => typeof k === "string" && k.length < 40 && /^\d{4}-\d{2}\|\d+(\|[ca]?\d+)?$/.test(k);
  for (const [k, v] of Object.entries(o.checks || {})) if (keyOK(k) && v) r.checks[k] = v === 2 ? 2 : 1; // 2 = tachado con el monto que el sistema ajustó
  for (const [k, v] of Object.entries(o.amt || {})) if (keyOK(k) && Number.isFinite(+v) && +v >= 0) r.amt[k] = Math.round(+v);
  for (const [k, v] of Object.entries(o.neto || {})) if (keyOK(k) && Number.isFinite(+v) && +v >= 0) r.neto[k] = Math.round(+v);
  for (const [k, v] of Object.entries(o.diff || {})) if (keyOK(k) && (PLUS.includes(v) || MINUS.includes(v))) r.diff[k] = v;
  for (const [k, v] of Object.entries(o.split || {})) if (keyOK(k) && v && typeof v === "object") r.split[k] = { ti: Math.max(0, Math.round(num(v.ti))), fidu: Math.max(0, Math.round(num(v.fidu))) };
  for (const [k, v] of Object.entries(o.cover || {})) if (keyOK(k) && COVER.includes(v)) r.cover[k] = v;
  for (const [k, v] of Object.entries(o.nom || {})) if (keyOK(k) && Array.isArray(v)) r.nom[k] = v.slice(0, 30).filter(x => Array.isArray(x) && typeof x[0] === "string").map(([c, a]) => [c.slice(0, 80), Math.round(num(a))]);
  r.extra = (Array.isArray(o.extra) ? o.extra : []).slice(0, 500).filter(x => x && isYM(x.ym) && ["abono", "fidu", "mutuo"].includes(x.kind))
    .map(x => ({ id: String(x.id || Math.random().toString(36).slice(2)).slice(0, 24), ym: x.ym, kind: x.kind, debt: DEBTS.some(d => d.k === x.debt) ? x.debt : null, a: Math.round(num(x.a)), note: String(x.note || "").slice(0, 80) }));
  for (const [ym, v] of Object.entries(o.bal || {})) {
    if (!isYM(ym) || !v || typeof v !== "object") continue;
    const out = {}; for (const k of ["tc", "c1", "c2", "c3", "fidu", "mutuo"]) if (v[k] != null && Number.isFinite(+v[k]) && +v[k] >= 0) out[k] = Math.round(+v[k]);
    if (Object.keys(out).length) r.bal[ym] = out;
  }
  for (const d of DEBTS) { const x = o.rates?.[d.k]; if (x && Number.isFinite(+x.ea) && +x.ea >= 0 && +x.ea < 2 && isYM(x.from)) r.rates[d.k] = { ea: +x.ea, from: x.from }; }
  const p = o.params || {};
  r.params.investShare = Math.min(100, Math.max(0, Number.isFinite(+p.investShare) ? +p.investShare : 100));
  r.params.fundMonths = [3, 4, 5, 6, 9, 12].includes(+p.fundMonths) ? +p.fundMonths : 6;
  r.params.entrega = isYM(p.entrega) && p.entrega >= "2029-01" && p.entrega <= "2030-12" ? p.entrega : "2029-12";
  r.params.pause = [0, 3, 6, 9, 12, 18, 24].includes(+p.pause) ? +p.pause : 0;
  return r;
}

// ------------------------------------------------------------------ motor
/**
 * @param plan  data/plan.json ({ months:[...] })
 * @param rec   registros del usuario (sanitizeRecords)
 * @param opt   { today: "AAAA-MM", invested: { "AAAA-MM": pesos comprados ese mes } }
 */
export function run(plan, rec, opt = {}) {
  const M = plan.months, today = opt.today || new Date().toISOString().slice(0, 7), invested = opt.invested || {};
  const share = rec.params.investShare / 100, fMonths = rec.params.fundMonths;
  const entrega = opt.entrega || rec.params.entrega;
  const rf = mRate(K.FIDU_EA);
  const rateOf = (d, ym) => { const o = rec.rates[d.k]; return mRate(o && ym >= o.from ? o.ea : d.ea); };
  const dd = Object.fromEntries(DEBTS.map(d => [d.k, 0]));          // diferencia real − plan por deuda
  let fd = 0, md = 0, fvd = 0;                                       // diferencias de Fiducuenta, Mutuo y vivienda
  let planMut = K.MUT0, feb = K.FEB0, ces = 0, sva = [], fv = 0;
  let prev = { bal: Object.fromEntries(DEBTS.map(d => [d.k, d.start])), plan: Object.fromEntries(DEBTS.map(d => [d.k, d.start])), fidu: 0, tot: DEBT_START };
  const rows = [];
  const LK = links(plan);
  // «La deuda que toca»: la que tu plan termina primero; si dos terminan el mismo mes, la de tasa más alta.
  const endOf = k => M.find(m => m.d[k] === 0)?.id || "9999";
  const order = [...DEBTS].sort((a, b) => endOf(a.k).localeCompare(endOf(b.k)) || b.ea - a.ea);
  const eff = {}; // monto real de cada ítem ya calculado (con recortes automáticos), para los pagos que dependen de él
  let carry = []; // coberturas pendientes: { ym, a, debt, from, label, rolls }
  const labOf = ym => { const m = M.find(x => x.id === ym); return m ? m.lab.replace(/ \d+$/, "").toLowerCase() : ym; };

  const extrasOf = ym => rec.extra.filter(x => x.ym === ym);
  const lastCuota = Object.fromEntries(DEBTS.map(d => [d.k, 0])); // cuota normal por nómina de cada crédito (al mes); la última del plan es más chica porque solo queda un pedazo

  // -------- meses con plan detallado (dic 2026 – dic 2028)
  for (const [mi, mo] of M.entries()) {
    const ym = mo.id, nextYM = ymAdd(mo.id, 1), nextPlanTi = M[mi + 1]?.ti ?? 0, status = ym < today ? "past" : ym === today ? "now" : "future";
    const pay = Object.fromEntries(DEBTS.map(d => [d.k, 0])); // pagos de más (+) o de menos (−) frente al plan
    const planAbono = Object.fromEntries(DEBTS.map(d => [d.k, 0])); // abonos (no cuotas) que el plan hace este mes
    let colilla = false;
    for (const d of DEBTS) if (d.nom) { const c = -mo.blocks.reduce((s, b) => s + nomSum(b.nom, d.nom), 0); lastCuota[d.k] = Math.max(lastCuota[d.k], c); }
    let tiDelta = 0, tiXDelta = 0, checked = 0, total = 0, recorded = false; // tiX: tu tajada de bono, primas y cesantías
    const tiXPlan = mo.blocks.filter(b => !isNomina(b)).reduce((s, b) => s + b.items.filter(i => i.ti).reduce((y, i) => y + i.a, 0), 0);
    const gaps = [], pools = [], coverNow = []; // pools: plata que va «a la deuda que toca»; se reparte al final del mes
    let fiduLeft = Math.max(0, prev.fidu);
    const debts = prev.tot >= 1, half = mo.law ? mo.law.N / 2 : 0, T = fundTarget(ym, half, fMonths);
    /** Renglón nuevo dentro de la entrada: a dónde va lo que sobró. */
    const addItem = (b, to, a) => {
      const d = DEBTS.find(x => x.k === to), key = `${b.key}|a${ADD[to]}`;
      const l = d ? `Abono extra ${d.al}` : { fidu: "Guardar en la Fiducuenta", ti: "Para ti (de lo que sobró)", fv: "Fondo de vivienda", mut: "Mutuo: aporte extraordinario" }[to];
      const it = { id: `add-${to}`, l, a: 0, base: a, real: a, delta: 0, key, done: !!rec.checks[key], add: to, ti: to === "ti" ? 1 : undefined, group: d ? "deudas" : to === "ti" ? "ti" : "ahorro", debt: d ? to : null, auto: 0, derived: 0, fromQ: 0, autocut: 0 };
      b.items = [...b.items, it]; return it;
    };
    const blocks = mo.blocks.map((b, bi) => {
      const bk = blockKey(mo, bi);
      let netoReal = b.neto;
      if (isNomina(b) && rec.nom[bk]) {
        recorded = true; colilla = true;
        const planNom = b.nom || [], realNom = rec.nom[bk];
        const sum = (arr, re) => nomSum(arr, re);
        netoReal = b.neto + realNom.reduce((s, [, v]) => s + v, 0) - planNom.reduce((s, [, v]) => s + v, 0);
        for (const d of DEBTS) if (d.nom) pay[d.k] += -(sum(realNom, d.nom) - sum(planNom, d.nom));
        md += -(sum(realNom, /^Mutuo/) - sum(planNom, /^Mutuo/)) * 1.5;
        feb += -(sum(realNom, /^Ahorro FEBANC/) - sum(planNom, /^Ahorro FEBANC/));
      } else if (!isNomina(b) && rec.neto[bk] != null) { netoReal = rec.neto[bk]; recorded = true; }
      if (isNomina(b) && !rec.nom[bk] && rec.neto[bk] != null) { netoReal = rec.neto[bk]; recorded = true; }
      // Cuota de créditos por nómina que cambió en la colilla: esa parte de la diferencia es de la deuda.
      const dCuota = isNomina(b) && rec.nom[bk] ? DEBTS.reduce((s, d) => s + (d.nom ? -(nomSum(rec.nom[bk], d.nom) - nomSum(b.nom, d.nom)) : 0), 0) : 0;
      /** Calcula los ítems con los recortes automáticos dados. No toca nada fuera del bloque. */
      const build = cuts => {
        let itemsDelta = 0;
        const items = b.items.map((it, ii) => {
          const key = itemKey(mo, bi, ii), dk = debtOf(it), srcs = LK.target[key], edited = rec.amt[key] != null, autocut = cuts[ii] || 0;
          let real = (rec.amt[key] ?? it.a) - autocut, auto = 0, derived = 0;
          if (srcs) {
            // Pago hecho con plata guardada antes: si guardaste distinto, el pago cambia (o hay que completarlo).
            derived = srcs.reduce((s, k) => s + ((eff[k] ?? rec.amt[k] ?? LK.planA[k]) - LK.planA[k]), 0);
            if (!edited && dk && it.x) { real = it.a + derived; auto = derived; } // el abono sale solo de lo guardado: baja con ello
          }
          const delta = real - it.a;
          const fromQ = it.x && edited ? real - (it.a + derived) : 0; // en un pago con plata guardada: lo que pusiste (+) o devolviste (−) de la quincena
          itemsDelta += it.x ? fromQ : delta - auto;
          eff[key] = real;
          return { ...it, key, base: real, real, delta, done: !!rec.checks[key], group: groupOf(it), debt: dk, auto, derived, fromQ, edited, autocut };
        });
        // Entrada que solo existe para guardar (p. ej. «Plata que apartaste»): lo que guardas ES lo que hay.
        const pass = b.items.length && b.items.every((_, ii) => LK.source[itemKey(mo, bi, ii)]);
        if (pass && !isNomina(b) && rec.neto[bk] == null) netoReal = b.neto + itemsDelta;
        return { items, pass, rest: netoReal - b.neto - itemsDelta };
      };
      let { items, pass, rest } = build({});
      // Lo que llegó de más o de menos y no repartiste a mano: el motor lo reparte (o lo recorta) solo y te lo muestra.
      const off = Math.abs(rest) >= 1 ? rest : 0, lump = !isNomina(b), income = netoReal - b.neto;
      const tiMonth = mo.ti + tiDelta + tiXPlan + tiXDelta;
      const suggest = off >= 0
        ? (pass ? "deuda" : income >= 1 ? "regla" : "ti")               // llegó más → tu regla; gastaste menos → se queda contigo
        : (income <= -1 ? "auto" : tiMonth >= -off ? "ti" : "next");      // llegó menos → recorte; gastaste más → tu «para ti»
      const valid = (off >= 0 ? PLUS : MINUS).includes(rec.diff[bk]) && !(off > 0 && debts && rec.diff[bk] === "fv");
      const where = valid ? rec.diff[bk] : suggest;
      let split = null, left = 0, fromFidu = 0;
      if (off > 0) {
        split = splitPlus(off, where, { debts, fundFull: prev.fidu >= T, custom: rec.split[bk], back: Math.max(0, -dCuota) });
      } else if (off < 0) {
        // Rubros que se pueden mover. No se tocan: arriendo, inicial del apto, celular, abuela, mínimo de la tarjeta, renta,
        // lo que escribiste a mano ni lo que ya tachaste.
        const caps = [];
        items.forEach((it, i) => {
          if (it.x || it.edited || it.done || it.real < 1 || /^Pagar la tarjeta|^Apartado para la renta/.test(it.l)) return;
          const kind = it.ti ? "ti" : it.debt ? "deuda" : LK.source[it.key] ? "reserva" : isFidu(it) || isMutX(it) || isFV(it) || /^Bolsillos/.test(it.l) ? "ahorro" : null;
          if (kind) caps.push({ i, kind, a: it.real, rank: it.debt ? rateOf(DEBTS.find(d => d.k === it.debt), ym) : i }); // abonos: se recorta primero la deuda más barata
        });
        const c = cutMinus(-off, where, caps, { debts, lump, back: Math.max(0, dCuota) });
        if (Object.keys(c.cut).length) ({ items, rest } = build(c.cut));
        left = c.left;
        if (where === "fidu") { fromFidu = Math.min(fiduLeft, left); fiduLeft -= fromFidu; fd -= fromFidu; left -= fromFidu; }
        if (left >= 1) {
          const c0 = { a: left, debt: null, from: ym, label: `Reponer lo que faltó en ${labOf(ym)}`, rolls: 0, mix: where === "auto" };
          if (where === "next") carry.push({ ...c0, ym: nextYM }); else coverNow.push({ ...c0, ym });
        }
      }
      // efectos en deudas y bolsas
      for (const it of items) {
        total++; if (it.done) checked++;
        if (it.edited) recorded = true;
        if (it.derived && !it.edited && LK.target[it.key]) {
          if (it.debt && !it.x) pay[it.debt] += it.derived; // el pago mezcla lo guardado y la quincena: la parte de la quincena no cambia
          else if (!it.debt && it.derived > 0) fd += it.derived; // sobró de lo apartado: queda ahorrado
          if (it.derived <= -1) gaps.push({ key: it.key, S: -it.derived, debt: it.debt, l: it.l });
        }
        if (it.debt) { pay[it.debt] += it.delta; planAbono[it.debt] += it.a; }
        else if (isFidu(it)) fd += it.delta;
        else if (isMutX(it)) md += it.delta;
        else if (isFV(it)) fvd += it.delta;
        else if (it.ti) { if (lump) tiXDelta += it.delta; else tiDelta += it.delta; }
      }
      const out = { ...b, bi, key: bk, netoReal, off, rest, where, suggest, split, left, fromFidu, debts, items, assigned: !off || valid };
      if (split) {
        rest = out.rest = 0;
        if (split.deuda) pools.push({ b: out, a: split.deuda });
        if (split.fidu) { fd += split.fidu; addItem(out, "fidu", split.fidu); }
        if (split.mut) { md += split.mut; addItem(out, "mut", split.mut); }
        if (split.fv) { fvd += split.fv; addItem(out, "fv", split.fv); }
        if (split.ti) { if (lump) tiXDelta += split.ti; else tiDelta += split.ti; addItem(out, "ti", split.ti); }
        total += out.items.length - items.length; checked += out.items.filter(i => i.add && i.done).length;
      }
      return out;
    });
    for (const x of extrasOf(ym)) { recorded = true; if (x.kind === "abono" && x.debt) pay[x.debt] += x.a; else if (x.kind === "fidu") fd += x.a; else if (x.kind === "mutuo") md += x.a; }

    // Coberturas: lo que faltó en un pago se cubre de donde elegiste (o de donde sugiere el motor).
    for (const g of gaps) {
      const tiNow = mo.ti + tiDelta + tiXPlan + tiXDelta, rNext = g.debt ? rateOf(DEBTS.find(d => d.k === g.debt), nextYM) : 0;
      const opts = { ti: tiNow >= g.S, next: !!g.debt, fidu: fiduLeft >= g.S, none: !!g.debt };
      const suggest = opts.ti ? "ti" : g.debt && nextPlanTi / 2 >= g.S * (1 + rNext) ? "next" : opts.fidu ? "fidu" : g.debt ? "none" : "ti"; // si te dejaría sin más de la mitad del mes, mejor que lo absorba la deuda
      let choice = rec.cover[g.key] || suggest;
      if (!opts[choice] && choice !== "ti") choice = suggest;
      const d = g.debt ? DEBTS.find(x => x.k === g.debt) : null;
      const label = d ? `Cubrir lo que faltó ${d.al} (${labOf(ym)})` : `Completar lo que faltó de lo apartado (${labOf(ym)})`;
      if (choice === "ti") coverNow.push({ ym, a: g.S, debt: g.debt, from: ym, label, rolls: 0 });
      else if (choice === "next") carry.push({ ym: nextYM, a: g.S * (1 + rNext), debt: g.debt, from: ym, label, rolls: 0 });
      else if (choice === "fidu") { fd -= g.S; fiduLeft -= g.S; if (g.debt) pay[g.debt] += g.S; }
      const it = blocks.flatMap(b => b.items).find(x => x.key === g.key);
      if (it) it.gap = { S: g.S, choice, suggest, chosen: !!rec.cover[g.key], opts, tiNow, nextYM, nextA: g.S * (1 + rNext), fidu: prev.fidu };
    }
    // Aplica lo que toca cubrir este mes con tu «para ti» (de lo que no alcance, se pasa al mes siguiente).
    const due = [...carry.filter(c => c.ym === ym), ...coverNow];
    carry = carry.filter(c => c.ym !== ym);
    for (const c of due) {
      let left = c.a;
      // De dónde sale: si es un recorte automático, primero los abonos extra y el ahorro de la nómina, y tu «para ti» solo
      // hasta la mitad (lo demás sigue el mes siguiente). Si es una cobertura tuya, de tu «para ti».
      const free = it => !it.x && !it.add && !it.cov && !it.edited && !it.done;
      const steps = c.mix ? [it => it.debt && free(it) && !/^Pagar la tarjeta/.test(it.l), it => isFidu(it) && free(it), it => it.ti] : [it => it.ti];
      steps.forEach((ok, si) => {
        for (const b of blocks) {
          if (c.mix && !isNomina(b)) continue;
          for (let i = 0; i < b.items.length && left >= 1; i++) {
            const it = b.items[i]; if (!ok(it) || it.real < 1) continue;
            const take = Math.min(left, c.mix && it.ti && c.rolls < 12 ? Math.floor(it.real / 2) : it.real); if (take < 1) continue;
            it.real -= take; it.delta = it.real - it.a;
            if (it.ti) it.cut = (it.cut || 0) + take; else { it.autocut += take; it.base = it.real; }
            const n = b.items.filter(x => x.cov).length, key = `${b.key}|c${n}`, done = !!rec.checks[key];
            b.items.splice(i, 0, { id: "cov", l: c.label, a: 0, base: take, real: take, delta: 0, key, done, cov: c, covFrom: it.ti ? "ti" : it.debt || "fidu", group: c.debt ? "deudas" : "fijos", debt: c.debt, auto: 0, derived: 0, fromQ: 0, autocut: 0 });
            total++; if (done) checked++;
            i++; left -= take;
            if (it.ti) { if (isNomina(b)) tiDelta -= take; else tiXDelta -= take; } else if (it.debt) pay[it.debt] -= take; else fd -= take;
            if (c.debt) pay[c.debt] += take;
          }
        }
      });
      if (left >= 1) {
        if (c.rolls < 12) carry.push({ ...c, ym: nextYM, a: left * (1 + (c.debt ? rateOf(DEBTS.find(d => d.k === c.debt), nextYM) : 0)), rolls: c.rolls + 1 });
        else if (!c.debt) tiDelta -= left; // tras un año sin «para ti» suficiente, queda como faltante del mes
      }
    }

    // Bola de nieve: si una deuda quedó debiendo más que en el plan, los abonos grandes de este mes
    // (bono, primas) van primero a ella, en el orden del plan (tarjeta, Crédito 3, Crédito 2, Crédito 1).
    const moves = []; // abonos que cambian de deuda: { from, to, a }
    const snow = {};
    for (const a of DEBTS) {
      // Lo que falta para volver al plan, descontando lo que ya se cubre este mes (coberturas, abonos extra).
      let owe = (prev.bal[a.k] - prev.plan[a.k]) * (1 + rateOf(a, ym)) - Math.max(0, pay[a.k]);
      for (const b of DEBTS) {
        if (owe <= 0 || b === a || planAbono[b.k] <= 0) continue;
        const x = Math.min(owe, planAbono[b.k] + Math.min(0, pay[b.k]));
        if (x > 0) { pay[a.k] += x; pay[b.k] -= x; planAbono[b.k] -= x; owe -= x; snow[a.k] = (snow[a.k] || 0) + x; if (x >= 1) moves.push({ from: b.k, to: a.k, a: x, why: "owe" }); }
      }
    }
    // Una deuda que el plan ya daba por pagada sigue cobrando su cuota por nómina (si no registraste la colilla).
    for (const d of DEBTS) if (!colilla && prev.plan[d.k] === 0 && prev.bal[d.k] > 0 && lastCuota[d.k]) {
      // Esa cuota ya no estaba en el plan: sale de los abonos extra de este mes y, si no alcanzan, de tu «para ti».
      let c = Math.max(0, Math.min(prev.bal[d.k], lastCuota[d.k]) - (snow[d.k] || 0));
      for (const b of DEBTS) { const x = Math.min(c, Math.max(0, planAbono[b.k] + Math.min(0, pay[b.k]))); if (b !== d && x > 0) { pay[b.k] -= x; pay[d.k] += x; planAbono[b.k] -= x; c -= x; } }
      c = Math.max(0, c - (mo.fidm || 0)); // lo que iba a la Fiducuenta este mes también paga la deuda (ver «cover» abajo)
      pay[d.k] += c; tiDelta -= c;
    }
    // deudas
    const bal = {}, planBal = mo.d, over = {};
    let freed = 0, int = 0;
    for (const d of DEBTS) {
      const r = rateOf(d, ym), rp = mRate(d.ea);
      int += prev.bal[d.k] * r;
      dd[d.k] = dd[d.k] * (1 + r) + prev.plan[d.k] * (r - rp) - pay[d.k];
      let b = planBal[d.k] + dd[d.k];
      const snap = rec.bal[ym]?.[d.k];
      if (snap != null) { b = snap; dd[d.k] = b - planBal[d.k]; }
      if (b < 0) { over[d.k] = -b; dd[d.k] = -planBal[d.k]; b = 0; }
      if (b < 1) { dd[d.k] -= b; b = 0; } // residuos de decimales: menos de 1 peso es 0
      bal[d.k] = b;
    }
    // Plata «a la deuda que toca»: en el orden de tu plan, hasta dejar cada una en cero. Lo que ya no hace falta en una
    // deuda pagada pasa a la siguiente; si no queda ninguna, va a tu Fiducuenta (o al fondo de vivienda si venía de tu regla).
    const payDown = (a, each) => {
      for (const d of order) {
        if (a < 1 || bal[d.k] < 1 || rec.bal[ym]?.[d.k] != null) continue; // con saldo del banco, ese saldo manda
        const u = Math.min(a, bal[d.k]); bal[d.k] -= u; dd[d.k] -= u; pay[d.k] += u; a -= u;
        if (bal[d.k] < 1) { dd[d.k] -= bal[d.k]; bal[d.k] = 0; }
        each(d.k, u);
      }
      return a;
    };
    for (const p of pools) {
      const n0 = p.b.items.length, got = {};
      let l = payDown(p.a, (k, u) => { got[k] = u; });
      if (l >= 1) { const d = DEBTS.find(x => rec.bal[ym]?.[x.k] != null && prev.bal[x.k] >= 1); if (d) { got[d.k] = (got[d.k] || 0) + l; l = 0; } } // ya está en el saldo que escribiste
      // redondeo: el último renglón lleva lo que falte para cuadrar
      for (const [k, u] of Object.entries(got)) addItem(p.b, k, u);
      if (l > 0 && l < 1 && Object.keys(got).length) { p.b.items.at(-1).real += l; p.b.items.at(-1).base += l; } else if (l > 0) { fvd += l; const f = p.b.items.find(i => i.add === "fv"); if (f) { f.real += l; f.base += l; } else addItem(p.b, "fv", l); }
      p.b.split = { ...p.b.split, deuda: p.a - l, fv: p.b.split.fv + (l >= 1 ? l : 0), to: got };
      total += p.b.items.length - n0; checked += p.b.items.slice(n0).filter(i => i.done).length;
    }
    for (const [k, a] of Object.entries(over)) {
      const l = payDown(a, (to, u) => { if (u >= 1) moves.push({ from: k, to, a: u, why: "paid" }); });
      freed += l; if (l >= 1) moves.push({ from: k, to: "fidu", a: l, why: "paid" });
    }
    // Si quedó deuda que el plan ya daba por pagada, se cubre con lo que iba a la Fiducuenta ese mes.
    const toFidu = (mo.fidm || 0) + blocks.filter(b => !isNomina(b)).flatMap(b => b.items).filter(isFidu).reduce((s, i) => s + i.real, 0); // aporte del mes + el 20 % del bono
    let cover = 0;
    for (const d of DEBTS) if (planBal[d.k] === 0 && bal[d.k] > 0) {
      const use = Math.min(bal[d.k], Math.max(0, toFidu - cover));
      bal[d.k] -= use; dd[d.k] -= use; cover += use;
      if (bal[d.k] < 1) { dd[d.k] -= bal[d.k]; bal[d.k] = 0; }
    }
    if (cover >= 1) moves.push({ from: "fidu", to: DEBTS.filter(d => planBal[d.k] === 0 && prev.bal[d.k] > 0).map(d => d.k).pop(), a: cover, why: "late" });
    const tot = DEBTS.reduce((s, d) => s + bal[d.k], 0);

    // Mutuo, FEBANC, cesantías, SVA, vivienda (historia del plan)
    const own = mo.ahp?.mut || 2 * (mo.mut || 0);
    planMut += own * 1.5 + mo.blocks.flatMap(b => b.items).filter(isMutX).reduce((s, i) => s + i.a, 0);
    if (ym < "2028-03") feb += mo.ahp?.feb || 0; else if (ym === "2028-03") feb = 0;
    if (ym === "2026-12") ces = K.CES0; if (ym === "2027-04") ces -= K.CES_APTO; if (ym === "2028-02") ces += K.CES_2027;
    if (mo.blocks.some(b => /^Bono/.test(b.tit))) sva.push({ a: K.SVA_BONO, free: `${mo.y + 3}-03` });
    fv = mo.fv || 0;

    // Fiducuenta e inversión
    fd = fd * (1 + rf) + freed - cover;
    let fidu = mo.fidu + fd;
    const eligible = prev.tot < 1 && tot < 1 && prev.fidu >= fundTarget(ym, half, fMonths) && ym >= "2028-03";
    const planInvest = eligible ? Math.round((mo.fidm || 0) * share) : 0;
    const realInvest = status === "past" ? (invested[ym] || 0) : Math.max(planInvest, invested[ym] || 0);
    fd -= realInvest; fidu -= realInvest;
    if (rec.bal[ym]?.fidu != null) { fd += rec.bal[ym].fidu - fidu; fidu = rec.bal[ym].fidu; }
    let mutuo = planMut + md;
    if (rec.bal[ym]?.mutuo != null) { md += rec.bal[ym].mutuo - mutuo; mutuo = rec.bal[ym].mutuo; }

    const row = {
      ym, lab: mo.lab, short: mo.short, y: mo.y, m: mo.m, src: "plan", status, blocks, checked, total, recorded,
      plan: { bal: { ...planBal }, tot: DEBTS.reduce((s, d) => s + planBal[d.k], 0), fidu: mo.fidu, mutuo: planMut, ti: mo.ti, tiX: tiXPlan, fv },
      bal, tot, fidu, mutuo, feb, ces, fv: fv + fvd, sva: sva.reduce((s, x) => s + x.a, 0), svaFree: sva.filter(x => ym >= x.free).reduce((s, x) => s + x.a, 0),
      recBal: rec.bal[ym] || null, ti: mo.ti + tiDelta, tiX: tiXPlan + tiXDelta, tiDelta, T, half, N: mo.law?.N || 0, fidm: mo.fidm || 0, mutOwn: own,
      planInvest, invest: realInvest, pay, freed, cover, moves, int,
    };
    row.inv = (rows.at(-1)?.inv || 0) + realInvest;
    rows.push(row);
    prev = { bal, plan: { ...planBal }, fidu, tot };
  }

  // -------- proyección 2029+ con el apto (Especificación E4/E5; todo estimado)
  const S = SCN[opt.scenario] || SCN.b, E = ymDiff("2029-01", entrega), NC = S.cruce, endC = E + 1 + NC;
  const C = aptoCosts(S), fr = mRate(S.fy), pauseFrom = rec.params.pause ? ymAdd(entrega, -rec.params.pause) : null;
  const B = { fv: fv + fvd, fid: prev.fidu, ces, mut: rows.at(-1).mutuo, inv: rows.reduce((s, r) => s + r.invest, 0) };
  let bal = { ...prev.bal }, renA = 0, f2left = C.f2, adj = 0, atE = null, TE = 4e6;
  if (S.start < 1) { adj = (B.fv + B.fid) * (1 - S.start); B.fv *= S.start; B.fid *= S.start; }
  if (!S.ces) { adj += B.ces; B.ces = 0; }
  const draws = {}, pays = [];
  for (let i = 0, ym = "2029-01"; ym <= K.END; i++, ym = ymAdd(ym, 1)) {
    const [y, m] = ym.split("-").map(Number), g = Math.pow(1 + S.raise, y - 2028), N = K.N2028 * g, half = N / 2;
    const status = ym < today ? "past" : ym === today ? "now" : "future";
    const R = K.RENT * Math.pow(1 + S.rent, (y - 2028) - (m < 8 ? 1 : 0));
    const ph = i < E ? "antes" : i <= E + 1 ? "entrega" : i <= endC ? "cruce" : "apto";
    const T = fundTarget(ym, half, fMonths);
    const ent = [["Nómina neta (base del 50/30/20)", N]], sal = [], ah = [], apto = [];
    if (i === 0 && adj) ah.push([`Ajuste del escenario: supone que 2027–2028 salieron peor${S.ces ? "" : " y no tienes cesantías"}`, -adj]);
    const rent = i <= endC ? R : 0, cuo = i > endC ? C.cuota : 0, needs = rent + cuo + K.FIX;
    if (rent) sal.push(["Aporte al hogar (arriendo)", rent]);
    if (cuo) sal.push(["Tu 60 % de la cuota del apto", cuo]);
    sal.push(["Celular, abuela y SURA", K.FIX]);
    let ti = 0.3 * N - Math.max(0, needs - half), libre = Math.max(0, half - needs);
    const own = K.MUT_OWN_2028 * (S.mutg ? g : 1), mf = 0.2 * N - own;
    const pay = Object.fromEntries(DEBTS.map(d => [d.k, 0]));
    for (const x of extrasOf(ym)) { if (x.kind === "abono" && x.debt) pay[x.debt] += x.a; else if (x.kind === "fidu") B.fid += x.a; else if (x.kind === "mutuo") B.mut += x.a; }
    let tiAdj = 0;
    for (const c of carry.filter(c => c.ym === ym)) { if (c.debt) pay[c.debt] += c.a; tiAdj -= c.a; }
    carry = carry.filter(c => c.ym !== ym);
    ti += tiAdj;
    // deudas que sigan vivas (si el plan se atrasó): primero se pagan con el 20 %
    let budget = mf, cover = 0, over = 0;
    const int = DEBTS.reduce((s, d) => s + bal[d.k] * rateOf(d, ym), 0);
    for (const d of DEBTS) {
      const nb = bal[d.k] * (1 + rateOf(d, ym)) - pay[d.k];
      if (nb < 0) over += -nb;
      bal[d.k] = nb < 1 ? 0 : nb;
      if (rec.bal[ym]?.[d.k] != null) bal[d.k] = rec.bal[ym][d.k];
      const use = Math.min(bal[d.k], budget); bal[d.k] -= use; budget -= use; cover += use;
      if (bal[d.k] < 1) bal[d.k] = 0;
    }
    const tot = DEBTS.reduce((s, d) => s + bal[d.k], 0);
    B.mut += own * 1.5;
    ah.push([`Mutuo por nómina (tú ${Math.round(own).toLocaleString("es-CO")} + banco ${Math.round(own / 2).toLocaleString("es-CO")})`, own * 1.5]);
    const prevFid = B.fid;
    B.fid = B.fid * (1 + fr) + budget + over;
    if (cover) sal.push(["Deudas que siguen vivas (sale de tu 20 %)", cover]);
    if (m === 1) { ent.push(["Intereses de cesantías", K.INT_CES * g]); ti += K.INT_CES * g; }
    if (m === 2 && S.ces) { const c = K.CES_YEAR * g; B.ces += c; ah.push([`Cesantías de ${y - 1} (al fondo)`, c]); }
    if (m === 3 && S.bono) {
      const b = K.BONO * g * S.bono; ent.push(["Bono (efectivo)", b]);
      sva.push({ a: K.SVA_BONO * g * S.bono, free: `${y + 3}-03` }); ah.push([`Protección SVA (libre en mar ${y + 3})`, K.SVA_BONO * g * S.bono]);
      renA = Math.min(K.RENTA, 0.5 * b); B.fv += 0.5 * b - renA; ah.push(["Fondo de vivienda (50 % del bono − renta)", 0.5 * b - renA]);
      ti += 0.3 * b; B.fid += 0.2 * b; ah.push(["Fiducuenta (20 % del bono)", 0.2 * b]); sal.push(["Apartado para la renta de septiembre", renA]);
    }
    if (m === 9) { if (renA < K.RENTA) { B.fid -= K.RENTA - renA; sal.push(["Renta: lo que el bono no cubrió (sale de la Fiducuenta)", K.RENTA - renA]); } renA = 0; }
    if (m === 6 || m === 12) { const pr = K.PRIMA * g; ent.push(["Prima", pr]); B.fv += 0.5 * pr; ah.push(["Fondo de vivienda (50 % de la prima)", 0.5 * pr]); ti += 0.3 * pr; B.mut += 0.2 * pr; ah.push(["Mutuo extraordinario (20 % de la prima)", 0.2 * pr]); }
    // inversión: lo que sobra del 20 % cuando no debes y el fondo de emergencias está completo
    const paused = pauseFrom && ym >= pauseFrom && i <= endC;
    const planInvest = tot < 1 && prevFid >= T && !paused ? Math.round(budget * share) : 0;
    const realInvest = status === "past" ? (invested[ym] || 0) : Math.max(planInvest, invested[ym] || 0);
    B.fid -= realInvest; B.inv += realInvest;
    if (realInvest) ah.push(["Inversión (lo que sobra del 20 %)", realInvest]); else if (budget > 0) ah.push(["Fiducuenta (aporte del mes)", budget]);
    // pagos del apto: salen en orden de las bolsas
    if (i === E) { atE = snapB(B, sva, ym); TE = T; }
    const room = k => k === "fv" || k === "ces" || k === "inv" ? Math.max(0, B[k]) : k === "fid" ? Math.max(0, B.fid - T) : k === "mut" ? (ym >= K.MUT_FREE ? Math.max(0, B.mut) : 0) : k === "sva" ? sva.filter(x => ym >= x.free).reduce((s, x) => s + x.a, 0) : k === "col" ? Math.max(0, Math.min(T, B.fid)) : 0;
    const take = (amt, what) => {
      let r = amt; const src = [];
      for (const k of SRC_ORDER) {
        const u = Math.min(room(k), r); if (u <= 0) continue;
        if (k === "sva") { let q = u; for (const x of sva) if (ym >= x.free && q > 0) { const d = Math.min(x.a, q); x.a -= d; q -= d; } }
        else if (k === "col") B.fid -= u; else B[k] -= u;
        draws[k] = (draws[k] || 0) + u; r -= u; src.push([k, u]);
        if (r <= 0) break;
      }
      if (r > 0) { draws.falta = (draws.falta || 0) + r; src.push(["falta", r]); }
      pays.push({ what, amt, src, ym }); return src;
    };
    const A = (l, a, w) => apto.push([l, a, take(a, w)]);
    if (i === E) { A("Escrituras, notaría y registro (tu 50 %)", C.esc, "Escrituras (tu 50 %)"); A("Intereses de subrogación (1.er mes)", C.sub / 2, "Subrogación"); }
    if (i === E + 1) { A("Intereses de subrogación (hasta el desembolso)", C.sub / 2, "Subrogación"); A("Acabados fase 1 (mitad)", C.f1 / 2, "Acabados fase 1"); }
    if (i === E + 2) { A("Acabados fase 1 (resto)", C.f1 / 2, "Acabados fase 1"); if (C.imp) A("Imprevistos de obra y mudanza", C.imp, "Imprevistos"); }
    if (i >= E + 2 && i <= endC) A("Cuota del apto en el cruce (tu 60 %)", C.cuota, "Cuota en meses de cruce");
    if (i === E + 3 && S.subsidy) { B.fv += K.SUB / 2; ent.push(["Tu mitad del subsidio de escrituras", K.SUB / 2]); }
    if (i > endC && f2left > 0) { const u = Math.min(libre, f2left); if (u > 0) { f2left -= u; libre -= u; apto.push(["Acabados fase 2 (con lo que era el arriendo)", u, [["mes", u]]]); pays.push({ what: "Acabados fase 2", amt: u, src: [["mes", u]], ym }); } }
    if (rec.bal[ym]?.fidu != null) B.fid = rec.bal[ym].fidu;
    if (rec.bal[ym]?.mutuo != null) B.mut = rec.bal[ym].mutuo;
    rows.push({
      ym, lab: ym, y, m, src: "proy", status, blocks: [], checked: 0, total: 0, recorded: false, plan: null,
      bal: { ...bal }, tot, fidu: B.fid, mutuo: B.mut, feb: 0, ces: B.ces, fv: B.fv, inv: B.inv,
      sva: sva.reduce((s, x) => s + x.a, 0), svaFree: sva.filter(x => ym >= x.free).reduce((s, x) => s + x.a, 0),
      ti, tiDelta: tiAdj, T, half, N, fidm: mf, mutOwn: own, planInvest, invest: realInvest, pay, freed: 0, cover, moves: [], int, tiX: 0,
      ph, ent, sal, ah, apto, libre, rent, cuota: cuo, paused: !!paused,
    });
  }
  const apt = { E, entrega, NC, endC, C, S, draws, pays, TE, atE: atE || snapB(B, sva, K.END) };
  return { ...summarize(rows, plan, today), rec, apt };
}

function summarize(rows, plan, today) {
  const first = pred => rows.find(pred)?.ym || null;
  const planFree = plan.months.find(m => m.tot === 0)?.id || null;
  const debtFree = first(r => r.tot < 1);
  const fundReady = first(r => r.tot < 1 && r.fidu >= r.T && r.ym >= "2028-03");
  const investStart = first(r => r.invest > 0);
  const nowRow = rows.find(r => r.ym === today) || (today < rows[0].ym ? rows[0] : rows.at(-1));
  const phase = nowRow.tot >= 1 ? 1 : today < (investStart || "9999") ? 2 : 3;
  return {
    rows, today, now: nowRow, phase, debtFree, planFree, fundReady, investStart,
    shift: debtFree && planFree ? ymDiff(planFree, debtFree) : 0, // + = más tarde que el plan
    interest: rows.reduce((s, r) => s + r.int, 0), // intereses que pagas desde dic 2026 (estimado)
    byYM: Object.fromEntries(rows.map(r => [r.ym, r])),
  };
}

/** Aportes mensuales a la inversión desde un mes de inicio (para la proyección del portafolio). */
export function investSchedule(L, fromYM, months) {
  const out = [];
  for (let i = 0; i < months; i++) out.push(L.byYM[ymAdd(fromYM, i)]?.invest || 0);
  return out;
}
