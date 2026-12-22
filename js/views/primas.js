// Primas y bono: cada entrada grande (bono, primas, cesantías, devolución de FEBANC) con lo que llegó de verdad
// y a dónde fue, más las de 2029–2030 proyectadas con la regla 50/30/20. Lee del mismo motor que Mes a mes.
import { center } from "../core/model.js";
import { isNomina } from "../core/ledger.js";
import { esc } from "../lib/format.js";
import { setHTML } from "../lib/dom.js";
import { COP } from "./shared.js";
import { ymLong } from "./apto.js";

const KIND = b => (/Prima/.test(b.tit) ? "Prima" : /Bono/.test(b.tit) ? "Bono" : /cesant/i.test(b.tit) ? "Cesantías" : "Otro ingreso");
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const r1000 = v => COP(Math.round(v / 1000) * 1000);
const row = (l, v, cls = "", sub = "") => `<div class="row"><span class="${cls}">${l}${sub ? `<small>${sub}</small>` : ""}</span><span class="v num ${cls}">${v}</span></div>`;

export function mount(el) {
  el.innerHTML = `<section class="term-head"><div><span class="eyebrow">Plata grande</span><h2>Primas y bono</h2></div></section>
    <p class="muted">Orden fijo con cada entrada grande: apto, tu tajada, renta si toca y el resto a deuda (o a ahorro desde 2028). Si cambias un valor en Mes a mes, aquí se ve.</p>
    <div class="grid g2" id="p-evs"></div>
    <div class="grid g2" id="p-side"></div>
    <section class="term-head"><div><span class="eyebrow">2029 – 2030 · estimado</span><h2>Las que vienen</h2></div></section>
    <p class="muted">Desde 2029 cada bono y prima va 50/30/20: 50 % al fondo de vivienda (del bono, primero la renta), 30 % para ti y 20 % a la Fiducuenta (bono) o a Mutuo extraordinario (prima).</p>
    <div class="grid g2" id="p-fut"></div>`;
}

function card(r, b) {
  const items = b.items.filter(i => !i.cov), diff = Math.abs(b.netoReal - b.neto) >= 1;
  return `<article class="card"><div class="card-h"><div><span class="eyebrow">${KIND(b)} · ${esc(b.f)} ${r.y}</span><h2>${esc(b.tit)}</h2></div>
      <div class="amt"><small class="muted">Llega</small><b class="num">${COP(b.netoReal)}</b>${diff ? `<small class="muted">plan ${COP(b.neto)}</small>` : ""}</div></div>
    <div class="rows">${items.map(i => row(esc(i.l), COP(i.real), i.ti ? "pos" : "", i.add ? "con lo que sobró" : Math.abs(i.real - i.a) >= 1 ? `plan ${COP(i.a)}` : "")).join("")}</div>
    ${b.det?.length ? `<details><summary>Cómo se calcula lo que llega</summary><div class="rows">${b.det.map(([a, v]) => row(esc(a), COP(v), v < 0 ? "neg" : "")).join("")}</div></details>` : ""}
    <p class="note"><a href="#mes?ym=${r.ym}">Abrir ${esc(ymLong(r.ym))} en Mes a mes</a></p></article>`;
}

export function render() {
  const L = center(); if (!L) return;
  const evs = L.rows.filter(r => r.src === "plan").flatMap(r => r.blocks.filter(b => !isNomina(b) && b.det?.length).map(b => card(r, b)));
  setHTML("#p-evs", evs.join(""));

  const plan = L.rows.filter(r => r.src === "plan"), items = re => plan.flatMap(r => r.blocks.flatMap(b => b.items.filter(i => re.test(i.l)).map(i => ({ r, b, i }))));
  const ces = plan.flatMap(r => r.blocks.filter(b => /cesant/i.test(b.tit)).map(b => ({ r, b })));
  const renta = items(/^Pagar la declaración de renta/);
  setHTML("#p-side", `<article class="card"><h2>Intereses de cesantías</h2><p class="muted">Llegan en enero. En 2027 se van a cancelar el Crédito 3; desde 2028 son para ti.</p>
      <div class="rows">${ces.map(({ r, b }) => row(esc(cap(ymLong(r.ym))), `~${r1000(b.netoReal)}`, "", esc(b.items.map(i => i.ti ? "para ti" : i.l.split(" apenas")[0]).join(" · ")))).join("")}</div></article>
    <article class="card"><h2>Declaraciones de renta</h2><p class="muted">Se pagan en septiembre con plata apartada antes.</p>
      <div class="rows">${renta.map(({ r, i }) => row(`${esc(cap(ymLong(r.ym)))} · ${esc(i.l.replace(/^Pagar la declaración de renta /, "").replace(/ con lo apartado$/, ""))}`, `~${r1000(i.real)}`)).join("")}</div>
      <p class="note">Estimado: el valor real sale cuando hagas cada declaración.</p></article>`);

  const fut = L.rows.filter(r => r.src === "proy" && r.ym <= "2030-12" && r.ent.some(e => /^(Bono|Prima)/.test(e[0])));
  setHTML("#p-fut", fut.map(r => {
    const e = r.ent.find(x => /^(Bono|Prima)/.test(x[0])), bono = /^Bono/.test(e[0]), a = e[1];
    const ah = r.ah.filter(x => /(bono|prima|SVA)/i.test(x[0])), renta = r.sal.find(x => /^Apartado para la renta/.test(x[0]));
    return `<article class="card"><div class="card-h"><div><span class="eyebrow">${bono ? "Bono" : "Prima"} · ${esc(ymLong(r.ym))}</span><h2>${bono ? "Bono por resultados" : "Prima"}</h2></div>
        <div class="amt"><small class="muted">Llega (~)</small><b class="num">${r1000(a)}</b></div></div>
      <div class="rows">${renta ? row("Apartado para la renta de septiembre", r1000(renta[1])) : ""}${ah.filter(x => !/SVA/.test(x[0])).map(x => row(esc(x[0]), r1000(x[1]))).join("")}
        ${row("Para ti (30 %)", r1000(0.3 * a), "pos")}
        ${ah.filter(x => /SVA/.test(x[0])).map(x => row(esc(x[0]), r1000(x[1]), "", "aparte del efectivo: lo pone el banco")).join("")}</div>
      <p class="note"><a href="#mes?ym=${r.ym}">Ver ${esc(ymLong(r.ym))} completo</a></p></article>`;
  }).join(""));
}
