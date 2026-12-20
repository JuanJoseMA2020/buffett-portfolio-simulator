// Compuesto · arranque, enrutador por hash, tema y modo privado.
import { state, sanitizePlan, invalidate } from "./core/model.js";
import { journey, setStepDone, syncPlanStart, PHASES } from "./core/journey.js";
import { store, migrate, sanitizeMyPlan } from "./lib/store.js";
import { $, $$, toast } from "./lib/dom.js";
import { destroyAll } from "./lib/charts.js";
import { esc, fmtMonth } from "./lib/format.js";
import * as resumen from "./views/resumen.js";
import * as operar from "./views/operar.js";
import * as portafolio from "./views/portafolio.js";
import * as plan from "./views/plan.js";
import * as preparacion from "./views/preparacion.js";
import * as estres from "./views/estres.js";
import * as berkshire from "./views/berkshire.js";
import * as bitacora from "./views/bitacora.js";
import * as aprende from "./views/aprende.js";
import * as mas from "./views/mas.js";
import { APP_VERSION } from "./views/shared.js";

const VIEWS = { resumen, operar, portafolio, plan, preparacion, estres, berkshire, bitacora, aprende, mas };
const SECONDARY = new Set(["preparacion", "estres", "berkshire", "bitacora", "aprende"]);
const mounted = new Set();
let current = null;

// ---------------------------------------------------------------- tema y privacidad
function applyPrefs() {
  const p = state.prefs, root = document.documentElement;
  if (p.theme === "light" || p.theme === "dark") root.dataset.theme = p.theme; else root.removeAttribute("data-theme");
  document.body.classList.toggle("private", !!p.privacy);
  const b = $("#btn-privacy");
  b.setAttribute("aria-pressed", String(!!p.privacy));
  b.title = p.privacy ? "Mostrar cifras" : "Ocultar cifras";
}
function savePrefs(patch) { state.prefs = { ...state.prefs, ...patch }; store.savePrefs(state.prefs); applyPrefs(); }
const isDark = () => state.prefs.theme === "dark" || (state.prefs.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);

// ---------------------------------------------------------------- tu camino (conecta todas las secciones)
const ymDate = ym => new Date(`${ym}-15T00:00:00`);
function journeyBar(name) {
  const J = journey(), bar = $("#journey-bar");
  // En Resumen, Operar y Portafolio, antes de invertir, su propia tarjeta ya lo dice: no se repite.
  if (!J.has || name === "preparacion" || (!J.investing && ["resumen", "operar", "portafolio"].includes(name))) { bar.hidden = true; bar.innerHTML = ""; return; }
  const dots = PHASES.map(p => `<i class="${p.n < J.phase.n ? "done" : p.n === J.phase.n ? "now" : ""}" aria-hidden="true"></i>`).join("");
  const right = J.investing ? "Comprando cada mes" : J.lateSteps.length
    ? `Hito atrasado: inicio ${esc(fmtMonth(ymDate(J.start)))}`
    : `Empiezas a invertir: ${esc(fmtMonth(ymDate(J.start)))}`;
  bar.hidden = false;
  bar.className = `jbar${J.lateSteps.length ? " warn" : ""}`;
  bar.innerHTML = `<a href="#preparacion"><span class="jdots">${dots}</span><span class="jtxt"><b>Fase ${J.phase.n} de 3 · ${esc(J.phase.label)}</b><small>${right}</small></span><span class="jgo" aria-hidden="true">›</span></a>`;
}
/** Botones «Ya lo hice» en cualquier sección. */
function onStepClick(e) {
  const b = e.target.closest("[data-step]");
  if (!b) return;
  const on = b.dataset.on === "1", before = journey().start;
  const J = setStepDone(b.dataset.step, on);
  syncPlanStart(); invalidate(); route();
  const moved = J.start !== before;
  toast(on ? (moved ? `Hecho. Tu inicio vuelve a ${fmtMonth(ymDate(J.start))}` : "Hecho. Quedó en tu bitácora") : "Hito desmarcado");
}

