import test from "node:test";
import assert from "node:assert/strict";
import { toEA, xirr, buildLots, valuation, cashFlows, performance, replicate, withdrawalTicket, debtPlan, monthlyRate, purchaseBreakdown, maxDrawdown } from "../js/lib/finance.js";

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

test("xirr: 10 % exacto en un año", () => {
  close(xirr([{ date: "2023-01-01", amount: -1000 }, { date: "2024-01-01", amount: 1100 }]), 0.10, 1e-6);
});
test("xirr: sin flujos positivos devuelve null", () => {
  assert.equal(xirr([{ date: "2024-01-01", amount: -1 }, { date: "2025-01-01", amount: -1 }]), null);
});

test("lotes FIFO: la venta consume primero el lote más antiguo y marca largo plazo", () => {
  const tx = [
    { id: 1, date: "2022-01-10", ticker: "X", shares: 10, price: 10, fee: 0, fx: 4000 },
    { id: 2, date: "2024-06-01", ticker: "X", shares: 10, price: 20, fee: 0, fx: 4000 },
    { id: 3, date: "2024-07-01", type: "sell", ticker: "X", shares: 15, price: 30, fee: 0, fx: 4000 },
  ];
  const L = buildLots(tx, 4000);
  assert.equal(L.realized.length, 2);
  assert.equal(L.realized[0].shares, 10); assert.equal(L.realized[0].longTerm, true);
  assert.equal(L.realized[1].shares, 5); assert.equal(L.realized[1].longTerm, false);
  const left = L.open.get("X");
  close(left[0].shares, 5); close(left[0].costUsd, 100);
});

test("valoración: la ganancia en pesos se divide exactamente en acciones + dólar", () => {
  const tx = [{ id: 1, date: "2024-01-01", ticker: "X", shares: 1, price: 100, fee: 0, fx: 4000 }];
  const v = valuation(buildLots(tx, 4000), () => 120, 4400);
  close(v.unrealizedLocal, 120 * 4400 - 400000);
  close(v.stockEffect + v.fxEffect, v.unrealizedLocal);
  close(v.stockEffect, 20 * 4400); close(v.fxEffect, 100 * 400);
});

test("rentabilidad: no anualiza periodos menores a un año", () => {
  const tx = [{ id: 1, date: "2026-06-01", ticker: "X", shares: 1, price: 100, fee: 0, fx: 4000 }];
  const L = buildLots(tx, 4000), v = valuation(L, () => 110, 4000);
  const p = performance(cashFlows(L, v, 4000, "2026-12-01", true), "2026-12-01");
  assert.equal(p.annualized, false); close(p.rate, 0.10);
});

test("réplica en índice con los mismos flujos", () => {
  const s = [["2024-01", 100, 100], ["2024-02", 110, 110], ["2024-03", 121, 121]];
  const tx = [{ date: "2024-01-05", ticker: "X", shares: 1, price: 100, fee: 0 }, { date: "2024-02-05", ticker: "X", shares: 1, price: 110, fee: 0 }];
  close(replicate(tx, s, 121), 121 * (1 + 1));
});

test("ticket de retiro: entrega el neto pedido y aparta impuestos por plazo", () => {
  const tx = [
    { id: 1, date: "2020-01-01", ticker: "X", shares: 10, price: 50, fee: 0, fx: 3500 },
    { id: 2, date: "2026-01-01", ticker: "X", shares: 10, price: 90, fee: 0, fx: 4000 },
  ];
  const v = valuation(buildLots(tx, 4000), () => 100, 4000);
  const t = withdrawalTicket(v, 1_000_000, { fxNow: 4000, fxSpread: 0.01, withdrawFee: 2, cgt: 0.15, incomeRate: 0.19, today: "2026-12-01" });
  close(t.net, 1_000_000, 1);
  assert.ok(t.gainLong > 0 && t.gainShort === 0, "lo vendido sale del lote de 2020 (FIFO)");
  close(t.taxLong, t.gainLong * 0.15);
  const big = withdrawalTicket(v, 1e12, { fxNow: 4000, today: "2026-12-01" });
  assert.equal(big.short, true);
});

test("desglose de compra: costo y punto de equilibrio", () => {
  const b = purchaseBreakdown(400000, 4000, { usd: 99, spread: 1, wire: 0 }, [{ amountUsd: 99, feeUsd: 0.2 }], 0.01);
  close(b.costUsd, 1.2); close(b.investedUsd, 98.8); close(b.breakeven, 1.2 / 98.8);
});

