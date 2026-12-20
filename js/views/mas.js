// Menú «Más» para celulares: acceso a las secciones que no caben en la barra inferior.
import { icon } from "../lib/dom.js";

const LINKS = [
  ["preparacion", "shield", "Deudas y punto de partida", "Cuándo empezar a invertir"],
  ["estres", "pulse", "Pruebas de estrés", "Caídas, pausas y aportes extra"],
  ["berkshire", "building", "Portafolio Berkshire", "Último reporte a la SEC"],
  ["bitacora", "book", "Bitácora", "Notas, compras y logros"],
  ["aprende", "learn", "Guía y ayuda", "Costos, impuestos y preguntas"],
];
export function mount(el) {
  el.innerHTML = `<nav class="more-grid" aria-label="Más secciones">${LINKS.map(([v, ic, t, d]) => `<a class="card more" href="#${v}">${icon(ic)}<span><b>${t}</b><small>${d}</small></span></a>`).join("")}</nav>`;
}
export function render() {}
