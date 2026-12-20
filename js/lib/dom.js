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
  // Tablas: cada celda recibe la etiqueta de su columna; las anchas se apilan como tarjetas en celular.
  for (const t of root.querySelectorAll("table.tbl")) {
    const heads = [...t.querySelectorAll("thead th")].map(th => th.textContent.trim());
    if (heads.length > 4 || t.querySelector("tbody input")) t.classList.add("stack");
    for (const tr of t.querySelectorAll("tbody tr, tfoot tr")) {
      const foot = !!tr.closest("tfoot");
      let col = 0;
      for (const [i, c] of [...tr.children].entries()) {
        if (!c.hasAttribute("data-label")) c.setAttribute("data-label", foot && i === 0 ? "" : heads[col] || "");
        col += c.colSpan || 1;
      }
    }
  }
  // Si aun así una tabla no cabe, también se apila (el CSS solo lo aplica en pantallas angostas).
  requestAnimationFrame(() => {
    for (const t of root.querySelectorAll("table.tbl:not(.stack)")) {
      const w = t.parentElement;
      if (w && w.scrollWidth > w.clientWidth + 1) t.classList.add("stack");
    }
  });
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