// ---------------------------------------------------------------- enrutador
function route() {
  let name = location.hash.slice(1).split("?")[0];
  if (!Object.hasOwn(VIEWS, name)) name = "resumen";
  const el = document.getElementById(`v-${name}`);
  if (current !== name) destroyAll();
  $$(".view").forEach(v => { v.hidden = v !== el; });
  const tab = SECONDARY.has(name) ? "mas" : name;
  $$("[data-view]").forEach(a => {
    const on = a.closest(".tabbar") ? a.dataset.view === tab : a.dataset.view === name;
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  $("#page-title").textContent = el.dataset.title;
  journeyBar(name);
  document.title = `${el.dataset.title} · Compuesto`;
  try {
    if (!mounted.has(name)) { VIEWS[name].mount(el); mounted.add(name); }
    VIEWS[name].render();
  } catch (err) {
    console.error(err);
    el.innerHTML = `<div class="alert neg" role="alert"><div>No se pudo mostrar esta sección. Recarga la página; si el problema sigue, descarga un respaldo en Portafolio → Datos.</div></div>`;
    mounted.delete(name);
  }
  if (current !== name) { window.scrollTo(0, 0); $("#main").focus({ preventScroll: true }); }
  current = name;
}

function dataStatus() {
  const d = state.data, u = new Date(d.updated_at), age = (Date.now() - u) / 864e5;
  $("#data-status").innerHTML = `<span class="dot ${age > 4 ? "warn" : "ok"}" aria-hidden="true"></span>Precios al ${esc(u.toLocaleDateString("es-CO", { day: "numeric", month: "short" }))} · 13F al ${esc(d.filing.report_date)} · v${APP_VERSION}`;
}

// ---------------------------------------------------------------- precios intradía
const LIVE_VIEWS = new Set(["resumen", "portafolio"]);
async function loadQuotes() {
  try {
    const r = await fetch(`data/quotes.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return false;
    const q = await r.json();
    if (!q || typeof q.quotes !== "object" || !q.updated_at || q.updated_at === state.quotes?.updated_at) return false;
    state.quotes = q;
    return true;
  } catch { return false; }
}
function startLivePolling() {
  setInterval(async () => {
    if (document.hidden) return;
    if (!(await loadQuotes())) return;
    invalidate();
    const typing = document.activeElement?.closest?.("main input, main select, main textarea");
    if (LIVE_VIEWS.has(current) && !typing) route();
  }, 60_000);
  document.addEventListener("visibilitychange", async () => { if (!document.hidden && (await loadQuotes()) && LIVE_VIEWS.has(current)) { invalidate(); route(); } });
}

// ---------------------------------------------------------------- plan personal por enlace privado
// El enlace trae el plan en el fragmento (#preparacion?plan=...). El fragmento nunca viaja al servidor;
// se valida, se guarda en este dispositivo y se borra de la barra de direcciones y del historial.
function importPlanFromLink() {
  const m = location.hash.match(/[?&]plan=([A-Za-z0-9_-]{20,20000})/);
  if (!m) return;
  history.replaceState(null, "", `${location.pathname}#preparacion`);
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64 + "===".slice((b64.length + 3) % 4)), c => c.charCodeAt(0));
    const mp = sanitizeMyPlan(JSON.parse(new TextDecoder().decode(bytes)));
    if (!mp) throw new Error("Plan no válido");
    store.saveMyPlan(mp);
    state.plan = sanitizePlan({ ...(store.plan() || {}), startMonth: mp.start, monthly: mp.monthly || 120000, contribMode: "fixed", payday: 15 });
    store.savePlan(state.plan);
    setTimeout(() => toast("Tu plan quedó cargado"), 400);
  } catch (err) {
    console.error(err);
    setTimeout(() => toast("El enlace del plan no es válido"), 400);
  }
}

// Tu plan publicado (data/myplan.json). Se aplica cuando cambia de versión; un enlace con ?plan= tiene prioridad.
async function loadMyPlanFile() {
  try {
    const r = await fetch(`data/myplan.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const mp = sanitizeMyPlan(await r.json());
    if (!mp) return;
    const old = store.myplan();
    if (old && old.asOf === mp.asOf && old.start === mp.start) return;
    store.saveMyPlan(mp);
    state.plan = sanitizePlan({ ...(store.plan() || {}), startMonth: mp.start, monthly: mp.monthly || 120000, contribMode: "fixed", payday: 15 });
    store.savePlan(state.plan);
  } catch (err) { console.error(err); }
}

// Service worker: si hay una versión nueva de la app, se activa y la página se recarga una sola vez.
function registerSW() {
  if (!("serviceWorker" in navigator) || location.protocol !== "https:") return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloaded) return;
    reloaded = true; location.reload();
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => reg.update()).catch(() => {});
}

async function boot() {
  migrate();
  applyPrefs();
  $("#btn-privacy").addEventListener("click", () => savePrefs({ privacy: !state.prefs.privacy }));
  $("#btn-theme").addEventListener("click", () => { savePrefs({ theme: isDark() ? "light" : "dark" }); current = null; route(); });
  try {
    const res = await fetch(`data/portfolio.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data?.holdings) || !data.filing) throw new Error("Datos incompletos");
    state.data = data;
  } catch (err) {
    console.error(err);
    $("#main").innerHTML = `<div class="alert neg" role="alert"><div>No se pudieron cargar los datos del mercado. Revisa tu conexión y recarga la página.</div></div>`;
    $("#data-status").textContent = "Sin datos";
    return;
  }
  await loadQuotes();
  state.plan = sanitizePlan(store.plan() || {});
  store.savePlan(state.plan);
  if (!/[?&]plan=/.test(location.hash)) await loadMyPlanFile();
  importPlanFromLink();
  syncPlanStart();
  invalidate();
  dataStatus();
  window.addEventListener("hashchange", route);
  document.addEventListener("click", onStepClick);
  // Si la app está abierta en otra pestaña y cambian los datos, se sincroniza.
  window.addEventListener("storage", e => {
    if (!e.key?.startsWith("cp.")) return;
    state.plan = sanitizePlan(store.plan() || {});
    syncPlanStart(); invalidate(); route();
  });
  route();
  startLivePolling();
  registerSW();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
