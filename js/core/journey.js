// Tu camino: la fuente única que conecta el plan de deudas con el resto de la app.
// Todas las vistas leen de aquí la fase, la fecha real de inicio y el próximo hito; marcar un hito lo cambia en todas.
import { store } from "../lib/store.js";
import { state, setPlan } from "./model.js";
import { ymOf, todayISO } from "../lib/format.js";

const GRACE_DAYS = 7; // días de margen antes de dar un hito por atrasado
const ymAdd = (ym, n) => { const [y, m] = ym.split("-").map(Number); return ymOf(new Date(y, m - 1 + n, 1)); };
const ymDiff = (a, b) => { const [ay, am] = a.split("-").map(Number), [by, bm] = b.split("-").map(Number); return (by - ay) * 12 + bm - am; };
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 864e5);

export const PHASES = [
  { n: 1, key: "deudas", label: "Salir de deudas", text: "Cada peso extra va a las deudas: pagarlas rinde más que cualquier inversión." },
  { n: 2, key: "fondo", label: "Fondo de emergencias", text: "Sin deudas. Ahora llenas el fondo de 3 meses antes de comprar acciones." },
  { n: 3, key: "invertir", label: "Invertir", text: "Compras cada mes, el día después de la nómina del 15." },
];

/**
 * Estado del camino a hoy. Los hitos vencidos que no marcaste como hechos corren la fecha de inicio
 * (estimación: un mes de atraso en un hito = un mes más tarde para empezar).
 */
export function journey(today = todayISO()) {
  const P = store.myplan();
  if (!P) return { has: false };
  const done = store.progress();
  const nowYM = today.slice(0, 7);
  const before = P.steps.filter(s => s[0].slice(0, 7) < P.start); // hitos previos a la primera compra

  const steps = P.steps.map(([iso, title, detail], i) => {
    const doneOn = done[iso] || null;
    const late = !doneOn && daysBetween(iso, today) > GRACE_DAYS;
    const status = doneOn ? "done" : late ? "late" : "todo";
    return { i, iso, title, detail, doneOn, status, due: !doneOn && daysBetween(today, iso) <= 10 };
  });
  const lateSteps = steps.filter(s => s.status === "late" && before.some(b => b[0] === s.iso));
  const delay = lateSteps.length ? Math.max(1, Math.round(daysBetween(lateSteps[0].iso, today) / 30.44)) : 0;
  const start = ymAdd(P.start, delay);

  const S = P.series;
  const row = [...S].reverse().find(r => r[0] <= nowYM) || S[0];
  const freeYM = ymAdd((S.find(r => r[1] === 0) || S.at(-1))[0], delay);
  const phase = nowYM >= start ? PHASES[2] : nowYM >= freeYM ? PHASES[1] : PHASES[0];
  const next = steps.find(s => s.status !== "done") || null;
  const paid = P.debtStart ? Math.max(0, P.debtStart - row[1]) / P.debtStart : 1;

  return {
    has: true, P, steps, next, lateSteps, delay, start, planStart: P.start, freeYM, phase,
    debtNow: row[1], debtYM: row[0], fundNow: row[2], paid, monthsToStart: Math.max(0, ymDiff(nowYM, start)),
    investing: phase.n === 3,
  };
}

/** Marca o desmarca un hito. Devuelve el camino actualizado. */
export function setStepDone(iso, on, when = todayISO()) {
  const p = store.progress();
  if (on) p[iso] = when; else delete p[iso];
  store.saveProgress(p);
  return journey();
}

/** La primera compra del plan de inversión siempre sale de aquí. Llamar tras cualquier cambio de hitos o del plan. */
export function syncPlanStart() {
  const J = journey();
  if (J.has && state.plan && state.plan.startMonth !== J.start) setPlan({ ...state.plan, startMonth: J.start });
  return J;
}
