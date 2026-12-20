// 2028: la ley 50/30/20 (Especificación, parte D). Reglas, las dos etapas del año, la plata grande de 2028,
// el espacio para la cuota del apto y cómo cierras diciembre: saldos del mismo motor que Mes a mes.
import { state, center } from "../core/model.js";
import { isNomina, K } from "../core/ledger.js";
import { esc } from "../lib/format.js";
import { setHTML } from "../lib/dom.js";
import { COP } from "./shared.js";
import { ymLong } from "./apto.js";

const pc = (v, n) => `${Math.round(100 * v / (n || 1))} %`;
const row = (l, v, cls = "", sub = "") => `<div class="row"><span class="${cls}">${l}${sub ? `<small>${sub}</small>` : ""}</span><span class="v num ${cls}">${v}</span></div>`;
const r1000 = v => COP(Math.round(v / 1000) * 1000);

export function mount(el) {
  el.innerHTML = `<section class="term-head"><div><span class="eyebrow">Sin deudas</span><h2>2028: la ley 50/30/20</h2></div></section>
    <article class="card"><ul class="rules">
      <li><b class="n">50</b><span><b>Obligaciones:</b> hogar, inicial del apto (y después tu 60 % de la cuota), celular, abuela y SURA. Si pasan del 50 %: primero sale del fondo de vivienda; si no alcanza, de tu 30 %. Nunca del 20 %.</span></li>
      <li><b class="n">30</b><span><b>Para ti.</b></span></li>
      <li><b class="n">20</b><span><b>Ahorro intocable: solo Mutuo y tu Fiducuenta.</b> Mutuo al máximo del aporte ordinario (~326.000 al mes), que es el que el banco iguala al 50 %; el resto a la Fiducuenta. Lo que sobra con el fondo de emergencias completo va a inversión.</span></li>
      <li><b class="n">✕</b><span><b>FEBANC:</b> te retiras apenas pagas el Crédito 1 (15 feb 2028). Desde marzo ya no te descuentan y te devuelven tus aportes y ahorros en máximo 30 días (~10 M, estimado).</span></li>
      <li><b class="n">$</b><span><b>Bono y primas también van 50/30/20:</b> 50 % apto, renta y fondo de vivienda; 30 % para ti; 20 % a la Fiducuenta (hasta llenar el fondo de emergencias) o a Mutuo extraordinario.</span></li></ul>
      <p class="note" id="y-feb"></p></article>
    <div class="grid g2" id="y-st"></div>
    <article class="card" id="y-lump"></article>
    <article class="card" id="y-cuota"></article>
    <article class="card" id="y-close"></article>`;
}

function stage(mo, r, tit, sub, ex) {
  const L = mo.law, N = L.N, ti = r.ti, sav = L.sav;
  const its = re => mo.blocks.filter(isNomina).reduce((s, b) => s + b.items.filter(i => re.test(i.l)).reduce((y, i) => y + i.a, 0), 0);
  const sura = -mo.blocks.filter(isNomina).reduce((s, b) => s + (b.nom || []).filter(([x]) => x.startsWith("Póliza SURA")).reduce((y, [, v]) => y + v, 0), 0);
  const hogar = its(/^Aporte al hogar/), ini = its(/^Inicial/), ca = its(/^(Celular|Ayuda)/), ob = hogar + ini + ca + sura + L.bol, over = Math.max(0, ob - N / 2);
  return `<article class="card"><span class="eyebrow">${sub}</span><h2>${tit}</h2>
    <div class="sbar" aria-hidden="true"><i class="g-fijos" data-w="${(100 * (ob - over) / N).toFixed(2)}"></i><i class="g-ti" data-w="${(100 * ti / N).toFixed(2)}"></i><i class="g-ahorro" data-w="${(100 * sav / N).toFixed(2)}"></i></div>
    <p class="muted">Un mes normal (${esc(ymLong(r.ym))}) · te quedan ${COP(N)} después de salud, pensión y retención.</p>
    <div class="rows legend-rows">
      ${row(`<i class="sw g-fijos"></i><b>Obligaciones</b> · ${pc(ob, N)}`, COP(ob), "", `Hogar ${COP(hogar)}${ini ? ` · inicial del apto ${COP(ini)}` : ""} · celular y abuela ${COP(ca)} · SURA ${COP(sura)}${L.bol ? ` · bolsillos ${COP(L.bol)} para completar el 50 %` : ""}`)}
      ${over ? row("Lo que pasa del 50 %: lo pones de la devolución de FEBANC", `−${COP(over)}`, "", "no sale de tu 30 % ni de tu 20 %") : ""}
      ${row(`<i class="sw g-ti"></i><b>Para ti</b> · ${pc(ti, N)}`, COP(ti), "pos")}
      ${row(`<i class="sw g-ahorro"></i><b>Ahorro · 20 %, no se toca</b>`, COP(sav), "", `Mutuo ${COP(mo.ahp.mut)} por nómina (el banco pone ${COP(mo.ahp.mut / 2)} más) + Fiducuenta ${COP(mo.ahp.fid)}`)}
    </div>${ex}</article>`;
}

