// Compuesto · centro de mando: arranque, enrutador por hash, tema, modo privado y conexión entre secciones.
import { state, sanitizePlan, invalidate, center, saveRecords, syncInvestPlan, quoteOf, priceOf } from "./core/model.js";
import { PHASES } from "./core/journey.js";
import { store, migrate } from "./lib/store.js";
import { $, $$, toast } from "./lib/dom.js";
import { destroyAll } from "./lib/charts.js";
import { esc } from "./lib/format.js";
import * as mando from "./views/mando.js";
import * as mes from "./views/mes.js";
import * as deudas from "./views/deudas.js";
import * as bolsas from "./views/bolsas.js";
import * as operar from "./views/operar.js";
import * as portafolio from "./views/portafolio.js";
import * as plan from "./views/plan.js";
import * as estres from "./views/estres.js";
import * as berkshire from "./views/berkshire.js";
import * as bitacora from "./views/bitacora.js";
import * as aprende from "./views/aprende.js";
import * as mas from "./views/mas.js";
import * as universo from "./views/universo.js";
import * as vivienda from "./views/vivienda.js";
import * as primas from "./views/primas.js";
import * as ley2028 from "./views/ley2028.js";
import { APP_VERSION, mm } from "./views/shared.js";

const VIEWS = { mando, mes, deudas, bolsas, operar, portafolio, plan, estres, berkshire, bitacora, aprende, mas, universo, vivienda, primas, ley2028 };
// Pestaña de la barra inferior a la que pertenece cada sección.
const TAB = { universo: "mas", vivienda: "mas", primas: "mas", ley2028: "mas", bolsas: "mas", estres: "mas", berkshire: "invertir", bitacora: "mas", aprende: "mas", operar: "invertir", portafolio: "invertir", plan: "invertir" };
const INVEST = ["operar", "portafolio", "plan", "berkshire"];
const ALIAS = { "2028": "ley2028", apto: "vivienda", resumen: "mando", preparacion: "deudas", inicio: "mando", invertir: "operar" };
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

// ---------------------------------------------------------------- cinta superior (mercado + tu plan)
function ticker() {
  const L = center(), d = state.data, out = [];
  const q = t => { const lq = quoteOf(t), p = priceOf(t); if (!p) return null; const prev = lq?.prev; return { p, ch: prev ? p / prev - 1 : null }; };
  for (const t of ["BRK-B", "SPY"]) { const x = q(t); if (x) out.push(`<span class="tk"><b>${t}</b> <span class="num">${x.p.toFixed(2)}</span>${x.ch != null ? ` <span class="num ${x.ch >= 0 ? "pos" : "neg"}">${x.ch >= 0 ? "▲" : "▼"}${Math.abs(x.ch * 100).toFixed(2)}%</span>` : ""}</span>`); }
  const fx = d?.fx?.rates?.COP; if (fx) out.push(`<span class="tk"><b>USD/COP</b> <span class="num">${Math.round(fx).toLocaleString("es-CO")}</span></span>`);
  if (L) {
    const n = L.now;
    out.push(`<span class="tk"><b>FASE</b> <span class="num">${L.phase}/3</span> ${esc(PHASES[L.phase - 1].label)}</span>`);
    out.push(`<span class="tk"><b>DEUDA</b> <span class="num ${n.tot < 1 ? "pos" : "neg"}">${n.tot < 1 ? "0" : mm(n.tot)}</span></span>`);
    out.push(`<span class="tk"><b>FIDU</b> <span class="num">${mm(n.fidu)}</span></span>`);
    if (L.shift) out.push(`<span class="tk"><b>PLAN</b> <span class="num ${L.shift > 0 ? "neg" : "pos"}">${L.shift > 0 ? "+" : "−"}${Math.abs(L.shift)}m</span></span>`);
  }
  $("#ticker").innerHTML = out.join("");
}

// ---------------------------------------------------------------- casillas «tachar» en cualquier sección
function onCheck(e) {
  const c = e.target.closest("input[data-check]");
  if (!c) return;
  const k = c.dataset.check, on = c.checked, y = window.scrollY;
  const fz = c.dataset.freeze; // monto que el sistema recortó: al tacharlo queda fijo
  saveRecords(r => {
    if (on) { r.checks[k] = fz ? 2 : 1; if (fz) r.amt[k] = +fz; }
    else { if (r.checks[k] === 2) delete r.amt[k]; delete r.checks[k]; }
  });
  route();
  window.scrollTo(0, y);
}

// ---------------------------------------------------------------- enrutador
function route() {
  let name = location.hash.slice(1).split("?")[0];
  if (ALIAS[name]) name = ALIAS[name];
  if (!Object.hasOwn(VIEWS, name)) name = "mando";
  const el = document.getElementById(`v-${name}`);
  if (current !== name) destroyAll();
  $$(".view").forEach(v => { v.hidden = v !== el; });
  const tab = TAB[name] || name;
  $$("[data-view]").forEach(a => {
    const on = a.closest(".tabbar") ? a.dataset.view === tab : a.closest(".subnav") ? a.dataset.view === name : a.dataset.view === name;
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  $("#page-title").textContent = el.dataset.title;
  $("#subnav").hidden = !INVEST.includes(name);
  ticker();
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
const LIVE_VIEWS = new Set(["mando", "portafolio"]);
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

// ---------------------------------------------------------------- tu plan (data/plan.json)
async function loadPlanData() {
  try {
    const r = await fetch(`data/plan.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = await r.json();
    if (!Array.isArray(d?.months) || d.months.length < 2) throw new Error("Plan incompleto");
    state.planData = d;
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
  await loadPlanData();
  invalidate();
  syncInvestPlan();
  dataStatus();
  window.addEventListener("hashchange", route);
  document.addEventListener("change", onCheck);
  // Si la app está abierta en otra pestaña y cambian los datos, se sincroniza.
  window.addEventListener("storage", e => {
    if (!e.key?.startsWith("cp.")) return;
    state.plan = sanitizePlan(store.plan() || {});
    invalidate(); syncInvestPlan(); route();
  });
  route();
  startLivePolling();
  registerSW();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
