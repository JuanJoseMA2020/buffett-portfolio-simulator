// Pruebas del motor del plan (js/core/ledger.js): reglas que nunca se pueden romper.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { run, EMPTY, links, usedOf, itemKey, DEBTS, splitPlus, sanitizeRecords } from "../js/core/ledger.js";

const plan = JSON.parse(fs.readFileSync(new URL("../data/plan.json", import.meta.url)));
const L0 = run(plan, EMPTY(), { today: "2026-12" });

test("sin registros, el motor reproduce el plan mes a mes", () => {
  for (const m of plan.months) {
    const r = L0.byYM[m.id];
    const planTot = DEBTS.reduce((s, d) => s + m.d[d.k], 0);
    assert.ok(Math.abs(r.tot - planTot) < 2, `deuda ${m.id}`);
    if (m.id < "2028-07") assert.ok(Math.abs(r.fidu - m.fidu) < 2, `fiducuenta ${m.id}`);
  }
  assert.equal(L0.debtFree, "2028-02");
});

test("los 5 enlaces plata guardada → pago existen en el plan", () => {
  assert.equal(Object.keys(links(plan).target).length, 5);
});

test("guardar 1.850.000 en vez de 1.920.000: se cubre con el «para ti» de enero y la deuda vuelve al plan", () => {
  const R = EMPTY(); R.amt["2026-12|0|0"] = 1850000;
  const L = run(plan, R, { today: "2026-12" });
  const c3x = L.byYM["2026-12"].blocks.flatMap(b => b.items).find(i => i.id === "c3x");
  assert.equal(c3x.real, 6030679);
  assert.equal(c3x.gap.suggest, "next"); // el «para ti» de diciembre es 0
  const jan = L.byYM["2027-01"];
  assert.ok(jan.ti < jan.plan.ti - 70000 && jan.ti > jan.plan.ti - 71500, "enero baja 70.000 + un mes de interés");
  assert.ok(Math.abs(jan.tot - jan.plan.tot) < 2, "en enero la deuda vuelve exactamente al plan");
  assert.equal(L.debtFree, L0.debtFree);
});

test("si falta plata y el «para ti» del mes no alcanza, se repone del mes siguiente", () => {
  const R = EMPTY(); R.amt["2026-12|1|1"] = 700000; // arriendo más caro el 15 dic
  const L = run(plan, R, { today: "2026-12" });
  assert.equal(L.byYM["2026-12"].blocks[1].where, "next");
  assert.ok(Math.abs(L.byYM["2027-01"].ti - (L.byYM["2027-01"].plan.ti - 66500)) < 2);
});

test("cada quincena cuadra con cualquier combinación de cambios", () => {
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const items = []; for (const mo of plan.months) mo.blocks.forEach((b, bi) => b.items.forEach((it, ii) => items.push([itemKey(mo, bi, ii), it.a, `${mo.id}|${bi}`])));
  for (let n = 0; n < 150; n++) {
    const R = EMPTY();
    for (let j = 0; j < 4; j++) {
      const [k, a, bk] = items[Math.floor(rnd() * items.length)];
      R.amt[k] = Math.round(a * rnd() * 1.6);
      if (rnd() < .4) R.cover[k] = ["ti", "next", "fidu", "none"][Math.floor(rnd() * 4)];
      if (rnd() < .3) R.diff[bk] = ["ti", "deuda", "fidu", "next"][Math.floor(rnd() * 4)];
    }
    const L = run(plan, R, { today: "2027-01" });
    for (const r of L.rows) {
      assert.ok(DEBTS.every(d => r.bal[d.k] >= 0), "deuda negativa");
      assert.ok(!(r.invest > 0 && r.tot >= 1), "invierte con deuda");
      for (const b of r.blocks) {
        assert.ok(Math.abs(b.netoReal - usedOf(b) - b.rest) <= 1, `no cuadra ${b.key}`);
        assert.ok(b.items.every(i => !i.ti || i.real > -1), `para ti negativo ${b.key}`);
      }
    }
  }
});

test("abonar más nunca atrasa; pagar menos siempre atrasa", () => {
  const R = EMPTY(); R.extra.push({ id: "x", ym: "2027-05", kind: "abono", debt: "c1", a: 3e6 });
  assert.ok(run(plan, R, { today: "2026-12" }).debtFree < L0.debtFree);
  const R2 = EMPTY(); R2.amt["2027-03|0|4"] = 0; R2.diff["2027-03|0"] = "ti";
  assert.ok(run(plan, R2, { today: "2026-12" }).shift > 0);
});

const BONO = "2027-03|0", withNeto = (k, v, d) => { const R = EMPTY(); R.neto[k] = v; if (d) R.diff[k] = d; return run(plan, R, { today: "2026-12" }); };
const blk = (L, k) => L.byYM[k.slice(0, 7)].blocks[+k.split("|")[1]];

