// ---------------------------------------------------------------------------
// sizing.js — what size and kind of battery a home should buy. Pure functions.
//
// Method: run the home through generic batteries of every size, each with
// output and charging to spare, so storage is the only thing that varies.
// That gives savings against size. Prices come from a simple cost line, so the
// best size is where extra kWh stop paying for themselves. Then, at the chosen
// size, output power, charging speed and outlet voltage are each cut back
// until savings start to drop: that is the spec to shop for. Real products are
// checked against the spec and run through the model on their own limits.
// ---------------------------------------------------------------------------

import { annualArbitrage, projectAsset, ownerCashFlow, rankBatteries, deliverableKwh } from "./model.js";

export const SIZES = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12.5, 15];

/**
 * Cost assumptions, all editable.
 *   perKwh, base  hardware price line: $480/kWh + $50 tracks the best-value
 *                 units in the library at list price, mid-2026 (Bluetti AC200L,
 *                 EcoFlow Delta Pro 3, Bluetti AC500 + B300S).
 *   install       one-time cost to connect a battery to the home's wiring
 *                 (transfer switch or interconnection kit, meter sensor,
 *                 electrician). A placeholder: get a quote.
 *   incentive     rebates the household qualifies for, taken off the price
 *   cycles        rated cycles of the generic pack (LFP)
 */
export const DEFAULT_COSTS = { perKwh: 480, base: 50, install: 2000, incentive: 0, cycles: 4000 };

/** A pack limited only by its capacity. */
export function genericBattery(kwh, cycles, over = {}) {
  return { id: "g" + kwh, n: `${kwh} kWh`, kw: kwh, pw: 12, sg: 24, ck: 12, vo: 240, chem: "LFP", cyc: cycles, c: 0, generic: true, ...over };
}

export const hardwarePrice = (kwh, costs) => costs.base + costs.perKwh * kwh;
/** What the household pays, all in. */
export const installedPrice = (hardware, reach, costs) =>
  Math.max(0, hardware + (reach === "home" ? costs.install : 0) - costs.incentive);

/**
 * Every size in SIZES for one connection type.
 * @param args annualArbitrage inputs for the home and rate (bat is ignored)
 * @returns rows ascending by size: price, year-1 savings, 10-year net, payback
 */
export function sizeSweep({ args, reach, costs, premiumYr = 0, rateGrowth = 0, years = 10, sizes = SIZES }) {
  const sys = { ...args.sys, reach };
  return sizes.map((kwh) => {
    const bat = genericBattery(kwh, costs.cycles);
    const hardware = hardwarePrice(kwh, costs);
    const rows = projectAsset({ ...args, sys, bat, years, hwCostFn: () => hardware });
    const price = installedPrice(hardware, reach, costs);
    const cf = ownerCashFlow({ assetRows: rows, price, premiumYr, rateGrowth });
    const y1 = rows[0];
    return {
      kwh, price, hardware,
      yr1: y1.arbUSD - premiumYr,
      saved: cf.rows.slice(1).reduce((s, r) => s + r.saved, 0),
      yearly: cf.rows.slice(1).map((r) => r.saved),
      net: cf.net, payback: cf.payback, cycles: y1.cycles, binding: y1.binding,
      covered: y1.peakKwh > 0 ? y1.peakCoveredKwh / y1.peakKwh : 0,
      replaced: rows.some((r) => r.replaced),
    };
  });
}

/**
 * The size to buy: among sizes that pay back within `targetYears`, the
 * smallest that keeps 90% of the best 10-year net. A smaller pack that gives
 * up a tenth of the gain costs less up front and is less to lose if rates
 * change.
 * @returns { pick, best } — pick is null when no size pays back in time;
 *          best is then the size that comes closest
 */
export function recommendSize(rows, targetYears) {
  const byNet = (a, b) => (b.net > a.net ? b : a);
  const ok = rows.filter((r) => r.net > 0 && r.payback <= targetYears);
  if (!ok.length) return { pick: null, best: rows.reduce(byNet) };
  const best = ok.reduce(byNet);
  return { pick: ok.find((r) => r.net >= 0.9 * best.net), best };
}

/** Smallest size that captures 95% of the most any size could save. */
export function levelOff(rows) {
  const most = Math.max(...rows.map((r) => r.saved));
  return rows.find((r) => r.saved >= 0.95 * most) ?? rows.at(-1);
}

const POWER_STEPS =[0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12];
const CHARGE_STEPS = [0.3, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 6, 12];

/**
 * The spec for a pack of `kwh`: the least output, charging speed and outlet
 * voltage that keep yearly savings within $5 (or 3%) of the unlimited pack.
 */
export function specFor({ args, reach, kwh, costs, years = 10 }) {
  const sys = { ...args.sys, reach };
  const usd = (over) => annualArbitrage({ ...args, sys, bat: genericBattery(kwh, costs.cycles, over) }).usd;
  const full = usd({});
  const enough = (v) => v >= full - Math.max(5, 0.03 * Math.abs(full));
  const least = (steps, over) => steps.find((v) => enough(usd(over(v)))) ?? steps.at(-1);
  const powerKw = least(POWER_STEPS, (v) => ({ pw: v, sg: 2 * v }));
  const chargeKw = least(CHARGE_STEPS, (v) => ({ ck: v }));
  // Wired units feed 120V and 240V circuits alike; only a plug-in unit's own
  // outlets decide what it can run.
  const at120 = reach === "outlet" ? usd({ vo: 120 }) : full;
  const rows = projectAsset({ ...args, sys, bat: genericBattery(kwh, costs.cycles), years });
  const cycles = rows.reduce((s, r) => s + r.cycles, 0);
  return {
    kwh, usd: full, powerKw, chargeKw,
    needs240: !enough(at120), lossAt120: Math.max(0, full - at120),
    usableKwh: deliverableKwh({ kw: kwh }, sys),
    cyclesNeeded: Math.ceil(cycles / 100) * 100,
  };
}

/** Does a real product meet the spec? One flag per line of it. */
export function meetsSpec(bat, spec, reach) {
  return {
    size: bat.kw >= spec.kwh * 0.9,
    power: bat.pw >= spec.powerKw,
    voltage: reach === "home" || !spec.needs240 || bat.vo >= 240,
    charge: bat.ck >= spec.chargeKw,
    cycles: bat.cyc >= spec.cyclesNeeded,
    // Only units with a transfer-switch or home-integration option can be
    // wired in; the rest are plug-in only.
    connect: reach === "outlet" || !!bat.pnl,
  };
}

/**
 * Library products for this home and connection, best 10-year net first, each
 * on its own output, charging and voltage limits.
 */
export function rankProducts({ args, reach, batteries, priceOf, costs, premiumYr = 0, rateGrowth = 0, spec, years = 10 }) {
  const sys = { ...args.sys, reach };
  const fits = batteries.filter((b) => reach === "outlet" || b.pnl);
  const ranked = rankBatteries({
    ...args, sys, batteries: fits, years, discount: 0, premiumYr, rateGrowth,
    priceOf: (b) => installedPrice(priceOf(b), reach, costs),
  });
  return ranked.map((r) => ({ ...r, sticker: priceOf(r.bat), meets: spec ? meetsSpec(r.bat, spec, reach) : null }));
}