export function render() {
  const L = center(), P = state.planData; if (!L || !P) return;
  const G = id => P.months.find(m => m.id === id), R = id => L.byYM[id];
  const A3 = G("2028-03"), S9 = G("2028-09"), G8 = G("2028-08"), D = R("2028-12");
  const exc = P.months.filter(m => m.law?.exc).reduce((s, m) => s + m.law.exc, 0);
  setHTML("#y-feb", `Enero 2028 sigue en modo deuda. Febrero es de transición: el 15 sale la última cuota del Crédito 1 y FEBANC todavía descuenta; para ti ${COP(R("2028-02").ti)}. La ley arranca en marzo.`);
  setHTML("#y-st", stage(A3, R("2028-03"), "Con la inicial del apto", "Etapa 1 · mar – ago 2028",
    `<p class="note"><b>Cómo cabe:</b> la inicial más el hogar pasan del 50 %. Ese pedazo (~${COP(A3.law.exc)} al mes; ${COP(G8.law.exc)} en agosto) lo pones de la devolución de FEBANC, no de tu 30 %. En total ${COP(exc)} de los ~10 M. Marzo: si la devolución todavía no llega el 15, presta ese pedazo de la Fiducuenta y la repones cuando llegue.</p>`)
    + stage(S9, R("2028-09"), "Se termina la inicial", "Etapa 2 · sep – dic 2028",
    `<p class="note">Diciembre: para ti ${COP(D.ti)} (solidaridad). Las obligaciones no llegan al 50 %: lo que falta va a bolsillos de gastos previstos (SOAT, moto, regalos).</p>`));

  const lumps = L.rows.filter(r => r.src === "plan" && r.ym >= "2028-01" && r.ym <= "2028-12").flatMap(r => r.blocks.filter(b => !isNomina(b) && !/cesant/i.test(b.tit)).map(b => ({ r, b })));
  setHTML("#y-lump", `<div class="card-h"><div><h2>Plata grande de 2028</h2><p>Con lo que registres en Mes a mes.</p></div></div>
    ${lumps.map(({ r, b }) => `<h3 class="sub2">${esc(b.tit)} · ${esc(b.f)} ${r.y} <span class="num">${COP(b.netoReal)}</span></h3>
      <div class="rows">${b.items.filter(i => !i.cov).map(i => row(esc(i.l), COP(i.real), i.ti ? "pos" : "")).join("")}</div>`).join("")}`);

  const hog = S9.blocks.filter(isNomina).reduce((s, b) => s + b.items.filter(i => /^Aporte al hogar/.test(i.l)).reduce((y, i) => y + i.a, 0), 0);
  const room = S9.law.N / 2 - (S9.law.needs - hog);
  setHTML("#y-cuota", `<h2>Cuando llegue la cuota del apto</h2>
    <p>Tu 60 % de la cuota entra en el 50 % junto con el resto del hogar. Si no cabe, primero sale del fondo de vivienda y después de tu 30 %. El 20 % no se toca.</p>
    <div class="rows">${row("Tu 50 % (con el sueldo de 2028)", COP(S9.law.N / 2))}${row("Celular, abuela y SURA", `−${COP(S9.law.needs - hog)}`)}
      ${row("<b>Espacio para tu 60 % de la cuota + gastos del hogar</b>", `<b>${COP(room)}</b>`)}
      ${row("Ejemplo: 393 M a 20 años al 7 % · cuota con seguros ~3.110.000 · tu 60 %", `~${COP(K.CUOTA)}`)}</div>
    <h3 class="sub2">El riesgo: pagar arriendo y cuota al mismo tiempo</h3>
    <p>Si entregan en obra gris o la fecha se corre, puedes quedar unos meses con las dos cosas: tu aporte al hogar (${COP(hog)}) más tu 60 % de la cuota (~${COP(K.CUOTA)}). Ese mes no cabe en el 50 %: cada mes de cruce sale del fondo de vivienda.</p>
    <div class="rows">${row("Fondo de vivienda a dic 2028", COP(D.fv))}${row("3 meses de cruce (estimado)", `~${COP(3 * K.CUOTA)}`)}
      ${row("Si toca terminar el arriendo antes de tiempo: 3 meses de canon (Ley 820, art. 24), tu parte", `~${r1000(3 * hog)}`)}</div>
    <p class="note">El fondo también cubre tu parte de escrituras y acabados: mira si alcanza en <a href="#vivienda">Vivienda</a>. Pregunta a tiempo a la constructora si entregan en obra gris y en qué fecha firme, y al banco cuándo desembolsa y cuándo arranca la primera cuota. Tu contrato se renueva cada 14 de agosto: avisa con 3 meses de anticipación solo cuando la fecha sea firme.</p>`);

  const mx = P.months.filter(m => m.id >= "2028-01").reduce((s, m) => s + m.blocks.flatMap(b => b.items).filter(i => /Mutuo extraordinario/i.test(i.l)).reduce((y, i) => y + i.a, 0), 0);
  setHTML("#y-close", `<div class="card-h"><div><h2>Así cierras diciembre de 2028</h2><p>Con lo que registres en Mes a mes.</p></div></div>
    <div class="rows">${row("Fiducuenta", `~${COP(D.fidu)}`, "", `incluye tu fondo de emergencias (meta ${r1000(D.T)}) · rendimientos de ${(K.FIDU_EA * 100).toLocaleString("es-CO")} % E.A., estimado`)}
      ${row("Mutuo", `~${COP(D.mutuo)}`, "", `por nómina (tus aportes + los del banco)${mx ? ` y ${COP(mx)} extraordinario de las primas` : ""} · sin rendimientos`)}
      ${row("Fondo de vivienda", COP(D.fv), "", "escrituras, gastos de entrega, hipoteca")}
      ${row("Cesantías", `~${COP(D.ces)}`, "", "solo vivienda o estudio")}
      ${row("Protección, cuenta SVA", `~${COP(D.sva)}`, "", "30 % de cada bono, aparte de Mutuo (estimado)")}
      ${D.inv ? row("Inversión (lo aportado)", COP(D.inv)) : ""}</div>`);
}
