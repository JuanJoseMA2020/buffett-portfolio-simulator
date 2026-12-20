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
export const pendingAdjust = row => (row?.blocks || []).reduce((n, b) => n + (Math.abs(b.rest) >= 1 && !b.assigned ? 1 : 0) + b.items.filter(i => i.gap && !i.gap.chosen).length, 0);
export const COVER = ["ti", "next", "fidu", "none"];

// ------------------------------------------------------------------ registros del usuario
export const EMPTY = () => ({ v: 1, checks: {}, amt: {}, nom: {}, neto: {}, diff: {}, cover: {}, extra: [], bal: {}, rates: {}, params: { investShare: 100, fundMonths: 6, entrega: "2029-12", pause: 0 } });
const isYM = v => /^\d{4}-\d{2}$/.test(v);
const num = v => (Number.isFinite(+v) ? +v : 0);
/** Valida lo guardado en el dispositivo (o un respaldo) y descarta lo que no cumpla el esquema. */
export function sanitizeRecords(o) {
  const r = EMPTY(); if (!o || typeof o !== "object") return r;
  const keyOK = k => typeof k === "string" && k.length < 40 && /^\d{4}-\d{2}\|\d+(\|c?\d+)?$/.test(k);
  for (const [k, v] of Object.entries(o.checks || {})) if (keyOK(k) && v) r.checks[k] = 1;
  for (const [k, v] of Object.entries(o.amt || {})) if (keyOK(k) && Number.isFinite(+v) && +v >= 0) r.amt[k] = Math.round(+v);
  for (const [k, v] of Object.entries(o.neto || {})) if (keyOK(k) && Number.isFinite(+v) && +v >= 0) r.neto[k] = Math.round(+v);
  for (const [k, v] of Object.entries(o.diff || {})) if (keyOK(k) && ["ti", "deuda", "fidu", "next"].includes(v)) r.diff[k] = v;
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
  let carry = []; // coberturas pendientes: { ym, a, debt, from, label, rolls }
  const labOf = ym => { const m = M.find(x => x.id === ym); return m ? m.lab.replace(/ \d+$/, "").toLowerCase() : ym; };

  const extrasOf = ym => rec.extra.filter(x => x.ym === ym);
  const lastCuota = Object.fromEntries(DEBTS.map(d => [d.k, 0])); // última cuota por nómina de cada crédito (mensual)

  // -------- meses con plan detallado (dic 2026 – dic 2028)
  for (const [mi, mo] of M.entries()) {
    const ym = mo.id, nextYM = ymAdd(mo.id, 1), nextPlanTi = M[mi + 1]?.ti ?? 0, status = ym < today ? "past" : ym === today ? "now" : "future";
    const pay = Object.fromEntries(DEBTS.map(d => [d.k, 0])); // pagos de más (+) o de menos (−) frente al plan
    const planAbono = Object.fromEntries(DEBTS.map(d => [d.k, 0])); // abonos (no cuotas) que el plan hace este mes
    let colilla = false;
    for (const d of DEBTS) if (d.nom) { const c = -mo.blocks.reduce((s, b) => s + nomSum(b.nom, d.nom), 0); if (c > 0) lastCuota[d.k] = c; }
    let tiDelta = 0, loose = 0, checked = 0, total = 0, recorded = false;
    const gaps = [];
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
      let itemsDelta = 0;
      const items = b.items.map((it, ii) => {
        const key = itemKey(mo, bi, ii), done = !!rec.checks[key], dk = debtOf(it), srcs = LK.target[key];
        let real = rec.amt[key] ?? it.a, auto = 0, derived = 0, gap = null;
        if (srcs) {
          // Pago hecho con plata guardada antes: si guardaste distinto, el pago cambia (o hay que completarlo).
          derived = srcs.reduce((s, k) => s + ((rec.amt[k] ?? LK.planA[k]) - LK.planA[k]), 0);
          if (rec.amt[key] == null) {
            if (dk && it.x) { real = it.a + derived; auto = derived; } // el abono sale solo de lo guardado: baja con ello
            else if (dk) pay[dk] += derived; // el pago mezcla lo guardado y la quincena: la parte de la quincena no cambia
            else if (derived > 0) fd += derived; // sobró de lo apartado: queda ahorrado
            if (derived <= -1) gap = { key, S: -derived, debt: dk, l: it.l };
          }
        }
        const delta = real - it.a;
        total++; if (done) checked++;
        if (rec.amt[key] != null) recorded = true;
        if (dk) { pay[dk] += delta; planAbono[dk] += it.a; }
        else if (isFidu(it)) fd += delta;
        else if (isMutX(it)) md += delta;
        else if (it.ti) tiDelta += delta;
        if (!it.x) itemsDelta += delta - auto;
        const fromQ = it.x && rec.amt[key] != null ? real - (it.a + derived) : 0; // en un pago con plata guardada: lo que pusiste (+) o devolviste (−) de la quincena
        if (it.x) itemsDelta += fromQ;
        if (gap) gaps.push(gap);
        return { ...it, key, base: real, real, delta, done, group: groupOf(it), debt: dk, auto, derived, fromQ };
      });
      // Entrada que solo existe para guardar (p. ej. «Plata que apartaste»): lo que guardas ES lo que hay.
      if (!isNomina(b) && rec.neto[bk] == null && b.items.length && b.items.every((_, ii) => LK.source[itemKey(mo, bi, ii)])) netoReal = b.neto + itemsDelta;
      // Lo que llegó de más o de menos y no se repartió: va a donde elegiste. Si no eligiste, el motor sugiere:
      // falta → tu «para ti» de este mes si alcanza, si no el del mes siguiente (y así, hasta cubrirlo).
      const rest = netoReal - b.neto - itemsDelta;
      // Si sobra, la plata se quedó contigo (para ti) y se aconseja abonarla o ahorrarla; si falta, se cubre.
      const suggest = rest >= 0 ? "ti" : (mo.ti + tiDelta >= -rest ? "ti" : "next");
      const advice = rest >= 1 ? (prev.tot >= 1 ? "deuda" : "fidu") : suggest;
      const where = rec.diff[bk] || suggest;
      if (Math.abs(rest) >= 1) {
        if (where === "deuda") { const alive = DEBTS.find(d => prev.bal[d.k] > 0); if (alive) pay[alive.k] += rest; else fd += rest; }
        else if (where === "fidu") fd += rest;
        else if (where === "next" && rest < 0) carry.push({ ym: nextYM, a: -rest, debt: null, from: ym, label: `Reponer lo que faltó en ${labOf(ym)}`, rolls: 0 });
        else tiDelta += rest;
      }
      return { ...b, bi, key: bk, netoReal, rest, where, suggest, advice, items, assigned: Math.abs(rest) < 1 || !!rec.diff[bk] };
    });
    for (const x of extrasOf(ym)) { recorded = true; if (x.kind === "abono" && x.debt) pay[x.debt] += x.a; else if (x.kind === "fidu") fd += x.a; else if (x.kind === "mutuo") md += x.a; }

    // Coberturas: lo que faltó en un pago se cubre de donde elegiste (o de donde sugiere el motor).
    const coverNow = [];
    for (const g of gaps) {
      const tiNow = mo.ti + tiDelta, rNext = g.debt ? rateOf(DEBTS.find(d => d.k === g.debt), nextYM) : 0;
      const opts = { ti: tiNow >= g.S, next: !!g.debt, fidu: prev.fidu >= g.S, none: !!g.debt };
      const suggest = opts.ti ? "ti" : g.debt && nextPlanTi >= g.S * (1 + rNext) ? "next" : opts.fidu ? "fidu" : g.debt ? "next" : "ti";
      let choice = rec.cover[g.key] || suggest;
      if (!opts[choice] && choice !== "ti") choice = suggest;
      const d = g.debt ? DEBTS.find(x => x.k === g.debt) : null;
      const label = d ? `Cubrir lo que faltó ${d.al} (${labOf(ym)})` : `Completar lo que faltó de lo apartado (${labOf(ym)})`;
      if (choice === "ti") coverNow.push({ ym, a: g.S, debt: g.debt, from: ym, label, rolls: 0 });
      else if (choice === "next") carry.push({ ym: nextYM, a: g.S * (1 + rNext), debt: g.debt, from: ym, label, rolls: 0 });
      else if (choice === "fidu") { fd -= g.S; if (g.debt) pay[g.debt] += g.S; }
      const it = blocks.flatMap(b => b.items).find(x => x.key === g.key);
      if (it) it.gap = { S: g.S, choice, suggest, chosen: !!rec.cover[g.key], opts, tiNow, nextYM, nextA: g.S * (1 + rNext), fidu: prev.fidu };
    }
    // Aplica lo que toca cubrir este mes con tu «para ti» (de lo que no alcance, se pasa al mes siguiente).
    const due = [...carry.filter(c => c.ym === ym), ...coverNow];
    carry = carry.filter(c => c.ym !== ym);
    for (const c of due) {
      let left = c.a;
      for (const b of blocks) {
        for (let i = 0; i < b.items.length && left >= 1; i++) {
          const it = b.items[i]; if (!it.ti || it.real < 1) continue;
          const take = Math.min(it.real, left);
          it.real -= take; it.delta = it.real - it.a; it.cut = (it.cut || 0) + take;
          const n = b.items.filter(x => x.cov).length, key = `${b.key}|c${n}`, done = !!rec.checks[key];
          b.items.splice(i, 0, { id: "cov", l: c.label, a: 0, base: take, real: take, delta: 0, key, done, cov: c, group: c.debt ? "deudas" : "fijos", debt: c.debt });
          total++; if (done) checked++;
          i++; left -= take; tiDelta -= take; if (c.debt) pay[c.debt] += take;
        }
        if (left < 1) break;
      }
      if (left >= 1) {
        if (c.rolls < 12) carry.push({ ...c, ym: nextYM, a: left * (1 + (c.debt ? rateOf(DEBTS.find(d => d.k === c.debt), nextYM) : 0)), rolls: c.rolls + 1 });
        else if (!c.debt) tiDelta -= left; // tras un año sin «para ti» suficiente, queda como faltante del mes
      }
    }

    // Bola de nieve: si una deuda quedó debiendo más que en el plan, los abonos grandes de este mes
    // (bono, primas) van primero a ella, en el orden del plan (tarjeta, Crédito 3, Crédito 2, Crédito 1).
    for (const a of DEBTS) {
      // Lo que falta para volver al plan, descontando lo que ya se cubre este mes (coberturas, abonos extra).
      let owe = (prev.bal[a.k] - prev.plan[a.k]) * (1 + rateOf(a, ym)) - Math.max(0, pay[a.k]);
      for (const b of DEBTS) {
        if (owe <= 0 || b === a || planAbono[b.k] <= 0) continue;
        const x = Math.min(owe, planAbono[b.k] + Math.min(0, pay[b.k]));
        if (x > 0) { pay[a.k] += x; pay[b.k] -= x; planAbono[b.k] -= x; owe -= x; }
      }
    }
    // Una deuda que el plan ya daba por pagada sigue cobrando su cuota por nómina (si no registraste la colilla).
    for (const d of DEBTS) if (!colilla && prev.plan[d.k] === 0 && prev.bal[d.k] > 0 && lastCuota[d.k]) {
      const c = Math.min(prev.bal[d.k], lastCuota[d.k]); pay[d.k] += c; tiDelta -= c;
    }
    // deudas
    const bal = {}, planBal = mo.d;
    let freed = 0;
    for (const d of DEBTS) {
      const r = rateOf(d, ym), rp = mRate(d.ea);
      dd[d.k] = dd[d.k] * (1 + r) + prev.plan[d.k] * (r - rp) - pay[d.k];
      let b = planBal[d.k] + dd[d.k];
      const snap = rec.bal[ym]?.[d.k];
      if (snap != null) { b = snap; dd[d.k] = b - planBal[d.k]; }
      if (b < 0) { freed += -b; dd[d.k] = -planBal[d.k]; b = 0; }
      if (b < 1) { dd[d.k] -= b; b = 0; } // residuos de decimales: menos de 1 peso es 0
      bal[d.k] = b;
    }
    // Si quedó deuda que el plan ya daba por pagada, se cubre con lo que iba a la Fiducuenta ese mes.
    let cover = 0;
    for (const d of DEBTS) if (planBal[d.k] === 0 && bal[d.k] > 0) {
      const use = Math.min(bal[d.k], Math.max(0, (mo.fidm || 0) - cover));
      bal[d.k] -= use; dd[d.k] -= use; cover += use;
      if (bal[d.k] < 1) { dd[d.k] -= bal[d.k]; bal[d.k] = 0; }
    }
    const tot = DEBTS.reduce((s, d) => s + bal[d.k], 0);

    // Mutuo, FEBANC, cesantías, SVA, vivienda (historia del plan)
    const own = mo.ahp?.mut || 2 * (mo.mut || 0);
    planMut += own * 1.5 + mo.blocks.flatMap(b => b.items).filter(isMutX).reduce((s, i) => s + i.a, 0);
    if (ym < "2028-03") feb += mo.ahp?.feb || 0; else if (ym === "2028-03") feb = 0;
    if (ym === "2026-12") ces = K.CES0; if (ym === "2027-04") ces -= K.CES_APTO; if (ym === "2028-02") ces += K.CES_2027;
    if (mo.blocks.some(b => /^Bono/.test(b.tit))) sva.push({ a: K.SVA_BONO, free: `${mo.y + 3}-03` });
    fv = mo.fv || 0;

    // Fiducuenta e inversión
    const half = mo.law ? mo.law.N / 2 : 0, T = fundTarget(ym, half, fMonths);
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
      plan: { bal: { ...planBal }, tot: DEBTS.reduce((s, d) => s + planBal[d.k], 0), fidu: mo.fidu, mutuo: planMut, ti: mo.ti, fv },
      bal, tot, fidu, mutuo, feb, ces, fv: fv + fvd, sva: sva.reduce((s, x) => s + x.a, 0), svaFree: sva.filter(x => ym >= x.free).reduce((s, x) => s + x.a, 0),
      recBal: rec.bal[ym] || null, ti: mo.ti + tiDelta, tiDelta, T, half, N: mo.law?.N || 0, fidm: mo.fidm || 0, mutOwn: own,
      planInvest, invest: realInvest, pay, freed, cover,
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
      ti, tiDelta: tiAdj, T, half, N, fidm: mf, mutOwn: own, planInvest, invest: realInvest, pay, freed: 0, cover,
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
    byYM: Object.fromEntries(rows.map(r => [r.ym, r])),
  };
}

/** Aportes mensuales a la inversión desde un mes de inicio (para la proyección del portafolio). */
export function investSchedule(L, fromYM, months) {
  const out = [];
  for (let i = 0; i < months; i++) out.push(L.byYM[ymAdd(fromYM, i)]?.invest || 0);
  return out;
}
