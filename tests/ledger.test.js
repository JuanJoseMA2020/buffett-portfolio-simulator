// Pruebas del motor del plan (js/core/ledger.js): reglas que nunca se pueden romper.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { run, EMPTY, links, usedOf, itemKey, DEBTS } from "../js/core/ledger.js";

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
