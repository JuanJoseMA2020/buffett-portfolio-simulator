import { sanitizeRecords } from "../core/ledger.js";
// Almacenamiento local con validación de esquema. Nada sale del dispositivo: no hay servidor ni cuentas.
const KEYS = { plan: "cp.plan.v1", tx: "cp.tx.v1", log: "cp.log.v1", debts: "cp.debts.v1", prefs: "cp.prefs.v1", seen: "cp.seen.v1", myplan: "cp.myplan.v1", progress: "cp.progress.v1", ledger: "cp.ledger.v1" };
const LEGACY = { plan: "fb.plan.v3", tx: "fb.tx.v1", log: "fb.log.v1", seen: "fb.seen.v1" };
const MAX_ITEMS = 5000;

const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

const str = (v, max = 60) => String(v ?? "").slice(0, max);
const pos = v => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
const isMonth = v => /^\d{4}-\d{2}$/.test(v);
const TICKER = /^[A-Z][A-Z0-9.\-]{0,9}$/;

export function sanitizeTx(t) {
  if (!t || !isDate(t.date)) return null;
  const ticker = str(t.ticker, 10).toUpperCase().trim();
  const shares = pos(t.shares), price = pos(t.price);
  if (!TICKER.test(ticker) || !shares || !price) return null;
  return { id: str(t.id || uid(), 24), date: t.date, type: t.type === "sell" ? "sell" : "buy", ticker, shares, price, fee: pos(t.fee), fx: pos(t.fx) || null, batch: t.batch ? str(t.batch, 24) : undefined };
}
export function sanitizeLog(e) {
  if (!e || !["note", "buy", "sell"].includes(e.kind)) return null;
  return { id: str(e.id || uid(), 24), kind: e.kind, batch: e.batch ? str(e.batch, 24) : undefined, date: str(e.date, 25), mood: ["calm", "doubt", "nervous", "euphoric"].includes(e.mood) ? e.mood : null, text: str(e.text, 1200) };
}
export function sanitizeDebts(d) {
  const o = d && typeof d === "object" ? d : {};
  const list = (Array.isArray(o.debts) ? o.debts : []).slice(0, 20).map(x => ({ id: str(x.id || uid(), 24), name: str(x.name, 40), balance: pos(x.balance), rate: pos(x.rate), unit: ["ea", "mv", "nam"].includes(x.unit) ? x.unit : "ea", minPay: pos(x.minPay) }));
  const extras = (Array.isArray(o.extras) ? o.extras : []).slice(0, 40).filter(x => isMonth(x.d)).map(x => ({ id: str(x.id || uid(), 24), d: x.d, amount: pos(x.amount), name: str(x.name, 40) }));
  return {
    debts: list, extras, budget: pos(o.budget), expenses: pos(o.expenses), savings: pos(o.savings),
    fundMonths: Math.min(12, Math.max(0, parseFloat(o.fundMonths) || 3)), threshold: Math.min(60, Math.max(0, parseFloat(o.threshold ?? 12))),
    method: o.method === "snowball" ? "snowball" : "avalanche",
    checks: { risk: !!o.checks?.risk, account: !!o.checks?.account, policy: !!o.checks?.policy },
  };
}
/**
 * Plan personal de salida de deudas (data/myplan.json o un enlace con #...?plan=). Se valida campo por campo.
 */
export function sanitizeMyPlan(o) {
  if (!o || typeof o !== "object" || o.v !== 1) return null;
  const num = v => (Number.isFinite(+v) ? Math.max(0, +v) : 0);
  const series = (Array.isArray(o.series) ? o.series : []).slice(0, 120)
    .filter(r => Array.isArray(r) && isMonth(r[0])).map(r => [r[0], num(r[1]), num(r[2]), num(r[3])]);
  if (series.length < 2 || !isMonth(o.start)) return null;
  return {
    v: 1, asOf: isDate(o.asOf) ? o.asOf : "", start: o.start, review: isMonth(o.review) ? o.review : "",
    monthly: num(o.monthly), paraTi: num(o.paraTi), fund3: num(o.fund3), fund6: num(o.fund6), interest: num(o.interest), debtStart: num(o.debtStart),
    series,
    debts: (Array.isArray(o.debts) ? o.debts : []).slice(0, 12).filter(Array.isArray).map(d => [str(d[0], 40), str(d[1], 30), Math.min(5, num(d[2])), isDate(d[3]) ? d[3] : "", num(d[4])]),
    steps: (Array.isArray(o.steps) ? o.steps : []).slice(0, 20).filter(x => Array.isArray(x) && isDate(x[0])).map(x => [x[0], str(x[1], 80), str(x[2], 240)]),
    risks: (Array.isArray(o.risks) ? o.risks : []).slice(0, 8).map(x => str(x, 240)),
  };
}

