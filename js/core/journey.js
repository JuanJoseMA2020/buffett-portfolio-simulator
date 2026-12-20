// Tu camino: fase actual y fechas clave, calculadas por el motor del plan (ledger.js) con lo que registras.
// Es una vista resumida de center() para las secciones que solo necesitan saber «en qué vas».
import { center } from "./model.js";
import { ymDiff } from "./ledger.js";
import { ymOf } from "../lib/format.js";

export const PHASES = [
  { n: 1, key: "deudas", label: "Salir de deudas", text: "Cada peso extra va a las deudas: pagarlas rinde más que cualquier inversión." },
  { n: 2, key: "fondo", label: "Fondo de emergencias", text: "Sin deudas. Llenas el fondo de emergencias antes de invertir." },
  { n: 3, key: "invertir", label: "Invertir", text: "Lo que sobra de tu 20 % después del Mutuo y del fondo va a la inversión." },
];

export function journey() {
  const L = center();
  if (!L) return { has: false };
  const today = ymOf(new Date()), start = L.investStart;
  return {
    has: true, L, now: L.now, phase: PHASES[L.phase - 1], investing: L.phase === 3,
    start, freeYM: L.debtFree, planFree: L.planFree, shift: L.shift, fundReady: L.fundReady,
    monthsToStart: start ? Math.max(0, ymDiff(today, start)) : null,
  };
}
