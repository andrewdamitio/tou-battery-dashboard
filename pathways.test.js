// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { MARKET_STATES, scanPairs, getRows, judgeSell, judgeOperate, judgeMarket, sellHardwareNeeded, sellPaybackNeeded } from "./pathways.js";
import { projectAsset, operatorEconomics, DEFAULT_SYS } from "./model.js";
import { PLANS, BATTERIES, HOME_PRESETS } from "./tariffs.js";

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const plan = (id) => PLANS.find((p) => p.id === id);
const homes = HOME_PRESETS.map((h) => ({ ...h, overrides: {} }));
const sellTerms = { hwPct: 55, cac: 100, shipping: 60, returnsPct: 8, softFee: 0, softCost: 1, softChurn: 20, discount: 12, targetYears: 10, installCost: 0 };
const opTerms = { hwPct: 55, cac: 150, svcMo: 3, churn: 8, bizModel: "split", subFee: 15, splitPct: 65, upfront: 0, discount: 12, installCost: 0 };
const dr = { enabled: { cpp: true, cpk: true }, overrides: { cpk: 40 }, dispatchSuccess: 0.8 };

test("every market is a state, A–Z, retail-choice-only states included", () => {
  const names = MARKET_STATES.map((m) => m.n);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  const pa = MARKET_STATES.find((m) => m.st === "PA");
  assert.ok(pa && pa.plans.length === 0 && pa.supplier);
  for (const p of PLANS.filter((x) => !x.custom)) assert.ok(MARKET_STATES.some((m) => m.plans.includes(p)), p.n);
});

test("the operator's view, derived from the owner's scan, matches a direct run", () => {
  for (const planId of ["sdr", "pe2", "ced", "rel"]) for (const bat of [BATTERIES[3], BATTERIES[10]]) {
    const p = plan(planId), h = homes[2];
    const owner = projectAsset({ plan: p, bat, counts: h.counts, sq: h.sq, years: 10, preserve: 0, eventDays: 0, cppOn: !!p.cpp, dispatchSuccess: 1, hwCostFn: () => bat.c });
    const got = judgeOperate(owner, bat, p, opTerms, 120, dr);
    const direct = projectAsset({
      plan: p, bat, counts: h.counts, sq: h.sq, years: 10, preserve: 0, eventDays: 0, cppOn: !!p.cpp, dispatchSuccess: 0.8, hwCostFn: () => bat.c,
      drFn: () => (p.st === "IL" ? 40 : 0),
    });
    direct.forEach((r, i) => near(got.args.assetRows[i].arbUSD, r.arbUSD, 1e-6));
    const ref = operatorEconomics({ ...opTerms, assetRows: direct, bat, planFixed: 10, deemedSpreadC: Math.round((100 * direct[0].arbUSD) / Math.max(1, direct[0].kwh)) });
    near(got.opNPV, ref.opNPV, 1e-6);
  }
});

test("what-it-takes numbers land exactly on break-even", () => {
  const p = plan("sdr"), bat = BATTERIES[3], h = homes[1];
  const rows = projectAsset({ plan: p, bat, counts: h.counts, sq: h.sq, years: 10, preserve: 0, eventDays: 0, cppOn: true, hwCostFn: () => bat.c });
  const hw = sellHardwareNeeded(rows, bat, p, sellTerms, 0);
  if (hw > 0) near(judgeSell(rows, bat, p, { ...sellTerms, hwPct: hw }, 0).room, 0, 1e-6);
  const y = sellPaybackNeeded(rows, bat, p, sellTerms, 0);
  if (y != null) {
    assert.ok(judgeSell(rows, bat, p, { ...sellTerms, targetYears: y }, 0).works);
    if (y > 1) assert.ok(!judgeSell(rows, bat, p, { ...sellTerms, targetYears: y - 1 }, 0).works);
  }
});

test("a market's verdict agrees with its own best pairs", () => {
  const market = MARKET_STATES.find((m) => m.st === "CA");
  const batteries = BATTERIES.slice(0, 6);
  const pairs = scanPairs({ plans: market.plans, batteries, homes, sys: DEFAULT_SYS, cppOn: true });
  for (const p of market.plans) for (const h of homes) for (const b of batteries) assert.ok(getRows(pairs, p, h, b));
  const r = judgeMarket({ market, pairs, homes, batteries, sellTerms, opTerms, dr, sys: DEFAULT_SYS });
  for (const k of ["sell", "operate"]) {
    assert.equal(r[k].combos, market.plans.length * homes.length);
    assert.equal(r[k].working > 0, r[k].top.works, k);
    assert.equal(r.works.includes(k), r[k].working > 0);
  }
  assert.equal(r.supply, undefined);
  const il = judgeMarket({ market: MARKET_STATES.find((m) => m.st === "IL"), pairs: {}, homes, batteries, sellTerms, opTerms, dr, sys: DEFAULT_SYS });
  assert.ok(il.supply && il.supply.combos === homes.length && !il.sell);
});