/** Hitos del plan que marcaste como hechos: { "AAAA-MM-DD del hito": "AAAA-MM-DD en que lo hiciste" }. */
export function sanitizeProgress(o) {
  const out = {};
  if (o && typeof o === "object") for (const [k, v] of Object.entries(o).slice(0, 60)) if (isDate(k) && isDate(v)) out[k] = v;
  return out;
}

export const uid = () => (crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`).replace(/-/g, "").slice(0, 20);

/** Migra los datos de la versión anterior de la app (una sola vez, sin borrar los originales). */
export function migrate() {
  if (read(KEYS.tx) == null && Array.isArray(read(LEGACY.tx))) write(KEYS.tx, read(LEGACY.tx).map(sanitizeTx).filter(Boolean));
  if (read(KEYS.log) == null && Array.isArray(read(LEGACY.log))) write(KEYS.log, read(LEGACY.log).map(sanitizeLog).filter(Boolean));
  // El plan no se migra: la versión nueva arranca con los valores revisados (fecha de inicio tras salir de deudas).
  if (read(KEYS.seen) == null && read(LEGACY.seen)) write(KEYS.seen, read(LEGACY.seen));
}

export const store = {
  plan: () => read(KEYS.plan),
  savePlan: p => write(KEYS.plan, p),
  tx: () => (read(KEYS.tx) || []).map(sanitizeTx).filter(Boolean),
  saveTx: list => write(KEYS.tx, list.slice(-MAX_ITEMS)),
  log: () => (read(KEYS.log) || []).map(sanitizeLog).filter(Boolean),
  saveLog: list => write(KEYS.log, list.slice(-MAX_ITEMS)),
  debts: () => sanitizeDebts(read(KEYS.debts)),
  saveDebts: d => write(KEYS.debts, sanitizeDebts(d)),
  prefs: () => ({ theme: "auto", privacy: false, dismissed: [], ...(read(KEYS.prefs) || {}) }),
  savePrefs: p => write(KEYS.prefs, p),
  myplan: () => sanitizeMyPlan(read(KEYS.myplan)),
  saveMyPlan: p => write(KEYS.myplan, sanitizeMyPlan(p)),
  progress: () => sanitizeProgress(read(KEYS.progress)),
  ledger: () => sanitizeRecords(read(KEYS.ledger)),
  saveLedger: r => write(KEYS.ledger, sanitizeRecords(r)),
  saveProgress: p => write(KEYS.progress, sanitizeProgress(p)),
  seen: () => read(KEYS.seen) || {},
  saveSeen: s => write(KEYS.seen, s),
  /** Respaldo completo en JSON. */
  exportAll: () => ({ app: "compuesto", version: 1, exported_at: new Date().toISOString(), plan: read(KEYS.plan), tx: read(KEYS.tx) || [], log: read(KEYS.log) || [], debts: read(KEYS.debts), myplan: read(KEYS.myplan), progress: read(KEYS.progress), ledger: read(KEYS.ledger) }),
  /** Importa un respaldo validando cada registro; descarta lo que no cumpla el esquema. */
  importAll(obj) {
    if (!obj || typeof obj !== "object") throw new Error("Archivo no válido");
    const tx = (Array.isArray(obj.tx) ? obj.tx : Array.isArray(obj.transactions) ? obj.transactions : []).slice(0, MAX_ITEMS).map(sanitizeTx).filter(Boolean);
    const log = (Array.isArray(obj.log) ? obj.log : []).slice(0, MAX_ITEMS).map(sanitizeLog).filter(Boolean);
    write(KEYS.tx, tx); write(KEYS.log, log);
    if (obj.plan && typeof obj.plan === "object") write(KEYS.plan, obj.plan);
    if (obj.debts) write(KEYS.debts, sanitizeDebts(obj.debts));
    if (obj.myplan && sanitizeMyPlan(obj.myplan)) write(KEYS.myplan, sanitizeMyPlan(obj.myplan));
    if (obj.progress) write(KEYS.progress, sanitizeProgress(obj.progress));
    if (obj.ledger) write(KEYS.ledger, sanitizeRecords(obj.ledger));
    return { tx: tx.length, log: log.length };
  },
  /** Borra todos los datos de esta app en este dispositivo (incluida la versión anterior). */
  wipe() { [...Object.values(KEYS), ...Object.values(LEGACY), "fb.plan.v2", "fb.dismiss.v1", "fb.welcome.v1"].forEach(k => localStorage.removeItem(k)); },
};