test("plan de deudas: avalancha paga primero la tasa más alta y luego habilita invertir", () => {
  const p = debtPlan({ debts: [
    { id: "a", name: "Tarjeta", balance: 2_000_000, rate: 0.30, minPay: 100_000 },
    { id: "b", name: "Libre inversión", balance: 3_000_000, rate: 0.20, minPay: 150_000 },
    { id: "c", name: "Vivienda", balance: 50_000_000, rate: 0.10, minPay: 500_000 },
  ], budget: 1_200_000, expenses: 1_000_000, savings: 0, fundMonths: 3, threshold: 0.12, method: "avalanche" });
  assert.equal(p.ok, true);
  const a = p.debts.find(d => d.id === "a"), b = p.debts.find(d => d.id === "b");
  assert.ok(a.paidAt < b.paidAt);
  assert.ok(p.steps.starterAt < p.steps.highPaidAt && p.steps.highPaidAt <= p.steps.fundAt && p.steps.fundAt <= p.steps.investAt);
  assert.equal(p.investable, 1_200_000 - 500_000, "la deuda barata sigue con su cuota");
  const snow = debtPlan({ debts: [
    { id: "a", balance: 2_000_000, rate: 0.30, minPay: 100_000 }, { id: "b", balance: 3_000_000, rate: 0.20, minPay: 150_000 },
  ], budget: 800_000, expenses: 0, savings: 0, method: "snowball" });
  const aval = debtPlan({ debts: [
    { id: "a", balance: 2_000_000, rate: 0.30, minPay: 100_000 }, { id: "b", balance: 3_000_000, rate: 0.20, minPay: 150_000 },
  ], budget: 800_000, expenses: 0, savings: 0, method: "avalanche" });
  assert.ok(aval.interestTotal <= snow.interestTotal + 1);
});
test("plan de deudas: presupuesto menor a las cuotas mínimas", () => {
  const p = debtPlan({ debts: [{ id: "a", balance: 1e6, rate: 0.3, minPay: 200_000 }], budget: 100_000 });
  assert.equal(p.ok, false); assert.equal(p.budgetShort, 100_000);
});
test("tasa mensual equivalente", () => close(Math.pow(1 + monthlyRate(0.268), 12) - 1, 0.268));
test("caída máxima", () => close(maxDrawdown([100, 120, 90, 130]), -0.25));
test("conversión de tasas: 2,1003 % mensual ≈ 28,3 % E.A.; 10 % N.A. ≈ 10,47 % E.A.", () => {
  close(toEA(0.021003, "mv"), 0.2833, 5e-4); close(toEA(0.10, "nam"), 0.10471, 5e-5); close(toEA(0.2, "ea"), 0.2);
});
test("plan de deudas: un ingreso extra adelanta la fecha", () => {
  const d = [{ id: "a", balance: 5e6, rate: 0.3, minPay: 200_000 }];
  const sin = debtPlan({ debts: d, budget: 400_000 }), con = debtPlan({ debts: d, budget: 400_000, extras: [{ m: 3, amount: 3e6 }] });
  assert.ok(con.steps.highPaidAt < sin.steps.highPaidAt);
});

test("retiro: comisión de venta y 4x1000 reducen lo recibido y el boleto sigue cuadrando", () => {
  const txs = [{ id: "a", date: "2020-01-01", type: "buy", ticker: "X", shares: 10, price: 100, fee: 0, fx: 4000 }];
  const lots = buildLots(txs, 4000), val = valuation(lots, () => 150, 4000);
  const base = { fxNow: 4000, fxSpread: 0.01, cgt: 0.15, incomeRate: 0.19, today: "2026-12-20" };
  const a = withdrawalTicket(val, 1e15, base), b = withdrawalTicket(val, 1e15, { ...base, sellCommPct: 0.002, gmfPct: 0.004 });
  assert.ok(b.net < a.net);
  assert.ok(Math.abs(b.grossLocal - b.spreadLocal - b.sellFeeLocal - b.gmfLocal - b.taxLong - b.taxShort - b.net) < 1e-6);
  const c = withdrawalTicket(val, 1000000, { ...base, sellCommPct: 0.002, gmfPct: 0.004 });
  assert.ok(Math.abs(c.net - 1000000) < 1);
});
