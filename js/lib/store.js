// Almacenamiento local con validación de esquema. Nada sale del dispositivo: no hay servidor ni cuentas.
const KEYS = { plan: "cp.plan.v1", tx: "cp.tx.v1", log: "cp.log.v1", prefs: "cp.prefs.v1" };
// Registros del antiguo plan de deudas: ya no se usan ni se borran solos; salen en el respaldo y en «Borrar todos mis datos».
const OLD = { debts: "cp.debts.v1", myplan: "cp.myplan.v1", progress: "cp.progress.v1", ledger: "cp.ledger.v1", seen: "cp.seen.v1" };
const LEGACY = { plan: "fb.plan.v3", tx: "fb.tx.v1", log: "fb.log.v1", seen: "fb.seen.v1" };
const MAX_ITEMS = 5000;

const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

const str = (v, max = 60) => String(v ?? "").slice(0, max);
const pos = v => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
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
export const uid = () => (crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`).replace(/-/g, "").slice(0, 20);

/** Migra los datos de la versión anterior de la app (una sola vez, sin borrar los originales). */
export function migrate() {
  if (read(KEYS.tx) == null && Array.isArray(read(LEGACY.tx))) write(KEYS.tx, read(LEGACY.tx).map(sanitizeTx).filter(Boolean));
  if (read(KEYS.log) == null && Array.isArray(read(LEGACY.log))) write(KEYS.log, read(LEGACY.log).map(sanitizeLog).filter(Boolean));
}

export const store = {
  plan: () => read(KEYS.plan),
  savePlan: p => write(KEYS.plan, p),
  tx: () => (read(KEYS.tx) || []).map(sanitizeTx).filter(Boolean),
  saveTx: list => write(KEYS.tx, list.slice(-MAX_ITEMS)),
  log: () => (read(KEYS.log) || []).map(sanitizeLog).filter(Boolean),
  saveLog: list => write(KEYS.log, list.slice(-MAX_ITEMS)),
  prefs: () => ({ theme: "auto", privacy: false, dismissed: [], ...(read(KEYS.prefs) || {}) }),
  savePrefs: p => write(KEYS.prefs, p),
  /** Respaldo completo en JSON. */
  exportAll: () => ({ app: "compuesto", version: 1, exported_at: new Date().toISOString(), plan: read(KEYS.plan), tx: read(KEYS.tx) || [], log: read(KEYS.log) || [], old: Object.fromEntries(Object.entries(OLD).map(([k, v]) => [k, read(v)]).filter(([, v]) => v != null)) }),
  /** Importa un respaldo validando cada registro; descarta lo que no cumpla el esquema. */
  importAll(obj) {
    if (!obj || typeof obj !== "object") throw new Error("Archivo no válido");
    const tx = (Array.isArray(obj.tx) ? obj.tx : Array.isArray(obj.transactions) ? obj.transactions : []).slice(0, MAX_ITEMS).map(sanitizeTx).filter(Boolean);
    const log = (Array.isArray(obj.log) ? obj.log : []).slice(0, MAX_ITEMS).map(sanitizeLog).filter(Boolean);
    write(KEYS.tx, tx); write(KEYS.log, log);
    if (obj.plan && typeof obj.plan === "object") write(KEYS.plan, obj.plan);
    return { tx: tx.length, log: log.length };
  },
  /** Borra todos los datos de esta app en este dispositivo (incluida la versión anterior). */
  wipe() { [...Object.values(KEYS), ...Object.values(OLD), ...Object.values(LEGACY), "fb.plan.v2", "fb.dismiss.v1", "fb.welcome.v1"].forEach(k => localStorage.removeItem(k)); },
};
