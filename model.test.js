// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dispatchDay, annualArbitrage, loadShapeForMonth, marginalValues, projectAsset,
  ownerCashFlow, billComparison, comparePlans, DEFAULT_SYS,
  operatorEconomics, breakEvenTargets, sellEconomics,
} from "./model.js";
import { supplierBusiness } from "./supply.js";
import { PLANS, PLANS_BY_STATE, BATTERIES, PROFILES, ALL_APPLIANCES } from "./tariffs.js";

const bat = BATTERIES.find((b) => b.id === "al");
const plan = (id) => PLANS.find((p) => p.id === id);
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const sum = (a) => a.reduce((x, y) => x + y, 0);
const HOMES = [{}, { wac: 2, sh: 2, tv: 1, mw: 1 }, { cac: 1, hp: 1, wh: 1, dr: 1, e2: 1 }];

// Seeded, so a failure is reproducible.
const rng = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);

test("never exports: release stays within home use less the margin, every hour", () => {
  for (const p of PLANS) for (const counts of HOMES) for (const b of BATTERIES) for (const reach of ["outlet", "home"]) {
    const a = annualArbitrage({ plan: p, bat: b, counts, sq: 1600, sys: { ...DEFAULT_SYS, reach } });
    for (const m of a.months) for (const day of [m.weekday, m.weekend]) for (let h = 0; h < 24; h++) {
      const room = Math.max(0, m.totalLoadShape[h] - (reach === "home" ? DEFAULT_SYS.bufferKw : 0));
      assert.ok(day.d[h] >= -1e-9 && day.d[h] <= room + 1e-6, `${p.n} ${b.n} m${m.m} h${h}`);
      assert.ok(day.d[h] <= b.pw + 1e-6 && day.charge[h] <= b.ck + 1e-6);
      assert.ok(day.charge[h] < 1e-6 || day.d[h] < 1e-6, "charging and releasing at once");
    }
  }
});

test("charge level balances hour to hour and wraps midnight", () => {
  const r = rng(7);
  for (let k = 0; k < 200; k++) {
    const rateArr = Array.from({ length: 24 }, () => Math.round(r() * 60));
    const loadArr = Array.from({ length: 24 }, () => r() * 2);
    const availKwh = 0.5 + r() * 8, chargeKw = 0.3 + r() * 3;
    const x = dispatchDay({ rateArr, loadArr, invKw: 0.5 + r() * 2, availKwh, chargeKw, rte: 0.85 });
    for (let h = 0; h < 24; h++) {
      near(x.soc[h], x.soc[(h + 23) % 24] + x.charge[h] * 0.85 - x.d[h]);
      assert.ok(x.soc[h] >= -1e-9 && x.soc[h] <= availKwh + 1e-6);
    }
    assert.ok(x.valueUSD >= -1e-9);
  }
});

test("dispatch matches an independent dynamic program", () => {
  // Integer quantities and rte = 1 make the discretized optimum exact.
  const r = rng(42);
  for (let k = 0; k < 120; k++) {
    const rateArr = Array.from({ length: 24 }, () => 5 + Math.round(r() * 12) * 5);
    const loadArr = Array.from({ length: 24 }, () => Math.floor(r() * 4));
    const E = 1 + Math.floor(r() * 6), inv = 1 + Math.floor(r() * 3), ck = 1 + Math.floor(r() * 3);
    let best = 0;
    for (let s0 = 0; s0 <= E; s0++) {
      let v = Array(E + 1).fill(-Infinity); v[s0] = 0;
      for (let h = 0; h < 24; h++) {
        const n = Array(E + 1).fill(-Infinity);
        for (let s = 0; s <= E; s++) for (let t = Math.max(0, s - Math.min(inv, loadArr[h])); t <= Math.min(E, s + ck); t++)
          n[t] = Math.max(n[t], v[s] + (s - t) * rateArr[h]);
        v = n;
      }
      best = Math.max(best, v[s0]);
    }
    const x = dispatchDay({ rateArr, loadArr, invKw: inv, availKwh: E, chargeKw: ck, rte: 1 });
    near(x.valueUSD, best / 100, 1e-3);
  }
});