test("bono de 32 M: 50 % al Crédito 1, 20 % a la Fiducuenta y 30 % para ti, y sales antes", () => {
  const L = withNeto(BONO, 32000000), b = blk(L, BONO), a = Object.fromEntries(b.items.filter(i => i.add).map(i => [i.add, i.real]));
  assert.equal(b.where, "regla");
  assert.deepEqual(a, { c1: 3803125, fidu: 1521250, ti: 2281875 });
  assert.ok(Math.abs(L.byYM["2027-03"].bal.c1 - (L0.byYM["2027-03"].bal.c1 - 3803125)) < 2);
  assert.ok(L.debtFree < L0.debtFree && L.interest < L0.interest);
});

test("bono más bajo: coincide con la tabla «Si el bono sale distinto» de la Especificación", () => {
  const N = blk(L0, BONO).neto;
  for (const [m, free] of [[40, "2028-01"], [32.5, "2028-02"], [30, "2028-03"]]) {
    const L = withNeto(BONO, Math.round(N * m / 37.5));
    assert.equal(L.debtFree, free, `bono de ${m} M`);
    if (m < 37) { assert.equal(blk(L, BONO).items.find(i => i.ti).real, 1000000); assert.equal(L.byYM["2027-05"].ti, 700000); }
  }
});

test("cualquier entrada con cualquier monto y opción: cuadra, no inventa plata y respeta lo obligatorio", () => {
  const FIX = /^(Inicial|Celular|Ayuda|Aporte al hogar|Apto|Pagar la tarjeta|Apartado para la renta|Completar la inicial)/;
  for (const mo of plan.months) mo.blocks.forEach((b, bi) => {
    const k = `${mo.id}|${bi}`;
    for (const f of [0, 0.4, 0.9, 1.1, 1.8]) for (const d of [null, "deuda", "ti", "fidu", "next", "custom", "fv"]) {
      const R = EMPTY(); R.neto[k] = Math.round(b.neto * f); if (d) R.diff[k] = d; R.split[k] = { ti: 1e5, fidu: 2e5 };
      const L = run(plan, R, { today: "2026-12" });
      for (const r of L.rows) {
        assert.ok(DEBTS.every(x => r.bal[x.k] >= 0) && Number.isFinite(r.tot + r.fidu + r.ti + r.fv), `${k} ${f} ${d} ${r.ym}`);
        for (const x of r.blocks) {
          assert.ok(Math.abs(x.netoReal - usedOf(x) - x.rest) <= 1, `no cuadra ${k} ${f} ${d} en ${x.key}`);
          for (const i of x.items) { assert.ok(i.real >= -0.01, `negativo ${k} ${f} ${d} ${i.l}`); if (FIX.test(i.l)) assert.ok(i.real >= i.a - 1, `recortó lo obligatorio: ${i.l}`); }
        }
      }
    }
  });
});

test("más plata nunca empeora la deuda; menos plata nunca la mejora", () => {
  for (const mo of plan.months.filter(m => m.id < "2028-02")) mo.blocks.forEach((b, bi) => {
    const up = withNeto(`${mo.id}|${bi}`, Math.round(b.neto * 1.3) + 1), dn = withNeto(`${mo.id}|${bi}`, Math.round(b.neto * 0.7));
    assert.ok(up.debtFree <= L0.debtFree && up.interest <= L0.interest + 1, `más en ${mo.id}|${bi}`);
    assert.ok(dn.debtFree >= L0.debtFree && dn.interest >= L0.interest - 1, `menos en ${mo.id}|${bi}`);
  });
});

test("lo tachado o escrito a mano no se recorta", () => {
  const b = blk(L0, BONO), c1 = b.items.find(i => i.debt === "c1"), R = EMPTY();
  R.neto[BONO] = 20000000; R.checks[c1.key] = 1; R.amt[b.items.find(i => i.ti).key] = 3000000;
  const x = blk(run(plan, R, { today: "2027-03" }), BONO);
  assert.equal(x.items.find(i => i.debt === "c1").real, c1.a); assert.equal(x.items.find(i => i.ti).real, 3000000);
});

test("sin deudas la regla cambia, y el reparto siempre suma exacto", () => {
  assert.deepEqual(splitPlus(1001, "regla", { debts: false, fundFull: true }), { deuda: 0, fidu: 0, ti: 300, fv: 501, mut: 200 });
  const b = blk(withNeto("2028-06|0", 20000000), "2028-06|0");
  assert.ok(b.items.some(i => i.add === "fv") && !b.items.some(i => i.add && i.debt));
});

test("el respaldo conserva los registros nuevos y descarta lo inválido", () => {
  const r = sanitizeRecords({ checks: { "2027-03|0|a3": 1, "2027-03|0|5": 2 }, diff: { [BONO]: "regla", "2027-03|1": "x" }, split: { [BONO]: { ti: "5", fidu: -3 } } });
  assert.deepEqual(r.checks, { "2027-03|0|a3": 1, "2027-03|0|5": 2 }); assert.deepEqual(r.diff, { [BONO]: "regla" }); assert.deepEqual(r.split, { [BONO]: { ti: 5, fidu: 0 } });
});
