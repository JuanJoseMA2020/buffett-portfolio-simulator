// Compuesto · simulador de inversión al estilo Buffett: arranque, enrutador por hash, tema y modo privado.
import { state, sanitizePlan, invalidate, quoteOf, priceOf } from "./core/model.js";
import { store, migrate } from "./lib/store.js";
import { $, $$ } from "./lib/dom.js";
import { destroyAll } from "./lib/charts.js";
import { esc } from "./lib/format.js";
import * as simular from "./views/simular.js";
import * as portafolio from "./views/portafolio.js";
import * as operar from "./views/operar.js";
import * as berkshire from "./views/berkshire.js";
import * as ayuda from "./views/ayuda.js";
import { APP_VERSION } from "./views/shared.js";

const VIEWS = { simular, portafolio, operar, berkshire, ayuda };
const ALIAS = { invertir: "operar", aprende: "ayuda" }; // cualquier otro enlace viejo abre el simulador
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

// ---------------------------------------------------------------- cinta superior (mercado)
function ticker() {
  const d = state.data, out = [];
  const q = t => { const lq = quoteOf(t), p = priceOf(t); if (!p) return null; const prev = lq?.prev; return { p, ch: prev ? p / prev - 1 : null }; };
  for (const t of ["BRK-B", "SPY"]) { const x = q(t); if (x) out.push(`<span class="tk"><b>${t}</b> <span class="num">${x.p.toFixed(2)}</span>${x.ch != null ? ` <span class="num ${x.ch >= 0 ? "pos" : "neg"}">${x.ch >= 0 ? "▲" : "▼"}${Math.abs(x.ch * 100).toFixed(2)}%</span>` : ""}</span>`); }
  const fx = d?.fx?.rates?.COP; if (fx) out.push(`<span class="tk"><b>USD/COP</b> <span class="num">${Math.round(fx).toLocaleString("es-CO")}</span></span>`);
  $("#ticker").innerHTML = out.join("");
}

// ---------------------------------------------------------------- enrutador
function route() {
  let name = location.hash.slice(1).split("?")[0];
  if (ALIAS[name]) name = ALIAS[name];
  if (!Object.hasOwn(VIEWS, name)) name = "simular";
  const el = document.getElementById(`v-${name}`);
  if (current !== name) destroyAll();
  $$(".view").forEach(v => { v.hidden = v !== el; });
  $$("[data-view]").forEach(a => { if (a.dataset.view === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  $("#page-title").textContent = el.dataset.title;
  ticker();
  document.title = `${el.dataset.title} · Compuesto`;
  try {
    if (!mounted.has(name)) { VIEWS[name].mount(el); mounted.add(name); }
    VIEWS[name].render();
  } catch (err) {
    console.error(err);
    el.innerHTML = `<div class="alert neg" role="alert"><div>No se pudo mostrar esta sección. Recarga la página; si el problema sigue, descarga un respaldo en Portafolio → Mis datos.</div></div>`;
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
const LIVE_VIEWS = new Set(["portafolio"]);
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
  const saved = store.plan() || {};
  // Una sola vez: el monto y la fecha que ponía el antiguo plan de deudas vuelven a los valores del simulador.
  if (!state.prefs.sim) { for (const k of ["monthly", "startMonth", "contribMode", "everyMonths"]) delete saved[k]; savePrefs({ sim: 1 }); }
  state.plan = sanitizePlan(saved);
  store.savePlan(state.plan);
  invalidate();
  dataStatus();
  window.addEventListener("hashchange", route);
  // Si la app está abierta en otra pestaña y cambian los datos, se sincroniza.
  window.addEventListener("storage", e => {
    if (!e.key?.startsWith("cp.")) return;
    state.plan = sanitizePlan(store.plan() || {});
    invalidate(); route();
  });
  route();
  startLivePolling();
  registerSW();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