test("two peaks with a cheap gap are cycled twice", () => {
  const winter = annualArbitrage({ plan: plan("fpl"), bat, counts: { sh: 2 }, sq: 1600 }).months[0];
  assert.ok(winter.weekday.discharged > bat.kw * 1.5);
});

test("a flat rate is worth nothing", () => {
  const p = plan("cus");
  const flat = { ...p, s: { ...p.s, rPeak: 20, rOff: 20 }, w: { ...p.w, rPeak: 20, rOff: 20 } };
  const a = annualArbitrage({ plan: flat, bat, counts: {}, sq: 1600 });
  near(a.usd, 0); near(a.kwh, 0);
  assert.equal(a.bindingConstraint, "none");
});

test("a spread thinner than the losses is left alone", () => {
  const x = dispatchDay({ rateArr: Array.from({ length: 24 }, (_, h) => (h >= 16 && h < 21 ? 11 : 10)), loadArr: Array(24).fill(1), invKw: 2, availKwh: 2, chargeKw: 1, rte: 0.85 });
  near(x.discharged, 0);
});

test("savings = cost avoided - cost of charging, losses included", () => {
  const a = annualArbitrage({ plan: plan("pel"), bat, counts: { wac: 1 }, sq: 1600 });
  near(a.usd, a.avoidedUSD - a.chargeUSD);
  near(a.drawnKwh * DEFAULT_SYS.rte, a.kwh, 1e-4);
});

test("monthly bill chart adds up to the yearly figure, CPP included", () => {
  const args = { plan: plan("sdr"), bat, counts: { wac: 1 }, sq: 1600 };
  const arb = annualArbitrage({ ...args, cppOn: true });
  assert.ok(arb.cppUsd > 0);
  near(sum(billComparison({ ...args, arb }).map((b) => b.saved)), arb.usd);
});

test("reserve, margin and reach only ever lower or raise savings the way they should", () => {
  const usd = (sys, counts = { cac: 1 }) => annualArbitrage({ plan: plan("sdr"), bat: BATTERIES.find((b) => b.id === "ep"), counts, sq: 1600, sys: { ...DEFAULT_SYS, ...sys } }).usd;
  assert.ok(usd({ reserve: 0.5 }) <= usd({}));
  assert.ok(usd({ reach: "home", bufferKw: 0.3 }, {}) < usd({ reach: "home" }, {}));
  assert.ok(usd({ baseReach: 0.3 }) < usd({}));
  assert.ok(usd({ reach: "home" }) > usd({}));
});

test("plugged-in mode reaches only what's plugged in; home wiring reaches everything", () => {
  const ls = (reach, counts) => loadShapeForMonth({ counts, sq: 1600, month: 6, plan: plan("sdr"), bat, sys: { ...DEFAULT_SYS, reach } });
  // Central AC is hardwired: it adds nothing in one mode, all of itself in the other.
  near(sum(ls("outlet", { cac: 1 }).addressable), sum(ls("outlet", {}).addressable));
  near(sum(ls("outlet", {}).addressable), DEFAULT_SYS.baseReach * sum(ls("outlet", {}).total));
  const home = ls("home", { cac: 1 });
  assert.equal(home.blocked.length, 0);
  near(sum(home.addressable), sum(home.total) - 24 * DEFAULT_SYS.bufferKw);
});

test("marginal values agree with the binding constraint", () => {
  const args = { plan: plan("sdr"), bat, counts: { wac: 2, sh: 2, gm: 2 }, sq: 1600 };
  assert.equal(annualArbitrage(args).bindingConstraint, "energy");
  const by = Object.fromEntries(marginalValues(args).map((x) => [x.id, x.usd]));
  assert.ok(by.energy > 1);
  near(by.load, 0, 0.01);
});

test("owner cash flow: the break-even price really does break even", () => {
  const assetRows = projectAsset({ plan: plan("sdr"), bat, counts: {}, sq: 1600, years: 10, preserve: 0, eventDays: 0 });
  const { breakEvenPrice } = ownerCashFlow({ assetRows, price: bat.c });
  near(ownerCashFlow({ assetRows, price: breakEvenPrice }).net, 0, 1e-6);
});

