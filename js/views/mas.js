// Menú «Más» para celulares: acceso a las secciones que no caben en la barra inferior.
import { icon } from "../lib/dom.js";
import { APP_VERSION } from "./shared.js";

const LINKS = [
  ["universo", "target", "Universo", "Todo tu dinero mes a mes hasta el apto"],
  ["vivienda", "home", "Vivienda", "Plan de entrega, ¿te alcanza? y simulador del crédito"],
  ["primas", "plus", "Primas y bono", "Cada entrada grande y a dónde va"],
  ["ley2028", "cal", "2028: la ley 50/30/20", "Cómo se reparte tu sueldo sin deudas"],
  ["bolsas", "lock", "Bolsas y tu 20 %", "Dónde está cada peso y cuánto inviertes"],
  ["estres", "pulse", "Pruebas de estrés", "Caídas, pausas y empezar tarde"],
  ["bitacora", "book", "Bitácora", "Notas, compras y logros"],
  ["aprende", "learn", "Guía y ayuda", "Cómo usar la app, costos e impuestos"],
  ["berkshire", "building", "Portafolio Berkshire", "Último reporte a la SEC"],
];
export function mount(el) {
  el.innerHTML = `<nav class="more-grid" aria-label="Más secciones">${LINKS.map(([v, ic, t, d]) => `<a class="card more" href="#${v}">${icon(ic)}<span><b>${t}</b><small>${d}</small></span></a>`).join("")}</nav>
    <p class="note">Versión ${APP_VERSION}</p>`;
}
export function render() {}
