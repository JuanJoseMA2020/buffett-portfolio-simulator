// Gráficos con Chart.js (incluido en /vendor, sin CDN). Colores validados para daltonismo en ambos temas
// (paleta de referencia: azul, naranja, aguamarina; ver README). Cada gráfico tiene una vista de tabla accesible.
import { esc } from "./format.js";

const charts = new Map();
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export const palette = () => ({ s1: css("--series-1"), s2: css("--series-2"), s3: css("--series-3"), text: css("--text-2"), ref: css("--text-3"), grid: css("--grid"), surface: css("--surface"), band: css("--band") });

/**
 * Gráfico de líneas. datasets: [{label, data, color: "s1"|"s2"|"s3", dash?, fillTo?: índice, hidden?}]
 * fmt: formateador de valores para ejes y tooltip.
 */
export function lineChart(canvasId, labels, datasets, fmt, axisFmt) {
  const C = palette();
  const cfg = {
    type: "line",
    data: {
      labels,
      datasets: datasets.map(d => d.band
        ? { label: d.label, data: d.data, borderWidth: 0, pointRadius: 0, pointHitRadius: 0, fill: d.fill ?? false, backgroundColor: C.band, isBand: true }
        : { label: d.label, data: d.data, borderColor: C[d.color], backgroundColor: C[d.color], borderWidth: 2, borderDash: d.dash ? [6, 5] : [], pointRadius: 0, pointHoverRadius: 5, pointHitRadius: 12, tension: 0.25, spanGaps: true }),
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "top", align: "start", labels: { color: C.text, usePointStyle: true, pointStyle: "line", boxWidth: 18, filter: i => !datasets[i.datasetIndex]?.band } },
        tooltip: {
          backgroundColor: C.surface, titleColor: C.text, bodyColor: C.text, borderColor: C.grid, borderWidth: 1, padding: 10, boxPadding: 4,
          filter: i => !datasets[i.datasetIndex]?.band,
          callbacks: { label: c => ` ${c.dataset.label}: ${fmt(c.parsed.y)}` },
        },
      },
      scales: {
        x: { ticks: { color: C.text, maxRotation: 0, autoSkipPadding: 18 }, grid: { display: false }, border: { color: C.grid } },
        y: { ticks: { color: C.text, callback: v => (axisFmt || fmt)(v) }, grid: { color: C.grid }, border: { display: false } },
      },
    },
  };
  charts.get(canvasId)?.destroy();
  const el = document.getElementById(canvasId);
  if (!el || typeof Chart === "undefined") return;
  charts.set(canvasId, new Chart(el, cfg));
}

/** Tabla equivalente al gráfico (accesibilidad y lectura exacta). */
export function chartTable(labels, cols, fmt) {
  return `<table class="tbl"><thead><tr><th scope="col">Periodo</th>${cols.map(c => `<th scope="col" class="r">${esc(c.label)}</th>`).join("")}</tr></thead>
    <tbody>${labels.map((l, i) => `<tr><th scope="row">${esc(l)}</th>${cols.map(c => `<td class="r num">${fmt(c.data[i])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
export const destroyAll = () => { charts.forEach(c => c.destroy()); charts.clear(); };
