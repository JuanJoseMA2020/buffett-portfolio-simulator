// Utilidades de DOM compatibles con la política de seguridad de contenido (CSP) estricta:
// sin estilos en línea ni scripts en línea. Los anchos y porcentajes dinámicos se aplican con CSSOM.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

/**
 * Inserta HTML ya escapado (los textos dinámicos deben pasar por esc()) y aplica estilos dinámicos:
 * data-w="35.2" → width: 35.2 %, data-left="40" → left: 40 %, data-p="72" → --p: 72.
 */
export function setHTML(el, html) {
  if (typeof el === "string") el = $(el);
  if (!el) return null;
  el.innerHTML = html;
  applyDynamicStyles(el);
  return el;
}
export function applyDynamicStyles(root) {
  for (const n of root.querySelectorAll("[data-w],[data-left],[data-p]")) {
    if (n.dataset.w != null) n.style.width = `${clampPct(n.dataset.w)}%`;
    if (n.dataset.left != null) n.style.left = `${clampPct(n.dataset.left)}%`;
    if (n.dataset.p != null) n.style.setProperty("--p", String(clampPct(n.dataset.p)));
  }
}
const clampPct = v => Math.max(0, Math.min(100, parseFloat(v) || 0));

/** Ícono SVG del sprite definido en index.html. */
export const icon = (name, cls = "") => `<svg class="ic ${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;

/** Componente: tarjeta de cifra clave. */
export const kpi = (label, value, sub = "", cls = "") => `<div class="kpi ${cls}"><span class="kpi-l">${label}</span><span class="kpi-v num">${value}</span>${sub ? `<span class="kpi-s">${sub}</span>` : ""}</div>`;

/** Descarga un archivo generado en el navegador. */
export function download(name, content, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.rel = "noopener";
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
let toastTimer;
export function toast(msg) {
  const t = $("#toast"); if (!t) return;
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}