test("calibrating to a bill hits the entered total", () => {
  const ls = loadShapeForMonth({ counts: { tv: 1 }, sq: 1600, month: 0, plan: plan("sdr"), bat, actualKwh: 620 });
  near(sum(ls.total) * 31, 620);
});

test("no profile draws more than an appliance's nameplate in an hour", () => {
  for (const p of Object.values(PROFILES)) near(sum(p), 1);
  for (const a of ALL_APPLIANCES) for (const v of PROFILES[a.prof]) assert.ok(v * a.hrsDay <= 1.0001, a.n);
});

test("every library plan appears once under a named state", () => {
  const ids = PLANS_BY_STATE.flatMap((s) => s.plans.map((p) => p.id)).sort();
  assert.deepEqual(ids, PLANS.filter((p) => !p.custom).map((p) => p.id).sort());
  for (const s of PLANS_BY_STATE) assert.notEqual(s.n, s.st, `no name for ${s.st}`);
});

test("plan comparison covers every plan, best first", () => {
  const rows = comparePlans({ plans: PLANS, bat, counts: {}, sq: 1600, years: 10, price: bat.c });
  assert.equal(rows.length, PLANS.length);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].saved >= rows[i].saved);
});

const offer = () => {
  const assetRows = projectAsset({ plan: plan("se5"), bat, counts: { wac: 1, e1: 1 }, sq: 2000, years: 10, preserve: 0, eventDays: 0 });
  return { assetRows, bat, hwPct: 55, cac: 150, svcMo: 3, churn: 8, bizModel: "split", subFee: 15, splitPct: 65, upfront: 0, planFixed: 0, discount: 12, deemedSpreadC: Math.round((100 * assetRows[0].arbUSD) / assetRows[0].kwh) };
};

test("operator break-even targets land on the hurdle", () => {
  for (const bizModel of ["split", "sub"]) {
    const args = { ...offer(), bizModel };
    const by = Object.fromEntries(breakEvenTargets(args).map((r) => [r.id, r]));
    const at0 = (over) => near(operatorEconomics({ ...args, ...over }).opNPV, 0, 0.01);
    let solved = 0;
    const hit = (id, over) => { if (by[id]?.at != null) { at0(over(by[id].at)); solved++; } };
    hit("hw", (v) => ({ hwPct: (100 * v) / bat.c }));
    hit("cac", (v) => ({ cac: v }));
    hit("svc", (v) => ({ svcMo: v }));
    hit("split", (v) => ({ splitPct: v }));
    hit("fee", (v) => ({ subFee: v }));
    assert.ok(solved >= 3, `${bizModel}: only ${solved} levers solved`);
    // Out of reach has to mean out of reach.
    if (by.cac.at == null) assert.ok(operatorEconomics({ ...args, cac: 0 }).opNPV < 0);
  }
});

test("selling: the firm breaks even at the floor, the owner at the ceiling", () => {
  const { assetRows } = offer();
  const s = (over) => sellEconomics({ bat, assetRows, price: bat.c, hwPct: 55, cac: 100, shipping: 60, returnsPct: 8, softFee: 4, softCost: 1, softChurn: 20, discount: 12, targetYears: 10, premiumYr: 60, ...over });
  const { floor, ceiling } = s();
  near(s({ price: floor }).firmNPV, 0, 1e-6);
  near(s({ price: ceiling }).owner.net, 0, 1e-6);
  assert.ok(s({ targetYears: 5 }).ceiling < ceiling);
  assert.equal(s({ softFee: 0 }).softNPV, 0);
});

test("LTV/CAC above 1 and a payback are the same claim", () => {
  const econ = (v) => ({ total: v, capacitySaving: v * 0.6, transSaving: 0, energySaving: v * 0.4, scarcitySaving: 0 });
  for (const v of [20, 40, 80, 120, 200, 400]) {
    const b = supplierBusiness({ econ: econ(v), sharePct: 50, cac: 120, softwareMo: 1.5, churnPct: 25, years: 10, lagYears: 1 });
    assert.equal(b.ltvCac >= 1, b.paybackMo !== null, `value ${v}: ${b.ltvCac}`);
    near(b.ltv - 120, sum(b.flows));
  }
});
