// Formato de cifras y textos. Todo texto dinámico que va a HTML pasa por esc().
const LOCALE = "es-CO";

/** Escapa texto para insertarlo en HTML (previene inyección de código). */
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ZERO_DEC = new Set(["COP", "CLP", "ARS"]);
export function money(v, cur = "COP", digits) {
  if (v == null || !Number.isFinite(v)) return "—";
  const d = digits ?? ((ZERO_DEC.has(cur) || Math.abs(v) >= 1000) ? 0 : 2);
  try { return new Intl.NumberFormat(LOCALE, { style: "currency", currency: cur, maximumFractionDigits: d, minimumFractionDigits: d }).format(v); }
  catch { return `${v.toFixed(d)} ${cur}`; }
}
export const usd = (v, d) => money(v, "USD", d);
/** Monto con signo explícito (+/−): el color nunca es la única señal de ganancia o pérdida. */
export const signed = (v, cur, d) => (v == null || !Number.isFinite(v)) ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${money(Math.abs(v), cur, d)}`;
export const pct = (v, d = 0) => (v == null || !Number.isFinite(v)) ? "—" : `${(v * 100).toLocaleString(LOCALE, { maximumFractionDigits: d, minimumFractionDigits: d })} %`;
export const spct = (v, d = 1) => (v == null || !Number.isFinite(v)) ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${pct(Math.abs(v), d)}`;
export const num = (v, d = 2) => (v == null || !Number.isFinite(v)) ? "—" : v.toLocaleString(LOCALE, { maximumFractionDigits: d });
export const tone = v => (v > 0 ? "pos" : v < 0 ? "neg" : "");
export function shortMoney(v) {
  const a = Math.abs(v);
  if (a >= 1e9) return `${num(v / 1e9, 1)} mil M`;
  if (a >= 1e6) return `${num(v / 1e6, a >= 1e7 ? 0 : 1)} M`;
  if (a >= 1e3) return `${num(v / 1e3, 0)} mil`;
  return num(v, 0);
}

// ---- fechas
export const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
export const ymOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
export const parseISO = s => new Date(`${s}T00:00:00`);
export const fmtDate = d => (d instanceof Date ? d : parseISO(d)).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });
export const fmtLong = d => (d instanceof Date ? d : parseISO(d)).toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" });
export const fmtMonth = d => d.toLocaleDateString(LOCALE, { month: "short", year: "numeric" });
export function durationText(months) {
  const y = Math.floor(months / 12), m = months % 12;
  return [y ? `${y} ${y === 1 ? "año" : "años"}` : "", m ? `${m} ${m === 1 ? "mes" : "meses"}` : ""].filter(Boolean).join(" y ") || "0 meses";
}
