import test from "node:test";
import assert from "node:assert/strict";
import "../js/sim.js";
const Sim = globalThis.Sim;
const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const base = { income: 100, savingsRate: 1, years: 8, initial: 0, everyMonths: 1, incomeGrowth: 0, inflation: 0, devaluation: 0, fx0: 1, withholding: 0, cgt: 0, alpha: 0, anchor: 0.08 };
const asset = [{ w: 1, price: 50, y: 0, mu: 0.08 }];

test("sin costos coincide con la fórmula cerrada de una anualidad", () => {
  const r = Sim.simulate(asset, base);
  const i = Math.pow(1.08, 1 / 12) - 1, n = 96;
  close(r.afterTax, 100 * (Math.pow(1 + i, n) - 1) / i, 1e-6 * 1e4);
});
test("los costos de cada app se aplican", () => {
  const t = Sim.transferNet(100, 1, Sim.BROKERS.hapi);
  close(t.wire, 1.99, 1e-9); close(t.spread, 0.5, 1e-9);
  close(Sim.orderFee(100, 50, Sim.BROKERS.trii), 0.2, 1e-9);
  close(Sim.orderFee(100, 50, Sim.BROKERS.ibkr), 0.35, 1e-9);
});
test("un retiro parcial reduce el final y respeta el neto pedido", () => {
  const r = Sim.simulate(asset, { ...base, cgt: 0.15, withdrawals: [{ t: 48, net: 1000, id: "x" }] });
  close(r.wdEvents[0].net, 1000, 1e-6);
  assert.ok(r.afterTax < Sim.simulate(asset, { ...base, cgt: 0.15 }).afterTax);
});
test("Monte Carlo: la mediana se acerca al determinista", () => {
  const det = Sim.simulate(asset, base).afterTax;
  const mc = Sim.monteCarlo(asset, base, 0.0001, 200, 7);
  close(mc.bands.at(-1).p50, det, det * 0.01);
});
test("afinidad: con montos pequeños IBKR no queda primero", () => {
  const r = Sim.affinity(35, 1, [{ w: 1, price: 480 }]);
  assert.notEqual(r[0].key, "ibkr");
  assert.equal(r.at(-1).key, "ibkr");
});
