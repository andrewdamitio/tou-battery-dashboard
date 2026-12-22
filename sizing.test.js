// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { sizeSweep, recommendSize, specFor, genericBattery, rankProducts, meetsSpec, DEFAULT_COSTS, SIZES } from "./sizing.js";
import { annualArbitrage, projectAsset, sellEconomics, DEFAULT_SYS } from "./model.js";
import { PLANS, BATTERIES, HOME_PRESETS } from "./tariffs.js";

const plan = (id) => PLANS.find((p) => p.id === id);
const home = (id) => HOME_PRESETS.find((h) => h.id === id);
const argsFor = (planId, homeId) => {
  const h = home(homeId);
  return { plan: plan(planId), counts: h.counts, sq: h.sq, applianceOverrides: {}, sys: DEFAULT_SYS, preserve: 0, eventDays: 0 };
};
const CASES = [["sdr", "fam"], ["se5", "fev"], ["rel", "all"], ["aps", "apt"], ["heco", "fam"]];

test("savings never fall as the pack grows", () => {
  for (const [p, h] of CASES) for (const reach of ["outlet", "home"]) {
    const rows = sizeSweep({ args: argsFor(p, h), reach, costs: DEFAULT_COSTS });
    assert.equal(rows.length, SIZES.length);
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].yr1 >= rows[i - 1].yr1 - 0.01, `${p} ${h} ${reach} at ${rows[i].kwh} kWh`);
  }
});

test("the recommended size pays back in time and is the smallest near the best", () => {
  for (const [p, h] of CASES) for (const reach of ["outlet", "home"]) for (const target of [5, 8, 10]) {
    const rows = sizeSweep({ args: argsFor(p, h), reach, costs: DEFAULT_COSTS });
    const { pick, best } = recommendSize(rows, target);
    if (!pick) {
      assert.ok(rows.every((r) => !(r.net > 0 && r.payback <= target)));
      continue;
    }
    assert.ok(pick.net > 0 && pick.payback <= target);
    assert.ok(pick.net >= 0.9 * best.net);
    for (const r of rows) if (r.kwh < pick.kwh && r.net > 0 && r.payback <= target) assert.ok(r.net < 0.9 * best.net);
  }
});

test("the spec is the least output and charging that keep the savings", () => {
  for (const [p, h] of CASES) for (const reach of ["outlet", "home"]) {
    const args = argsFor(p, h);
    const sys = { ...args.sys, reach };
    const spec = specFor({ args, reach, kwh: 4, costs: DEFAULT_COSTS });
    const usd = (over) => annualArbitrage({ ...args, sys, bat: genericBattery(4, 4000, over) }).usd;
    const tol = Math.max(5, 0.03 * Math.abs(spec.usd));
    assert.ok(usd({ pw: spec.powerKw, sg: 2 * spec.powerKw }) >= spec.usd - tol - 1e-9);
    assert.ok(usd({ ck: spec.chargeKw }) >= spec.usd - tol - 1e-9);
    if (spec.powerKw > 0.5) assert.ok(usd({ pw: spec.powerKw - 0.5, sg: 2 * (spec.powerKw - 0.5) }) < spec.usd - tol + 1e-9 || spec.powerKw > 3, `${p} ${h} ${reach} power`);
    if (reach === "home") assert.equal(spec.needs240, false);
  }
});

test("wired installs add their cost; plug-in-only units aren't offered wired", () => {
  const args = argsFor("sdr", "fam");
  const plug = sizeSweep({ args, reach: "outlet", costs: DEFAULT_COSTS });
  const wired = sizeSweep({ args, reach: "home", costs: DEFAULT_COSTS });
  plug.forEach((r, i) => assert.equal(wired[i].price - r.price, DEFAULT_COSTS.install));
  const products = rankProducts({ args, reach: "home", batteries: BATTERIES, priceOf: (b) => b.c, costs: DEFAULT_COSTS });
  assert.ok(products.length > 0 && products.every((r) => r.bat.pnl));
  const spec = specFor({ args, reach: "home", kwh: 4, costs: DEFAULT_COSTS });
  for (const r of products) assert.equal(meetsSpec(r.bat, spec, "home").connect, true);
});

test("a separate install comes straight off what the buyer can pay", () => {
  const assetRows = projectAsset({ plan: plan("sdr"), bat: BATTERIES[8], counts: home("fam").counts, sq: 2000, years: 10, preserve: 0, eventDays: 0 });
  const s = (installCost) => sellEconomics({ bat: BATTERIES[8], assetRows, price: 2000, hwPct: 55, cac: 100, shipping: 60, returnsPct: 8, softFee: 0, softCost: 0, softChurn: 0, discount: 12, targetYears: 10, installCost });
  const a = s(0), b = s(500);
  if (a.ceiling > 500) assert.ok(Math.abs(a.ceiling - b.ceiling - 500) < 1e-6);
  assert.ok(Math.abs(a.owner.net - b.owner.net - 500) < 1e-6);
});
