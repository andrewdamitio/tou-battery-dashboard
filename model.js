// ---------------------------------------------------------------------------
// model.js — pure functions. No React, no DOM. Everything here is testable
// in isolation (see model.test.js) and should stay that way.
//
// The battery modeled here NEVER EXPORTS. It charges from the grid when power
// is cheap and releases into the home's own load when power is expensive. The
// hard rule, enforced in loadShapeForMonth and dispatchDay: in any hour the
// battery can release no more than the home is using. All value is therefore
// avoided purchases, never sales.
//
// Pipeline:
//   loadShapeForMonth  appliances + house  -> hourly kWh, total and reachable
//   rateShapeForMonth  tariff              -> hourly ¢/kWh, weekday/weekend
//   dispatchDay        one day of each     -> hourly charge, release, SoC, $
//   annualArbitrage    loop months         -> $/yr, kWh/yr, cycles, what binds
//   projectAsset       multi-year          -> yearly savings w/ fade
//   ownerCashFlow                          -> the buyer's payback and net
//   operatorEconomics / fleetEconomics     -> a company owning the units
// ---------------------------------------------------------------------------

import { PROFILES, baselineKw, ALL_APPLIANCES } from "./tariffs.js";

export const RTE = 0.85;          // round-trip efficiency
export const USABLE_SOC = 0.95;   // fraction of rated kWh actually cyclable
export const FADE_AT_RATED = 0.20; // capacity lost at rated cycle count

/**
 * How the battery is wired in and run, as opposed to what it is. Every field
 * is an owner-adjustable assumption.
 *
 *   rte        round-trip efficiency, 0..1
 *   reserve    share of the pack held back for outages, 0..1
 *   reach      how the battery's output gets used. Strictly one or the other:
 *              "outlet" — devices plugged into the battery itself. Cord-and-plug
 *                         loads that pass servabilityFailure, nothing else.
 *              "home"   — feeds the home's wiring, so it offsets every load
 *                         behind the meter, up to inverter power.
 *   baseReach  "outlet" only: share of the always-on load plugged into the
 *              battery, 0..1. Half is a guess: a fridge and electronics can be
 *              plugged in, built-in lighting and hardwired standby can't.
 *   bufferKw   "home" only, zero-export margin: grid draw the battery always
 *              leaves in place, so a load switching off never pushes power out.
 *              Victron's ESS ships with a 50 W grid setpoint; same idea, same
 *              default. An "outlet" unit has no path back to the wiring, so it
 *              can't export and needs no margin.
 *   peakBumpKwh  extra reachable load per day spread over peak hours; used
 *                only by marginalValues to price one more kWh of load
 */
export const DEFAULT_SYS = { rte: RTE, reserve: 0, bufferKw: 0.05, reach: "outlet", baseReach: 0.5, peakBumpKwh: 0 };

/** kWh the battery can deliver on one full charge. */
export const deliverableKwh = (bat, sys = DEFAULT_SYS, capFrac = 1) =>
  bat.kw * USABLE_SOC * capFrac * (1 - sys.reserve);

// --- calendar --------------------------------------------------------------

const YEAR = 2026;
// Fixed calendar, so counted once. Called thousands of times by a market scan.
const DAY_COUNTS = Array.from({ length: 12 }, (_, month) => {
  const days = new Date(YEAR, month + 1, 0).getDate();
  let wd = 0;
  for (let d = 1; d <= days; d++) {
    const dow = new Date(YEAR, month, d).getDay();
    if (dow !== 0 && dow !== 6) wd++;
  }
  return Object.freeze({ weekday: wd, weekend: days - wd, total: days });
});
export const dayCounts = (month) => DAY_COUNTS[month];

// --- rate shape ------------------------------------------------------------

/** Returns { weekday: number[24], weekend: number[24] } in ¢/kWh for a month. */
export function rateShapeForMonth(plan, month) {
  const isSummer = plan.summerMonths.includes(month);
  const s = isSummer ? plan.s : plan.w;
  const mk = (applyPeak) => {
    const a = Array(24).fill(s.rOff);
    if (s.superOff) s.superOff.forEach((h) => { a[h] = s.rSuperOff; });
    if (applyPeak) {
      if (s.partial) s.partial.forEach((h) => { a[h] = s.rPartial; });
      s.peak.forEach((h) => { a[h] = s.rPeak; });
    }
    return a;
  };
  return { weekday: mk(true), weekend: mk(!plan.weekdayOnly), isSummer };
}

/**
 * Groups a month's weekday hours by distinct rate value -- the same buckets
 * a TOU bill itemizes usage into (Peak / Partial-peak / Off-peak / Super
 * off-peak kWh), highest rate first. Used to let a customer calibrate against
 * their bill's actual per-period usage instead of one blended monthly total.
 */
export function ratePeriodsForMonth(plan, month) {
  const isSummer = plan.summerMonths.includes(month);
  const s = isSummer ? plan.s : plan.w;
  const arr = rateShapeForMonth(plan, month).weekday;
  const byRate = new Map();
  arr.forEach((r, h) => {
    if (!byRate.has(r)) byRate.set(r, []);
    byRate.get(r).push(h);
  });
  const labelFor = (hours) => {
    const hourSet = new Set(hours);
    const matches = (a) => a && a.length === hours.length && a.every((h) => hourSet.has(h));
    if (matches(s.peak)) return "Peak";
    if (matches(s.partial)) return "Partial-peak";
    if (matches(s.superOff)) return "Super off-peak";
    return "Off-peak";
  };
  return [...byRate.entries()]
    .map(([rate, hours]) => ({ rate, hours, label: labelFor(hours) }))
    .sort((a, b) => b.rate - a.rate);
}

// --- load shape ------------------------------------------------------------

/**
 * @param opts.actualKwh optional real monthly total (e.g. from a utility bill).
 *   When given, the appliance-implied shape is rescaled so its monthly total
 *   matches exactly, while keeping the same hour-by-hour proportions -- real
 *   totals, still a shape a battery can be dispatched against.
 * @param opts.actualByTier optional real per-rate-period monthly totals (e.g.
 *   the Peak/Off-Peak kWh a TOU bill itemizes), array-aligned with
 *   ratePeriodsForMonth(plan, month). Takes priority over actualKwh -- rescales
 *   each period's hours independently, so the peak/off-peak *split* can be
 *   corrected too, not just the total.
 * @returns {{ total: number[24], addressable: number[24], blocked: object[] }}
 * `addressable` is the most the battery may release each hour: load it can
 * physically reach, and never so much that the meter falls below the
 * zero-export margin.
 */
export function loadShapeForMonth({ counts, sq, month, plan, bat, applianceOverrides = {}, actualKwh = null, actualByTier = null, sys = DEFAULT_SYS }) {
  const isSummer = plan.summerMonths.includes(month);
  const total = Array(24).fill(0);
  const addressable = Array(24).fill(0);
  const blocked = [];
  const servedNames = [];

  // House baseline: lighting, networking, standby, main fridge. Counted as
  // reachable in full by a unit feeding the home's wiring, otherwise only for
  // the share that's plugged into the battery.
  const wholeHome = sys.reach === "home";
  const baseKw = baselineKw(sq);
  const baseProf = PROFILES.baseline;
  for (let h = 0; h < 24; h++) {
    const kwh = baseKw * 24 * baseProf[h];
    total[h] += kwh;
    addressable[h] += kwh * (wholeHome ? 1 : sys.baseReach);
  }

  Object.entries(counts).forEach(([id, qty]) => {
    if (!qty) return;
    const a = ALL_APPLIANCES.find((x) => x.id === id);
    if (!a) return;
    if (a.season === "s" && !isSummer) return;
    if (a.season === "w" && isSummer) return;

    const kwRun = a.szf ? a.szf(sq) : a.kwRun;
    const surge = a.sgMult ? kwRun * a.sgMult : a.sg;
    const hrsDay = applianceOverrides[id]?.hrsDay ?? a.hrsDay;
    const prof = PROFILES[applianceOverrides[id]?.prof ?? a.prof];

    const reason = wholeHome ? null : servabilityFailure(a, kwRun, surge, bat);
    for (let h = 0; h < 24; h++) {
      const kwh = kwRun * hrsDay * prof[h] * qty;
      total[h] += kwh;
      if (!reason) addressable[h] += kwh;
    }
    if (reason) blocked.push({ id, n: a.n, reason, kwRun, surge });
    else servedNames.push(a.n);
  });

  if (actualByTier) {
    const days = dayCounts(month).total;
    ratePeriodsForMonth(plan, month).forEach((tier, i) => {
      const target = actualByTier[i];
      if (target == null) return;
      const dailyTierTotal = tier.hours.reduce((s, h) => s + total[h], 0);
      const impliedMonthly = dailyTierTotal * days;
      if (impliedMonthly > 0) {
        const scale = target / impliedMonthly;
        tier.hours.forEach((h) => { total[h] *= scale; addressable[h] *= scale; });
      } else if (target > 0 && tier.hours.length > 0) {
        // No configured appliance runs in this tier's hours, so there's
        // nothing to scale -- but the real bill still shows usage here.
        // Spread it into `total` so the bill matches what was entered;
        // leave `addressable` alone rather than assume a battery can reach
        // load the model has no evidence is even plug-in-servable.
        const perHour = target / days / tier.hours.length;
        tier.hours.forEach((h) => { total[h] += perHour; });
      }
    });
  } else if (actualKwh != null) {
    const dailyTotal = total.reduce((s, v) => s + v, 0);
    const impliedMonthly = dailyTotal * dayCounts(month).total;
    if (impliedMonthly > 0) {
      const scale = actualKwh / impliedMonthly;
      for (let h = 0; h < 24; h++) { total[h] *= scale; addressable[h] *= scale; }
    }
  }

  if (sys.peakBumpKwh) {
    const peak = (isSummer ? plan.s : plan.w).peak;
    peak.forEach((h) => { const x = sys.peakBumpKwh / peak.length; total[h] += x; addressable[h] += x; });
  }

  // The non-export rule. Loads the battery can't reach still draw through the
  // meter, so they count toward the margin.
  for (let h = 0; h < 24; h++) {
    addressable[h] = Math.max(0, Math.min(addressable[h], total[h] - (wholeHome ? sys.bufferKw : 0)));
  }

  return { total, addressable, blocked, servedNames, isSummer };
}

/** Why a battery cannot serve this load. Returns null if it can. */
export function servabilityFailure(a, kwRun, surge, bat) {
  if (!a.cord) return "hardwired — not reachable by a plug-in unit";
  if (a.volts > bat.vo) return `needs a 240V outlet — unit is ${bat.vo}V`;
  if (kwRun > bat.pw + 1e-9) return `draws ${kwRun.toFixed(1)} kW — inverter is ${bat.pw} kW`;
  if (surge > bat.sg + 1e-9) return `surges to ${surge.toFixed(1)} kW — surge limit is ${bat.sg} kW`;
  return null;
}

// --- dispatch --------------------------------------------------------------

/**
 * Cheapest way to run the battery over one repeating day, solved exactly as a
 * min-cost flow: energy enters at some hour (charging), is carried around a
 * 24-hour ring (storage), and leaves at a later hour (serving load). Because
 * the ring wraps midnight, the day starts and ends at the same charge, and a
 * tariff with two peaks can be cycled twice when the gap between them is cheap.
 *
 * All quantities are in DELIVERED kWh; losses are taken on the way in, so
 * charging x delivered kWh draws x / rte from the grid.
 *
 * @param loadArr most the battery may release each hour (already non-export)
 * @returns hourly `charge` (grid kWh drawn), `d` (released), `soc` (end of
 *          hour, deliverable kWh), plus $ value and what limited the day.
 */
export function dispatchDay({ rateArr, loadArr, invKw, availKwh, chargeKw, rte = RTE }) {
  const S = 24, T = 25, EPS = 1e-9;
  const from = [], to = [], cap = [], cost = [];
  const adj = Array.from({ length: 26 }, () => []);
  const arc = (a, b, c, w) => {
    adj[a].push(from.length); from.push(a); to.push(b); cap.push(c); cost.push(w);
    adj[b].push(from.length); from.push(b); to.push(a); cap.push(0); cost.push(-w);
  };
  // Tie-breaks, far below a hundredth of a cent: between equally cheap hours
  // prefer charging overnight; between equally dear hours release earliest,
  // which is what a load-following unit does on its own.
  const HOLD = 1e-5, CLOCK = 1e-3;
  for (let h = 0; h < 24; h++) {
    const fromTwoAm = Math.min((h - 2 + 24) % 24, (2 - h + 24) % 24);
    arc(S, h, chargeKw * rte, rateArr[h] / rte + CLOCK * fromTwoAm);
  }
  for (let h = 0; h < 24; h++) arc(h, T, Math.min(loadArr[h], invKw), -rateArr[h]);
  for (let h = 0; h < 24; h++) arc(h, (h + 1) % 24, availKwh, HOLD);

  for (let guard = 0; guard < 400; guard++) {
    const dist = Array(26).fill(Infinity), via = Array(26).fill(-1), queued = Array(26).fill(false);
    dist[S] = 0;
    const q = [S];
    while (q.length) {
      const u = q.shift();
      queued[u] = false;
      for (const e of adj[u]) {
        if (cap[e] <= EPS) continue;
        const v = to[e], nd = dist[u] + cost[e];
        if (nd < dist[v] - 1e-10) {
          dist[v] = nd; via[v] = e;
          if (!queued[v]) { queued[v] = true; q.push(v); }
        }
      }
    }
    if (!(dist[T] < -0.02)) break; // under 0.02¢/kWh of margin isn't worth a cycle
    let push = Infinity;
    for (let v = T; v !== S; v = from[via[v]]) push = Math.min(push, cap[via[v]]);
    for (let v = T; v !== S; v = from[via[v]]) { cap[via[v]] -= push; cap[via[v] ^ 1] += push; }
  }

  // The flow on each arc is what its reverse arc gained.
  const flow = (i) => cap[2 * i + 1];
  const charge = Array.from({ length: 24 }, (_, h) => flow(h) / rte);
  const d = Array.from({ length: 24 }, (_, h) => flow(24 + h));
  const soc = Array.from({ length: 24 }, (_, h) => flow(48 + h));
  const sum = (a) => a.reduce((x, y) => x + y, 0);

  const discharged = sum(d), drawn = sum(charge);
  const avoidedUSD = d.reduce((s, x, h) => s + x * rateArr[h], 0) / 100;
  const chargeUSD = charge.reduce((s, x, h) => s + x * rateArr[h], 0) / 100;

  // What stopped the battery from earning more? Look at load still bought at a
  // price that beats the cheapest charging hour after losses.
  const marginal = Math.min(...rateArr) / rte;
  let unservedPeak = 0, powerCapped = 0;
  for (let h = 0; h < 24; h++) {
    if (rateArr[h] <= marginal + 0.02) continue;
    const left = loadArr[h] - d[h];
    if (left <= 1e-6) continue;
    unservedPeak += left;
    if (d[h] >= invKw - 1e-6) powerCapped += left;
  }
  const spread = rateArr.some((r) => r > marginal + 0.02);
  const full = Math.max(...soc) >= availKwh - 1e-6;
  let limit;
  if (!spread) limit = "none";
  else if (unservedPeak <= 1e-6) limit = "load";
  else if (full) limit = "energy";
  else if (powerCapped >= unservedPeak - 1e-6) limit = "power";
  else limit = "charge";

  return {
    d, charge, soc, discharged, drawn, avoidedUSD, chargeUSD,
    valueUSD: avoidedUSD - chargeUSD,
    limit, unservedPeak,
    chargeLimited: limit === "charge", energyLimited: limit === "energy",
  };
}

// --- annual arbitrage ------------------------------------------------------

/**
 * Cache key for one day's dispatch: two independent weighted sums over its
 * prices and loads. Days that repeat (every weekday of a season) share it;
 * joining 48 numbers into a string did the same job several times slower.
 */
function dayKey(rateArr, loadArr) {
  let a = 0, b = 0;
  for (let h = 0; h < 24; h++) {
    a = a * 1.0000037 + rateArr[h] * (h + 7) + loadArr[h] * (h + 31) * 1000.37;
    b += rateArr[h] * rateArr[h] * (h + 1) + loadArr[h] * (53 - h) * 3.17;
  }
  return a + "|" + b;
}

/**
 * @param opts.capFrac  remaining usable capacity fraction (degradation)
 * @param opts.preserve 0..1 — share of NON-EVENT days the battery idles to
 *                      protect its DR baseline. 0 = shave daily.
 * @param opts.eventDays number of DR event days/yr that must be shaved regardless
 * @param opts.cppOn whether a CPP overlay is enrolled — bill avoidance, so it's
 *                    counted as bill savings here, not as third-party DR revenue
 * @param opts.dispatchSuccess 0..1 share of CPP events the battery actually covers
 */
export function annualArbitrage({ plan, bat, counts, sq, capFrac = 1, preserve = 0, eventDays = 0, applianceOverrides, cppOn = false, cppEvents = null, dispatchSuccess = 1, monthlyActual = null, monthlyActualByTier = null, sys = DEFAULT_SYS, shapeCache = null }) {
  const months = [];
  let usd = 0, kwh = 0, cycles = 0, anyChargeLimited = false;
  let drawnKwh = 0, avoidedUSD = 0, chargeUSD = 0, peakKwh = 0, peakCoveredKwh = 0;
  const bind = { energy: 0, power: 0, charge: 0, load: 0 };
  const avail = deliverableKwh(bat, sys, capFrac);
  // Months in the same season usually share an identical day; solve it once.
  const solved = new Map();
  const solve = (rateArr, loadArr) => {
    const key = dayKey(rateArr, loadArr);
    let r = solved.get(key);
    if (!r) {
      r = dispatchDay({ rateArr, loadArr, invKw: bat.pw, availKwh: avail, chargeKw: bat.ck, rte: sys.rte });
      solved.set(key, r);
    }
    return r;
  };

  for (let m = 0; m < 12; m++) {
    const rs = rateShapeForMonth(plan, m);
    // A projection re-runs the same home every year; only the pack's capacity
    // changes, so its load shapes are computed once and reused.
    const ls = shapeCache?.[m] ?? loadShapeForMonth({ counts, sq, month: m, plan, bat, applianceOverrides, actualKwh: monthlyActual?.[m] ?? null, actualByTier: monthlyActualByTier?.[m] ?? null, sys });
    if (shapeCache) shapeCache[m] = ls;
    const dc = dayCounts(m);

    const run = (rateArr, nDays) => {
      const r = solve(rateArr, ls.addressable);
      if (r.limit === "charge") anyChargeLimited = true;
      if (r.limit !== "none") bind[r.limit] += nDays;
      return { ...r, nDays };
    };

    const wd = run(rs.weekday, dc.weekday);
    const we = run(rs.weekend, dc.weekend);

    // Baseline preservation: idle on a share of non-event days.
    const totalDays = dc.total;
    const evShare = totalDays > 0 ? Math.min(1, (eventDays / 12) / totalDays) : 0;
    const activeShare = evShare + (1 - evShare) * (1 - preserve);

    const mUsd = (wd.valueUSD * wd.nDays + we.valueUSD * we.nDays) * activeShare;
    const mKwh = (wd.discharged * wd.nDays + we.discharged * we.nDays) * activeShare;

    const active = (f) => (f(wd) * wd.nDays + f(we) * we.nDays) * activeShare;
    drawnKwh += active((r) => r.drawn);
    avoidedUSD += active((r) => r.avoidedUSD);
    chargeUSD += active((r) => r.chargeUSD);
    const season = rs.isSummer ? plan.s : plan.w;
    const inPeak = (a) => season.peak.reduce((s, h) => s + a[h], 0);
    const peakDays = plan.weekdayOnly ? dc.weekday : dc.total;
    peakKwh += inPeak(ls.total) * peakDays;
    peakCoveredKwh += (inPeak(wd.d) * wd.nDays + (plan.weekdayOnly ? 0 : inPeak(we.d) * we.nDays)) * activeShare;

    usd += mUsd;
    kwh += mKwh;
    cycles += bat.kw > 0 ? mKwh / bat.kw : 0;

    months.push({
      m, usd: mUsd, kwh: mKwh, isSummer: rs.isSummer,
      dischargeShape: wd.d, rateShape: rs.weekday, loadShape: ls.addressable,
      weekday: wd, weekend: we, rates: rs,
      totalLoadShape: ls.total, blocked: ls.blocked,
      chargeLimited: wd.chargeLimited, unservedPeak: wd.unservedPeak,
    });
  }

  // Peak-window addressable load on a summer weekday — the ceiling on what any
  // event-based program can ever pay for, and the deemed-settlement reference.
  const summerM = plan.summerMonths.includes(6) ? 6 : plan.summerMonths[0] ?? 6;
  // A single summer month's blocked list misses season:"w" appliances (e.g. a
  // hardwired heat pump) entirely -- loadShapeForMonth skips them before
  // servabilityFailure even runs in a summer month. Scan a winter month too
  // and merge, so the aggregate list matches every per-appliance badge shown
  // in the UI regardless of season.
  const winterM = [...Array(12).keys()].find((m) => !plan.summerMonths.includes(m)) ?? summerM;
  const blockedIds = new Set();
  const blocked = [...(months[summerM]?.blocked || []), ...(months[winterM]?.blocked || [])]
    .filter((b) => (blockedIds.has(b.id) ? false : (blockedIds.add(b.id), true)));
  const peakHours = plan.s.peak;
  const summerShape = months[summerM];
  const peakWindowLoadKwh = peakHours.reduce((s, h) => s + (summerShape?.loadShape[h] ?? 0), 0);
  const spreadC = plan.s.rPeak - Math.min(plan.s.rOff, plan.s.superOff ? plan.s.rSuperOff : plan.s.rOff);

  // CPP avoidance is a rate feature, not a payment — the customer's own bill
  // is simply smaller on event days, exactly like ordinary TOU shaving. So it
  // belongs in `usd` (bill savings), not in the separate DR-revenue stack that
  // other, third-party-paid programs are counted in.
  let cppUsd = 0;
  if (cppOn && plan.cpp) {
    const ev = cppEvents ?? plan.cpp.ev;
    // Event duration is the plan's own peak window, not a fixed guess -- a
    // 3-hour window (e.g. SMUD) shouldn't get credited for a 4-hour event.
    const eventHrs = Math.max(1, peakHours.length);
    const perEventKwh = Math.min(
      avail,
      eventHrs * bat.pw,
      peakWindowLoadKwh,
    );
    cppUsd = (ev * perEventKwh * plan.cpp.adder) / 100 * dispatchSuccess;
    usd += cppUsd;
    // Distributed evenly across the summer months so the monthly bill chart
    // (billComparison, which sums months[m].usd) matches this annual total --
    // it previously only landed in the aggregate, never in any single month.
    plan.summerMonths.forEach((m) => { if (months[m]) months[m].usd += cppUsd / plan.summerMonths.length; });
  }

  const bindTotal = bind.energy + bind.power + bind.charge + bind.load;
  const bindingConstraint = bindTotal === 0 ? "none"
    : Object.entries(bind).sort((a, b) => b[1] - a[1])[0][0];

  return {
    usd, kwh, cycles, months, blocked, anyChargeLimited,
    drawnKwh, avoidedUSD, chargeUSD, peakKwh, peakCoveredKwh,
    peakWindowLoadKwh, peakWindowHours: peakHours.length, spreadC, cppUsd,
    bind, bindingConstraint, bindShare: bindTotal ? bind[bindingConstraint] / bindTotal : 0,
  };
}

/**
 * What one more unit of each ingredient would add to yearly savings. Re-runs
 * the year with that ingredient nudged, so a $0 means it isn't what's holding
 * this battery back. `args` is exactly what annualArbitrage takes.
 */
export function marginalValues(args) {
  const { bat, sys = DEFAULT_SYS } = args;
  const base = annualArbitrage(args).usd;
  const gain = (over) => Math.max(0, annualArbitrage({ ...args, ...over }).usd - base);
  return [
    { id: "energy", n: "1 kWh more storage", usd: gain({ bat: { ...bat, kw: bat.kw + 1 } }) },
    { id: "load", n: "1 kWh more peak-hour use within reach", usd: gain({ sys: { ...sys, peakBumpKwh: 1 } }) },
    { id: "power", n: "1 kW more output power", usd: gain({ bat: { ...bat, pw: bat.pw + 1 } }) },
    { id: "charge", n: "1 kW faster charging", usd: gain({ bat: { ...bat, ck: bat.ck + 1 } }) },
  ].sort((a, b) => b.usd - a.usd);
}

// --- what the customer's bill actually does --------------------------------

/** Monthly bill with and without the battery, including fixed charges. */
export function billComparison({ plan, arb, counts, sq, bat, applianceOverrides, monthlyActual = null, monthlyActualByTier = null, sys = DEFAULT_SYS }) {
  const rows = [];
  for (let m = 0; m < 12; m++) {
    const rs = rateShapeForMonth(plan, m);
    const ls = loadShapeForMonth({ counts, sq, month: m, plan, bat, applianceOverrides, actualKwh: monthlyActual?.[m] ?? null, actualByTier: monthlyActualByTier?.[m] ?? null, sys });
    const dc = dayCounts(m);
    const dayCost = (rateArr) => ls.total.reduce((s, kwh, h) => s + kwh * rateArr[h], 0) / 100;
    const without = dayCost(rs.weekday) * dc.weekday + dayCost(rs.weekend) * dc.weekend + plan.fixed;
    const saved = arb.months[m].usd;
    rows.push({ m, without, with: without - saved, saved });
  }
  return rows;
}

// --- demand response -------------------------------------------------------

/**
 * DR revenue with baseline erosion made explicit. CPP is not included here —
 * it's bill avoidance, not a third-party payment, so it's counted directly in
 * annualArbitrage's `usd` instead (see its `cppOn` param).
 * `preserve` (0..1) is the share of non-event days the battery idles.
 * Baseline-basis programs pay ~proportionally to preserve; indirect programs
 * are manual overrides.
 */
export function drRevenue({ plan, bat, arb, enabled, preserve, dispatchSuccess, overrides = {}, programs, capFrac = 1, sys = DEFAULT_SYS }) {
  const out = [];

  // Energy deliverable during ONE event, not one day. Bounded by three things:
  // stored energy, inverter power over the event duration, and the load
  // actually present in the peak window (you can't reduce load you don't have).
  const eventKwh = (hoursPerEvent) => Math.min(
    deliverableKwh(bat, sys, capFrac),
    hoursPerEvent * bat.pw,
    arb.peakWindowLoadKwh * (hoursPerEvent / Math.max(1, arb.peakWindowHours)),
  );

  programs.forEach((p) => {
    if (!enabled[p.id]) return;
    const stateOk = !p.st || p.st.includes(plan.st);
    if (!stateOk) return;
    if (p.basis === "avoidance") return;

    if (p.basis === "baseline") {
      const perEventKwh = eventKwh(p.hoursPerEvent);
      const gross = p.events * perEventKwh * p.rate * dispatchSuccess;
      const value = gross * preserve;
      out.push({ id: p.id, n: p.n, basis: p.basis, value, gross, eroded: gross - value, perEventKwh });
    } else {
      const value = overrides[p.id] ?? 0;
      out.push({ id: p.id, n: p.n, basis: p.basis, value, eroded: 0, manual: true });
    }
  });

  const total = out.reduce((s, x) => s + x.value, 0);
  const foregone = out.reduce((s, x) => s + (x.eroded || 0), 0);
  return { items: out, total, foregone };
}

// --- multi-year asset projection ------------------------------------------

/**
 * Cycle-based fade. Capacity falls FADE_AT_RATED over the rated cycle count;
 * past rated cycles the unit is replaced (or retired), which the caller sees
 * as a `replacement` flag on that year.
 */
export function projectAsset({ plan, bat, counts, sq, applianceOverrides, years, preserve, eventDays, drFn, replaceOnEOL = true, hwCostFn, cppOn = false, cppEvents = null, dispatchSuccess = 1, monthlyActual = null, monthlyActualByTier = null, sys = DEFAULT_SYS }) {
  const rows = [];
  const shapeCache = [];
  let cumCycles = 0;

  for (let y = 1; y <= years; y++) {
    const capFrac = Math.max(0.5, 1 - FADE_AT_RATED * (cumCycles / bat.cyc));
    const arb = annualArbitrage({ plan, bat, counts, sq, applianceOverrides, capFrac, preserve, eventDays, cppOn, cppEvents, dispatchSuccess, monthlyActual, monthlyActualByTier, sys, shapeCache });
    cumCycles += arb.cycles;

    const dr = drFn ? drFn(arb, capFrac) : 0;
    // No cap on how many times a battery can be replaced across the horizon
    // -- an extreme-cycling household can burn through a second rated
    // lifetime well within 10 years, and every downstream reader of
    // `replaced` (cash-flow charts, replacement rows) already handles more
    // than one match via .filter()/.some(), not just the first.
    // Never in the final year: that unit would only serve years past the horizon.
    const replacement = replaceOnEOL && cumCycles > bat.cyc && y < years;
    // Record the cycle count that actually triggered replacement before
    // resetting the running total for next year's fresh battery -- resetting
    // first would erase the evidence in the very row that reports it.
    const cumCyclesThisYear = cumCycles;
    if (replacement) cumCycles = 0;

    rows.push({
      y, capFrac, cycles: arb.cycles, cumCycles: cumCyclesThisYear,
      arbUSD: arb.usd, cppUSD: arb.cppUsd, drUSD: dr, kwh: arb.kwh,
      replaced: replacement, replaceCost: replacement && hwCostFn ? hwCostFn(y) : 0,
      eolYear: cumCyclesThisYear > bat.cyc,
      binding: arb.bindingConstraint, peakKwh: arb.peakKwh, peakCoveredKwh: arb.peakCoveredKwh,
    });
  }
  return rows;
}

// --- finance ---------------------------------------------------------------

export function npv(rate, flows) {
  return flows.reduce((s, f, t) => s + f / Math.pow(1 + rate, t), 0);
}

export function irr(flows, lo = -0.95, hi = 5) {
  const f = (r) => npv(r, flows);
  if (f(lo) * f(hi) > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (f(lo) * f(mid) <= 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

export function paybackYear(flows) {
  let cum = 0;
  let everNegative = false;
  for (let t = 0; t < flows.length; t++) {
    const prev = cum;
    cum += flows[t];
    if (prev < 0 && cum >= 0) return t - 1 + (-prev) / (cum - prev || 1);
    if (cum < 0) everNegative = true;
  }
  // Cumulative never dipped negative at all -- paid back immediately (t=0),
  // not "never." Only reachable with an unusually large upfront/deposit; the
  // crossing check above never fires because prev starts at 0, not negative.
  return everNegative ? Infinity : 0;
}

// --- owner economics -------------------------------------------------------

/**
 * Someone buys the battery with their own money and keeps every dollar saved.
 * @param premiumYr  yearly plan fee charged to the battery; 0 if they'd be on
 *                   this rate anyway
 * @param rateGrowth 0..1 yearly growth in electricity prices, applied to the
 *                   savings (a uniform rise scales the spread with it)
 */
export function ownerCashFlow({ assetRows, price, premiumYr = 0, rateGrowth = 0 }) {
  let cum = -price, saved = 0, replacements = 0;
  const rows = [{ y: 0, flow: -price, cum, saved: 0, replaced: false }];
  for (const r of assetRows) {
    const s = r.arbUSD * Math.pow(1 + rateGrowth, r.y - 1) - premiumYr;
    saved += s;
    if (r.replaced) replacements++;
    const flow = s - (r.replaced ? price : 0);
    cum += flow;
    rows.push({ y: r.y, flow, cum, saved: s, replaced: r.replaced });
  }
  const flows = rows.map((r) => r.flow);
  return {
    rows, flows, net: cum, payback: paybackYear(flows),
    // Highest sticker price at which the battery still returns its cost.
    breakEvenPrice: Math.max(0, saved / (1 + replacements)),
  };
}

// --- operator economics (per unit) ----------------------------------------

/** @param installCost wiring the unit into the home, paid by the operator */
export function operatorEconomics({
  assetRows, bat, hwPct, cac, svcMo, churn, bizModel, subFee, splitPct, upfront,
  planFixed, discount, deemedSpreadC, installCost = 0,
}) {
  const hw = bat.c * (hwPct / 100);
  const opFlows = [-(hw + cac + installCost) + upfront];
  const hoFlows = [-upfront];
  const detail = [];

  for (const r of assetRows) {
    const surv = Math.pow(1 - churn / 100, r.y);
    // Billed on metered discharge x a published rate -- never a modeled
    // counterfactual bill the customer has no way to independently verify.
    const deemed = (r.kwh * deemedSpreadC) / 100;
    const billable = deemed;

    let op, ho;
    if (bizModel === "sub") {
      op = (subFee * 12 - svcMo * 12) * surv + r.drUSD * surv;
      ho = r.arbUSD - subFee * 12 - planFixed * 12;
    } else {
      op = (billable * (splitPct / 100) + r.drUSD) * surv - svcMo * 12 * surv;
      ho = r.arbUSD - billable * (splitPct / 100) - planFixed * 12;
    }
    op -= (r.replaceCost || 0) * (hwPct / 100) * surv;

    opFlows.push(op);
    hoFlows.push(ho);
    detail.push({ y: r.y, op, ho, deemed, actual: r.arbUSD, capFrac: r.capFrac, replaced: r.replaced });
  }

  const cum = (arr) => arr.reduce((acc, v) => { acc.push((acc[acc.length - 1] ?? 0) + v); return acc; }, []);
  return {
    hw, opFlows, hoFlows, detail,
    opCum: cum(opFlows), hoCum: cum(hoFlows),
    opNPV: npv(discount / 100, opFlows),
    opIRR: irr(opFlows),
    opPayback: paybackYear(opFlows),
    hoYr1: hoFlows[1] ?? 0,
    hoLifetime: hoFlows.reduce((a, b) => a + b, 0),
    opLifetime: opFlows.reduce((a, b) => a + b, 0),
  };
}

/**
 * How far each assumption has to move, alone, for the operator to land exactly
 * on its hurdle rate (NPV 0). Every lever is monotone in NPV, so bisection over
 * its whole plausible range finds the point or proves there isn't one.
 *
 * `at` is null when even the far end of the range isn't enough.
 */
export function breakEvenTargets(args) {
  const opNpv = (over) => operatorEconomics({ ...args, ...over }).opNPV;
  // NPV at `good` is the best this lever can do; at `bad`, the worst.
  const solve = (good, bad, over) => {
    if (opNpv(over(good)) < 0) return null;
    if (opNpv(over(bad)) >= 0) return bad;
    let ok = good, no = bad;
    for (let i = 0; i < 60; i++) {
      const mid = (ok + no) / 2;
      if (opNpv(over(mid)) >= 0) ok = mid; else no = mid;
    }
    return ok;
  };
  const { bat, hwPct, cac, svcMo, churn, bizModel, subFee, splitPct, assetRows } = args;
  const usd = assetRows[0].arbUSD;
  const rows = [
    { id: "hw", now: (bat.c * hwPct) / 100, at: solve(0, 100, (v) => ({ hwPct: v })), better: "lower" },
    { id: "cac", now: cac, at: solve(0, 5000, (v) => ({ cac: v })), better: "lower" },
    { id: "svc", now: svcMo, at: solve(0, 200, (v) => ({ svcMo: v })), better: "lower" },
    { id: "churn", now: churn, at: solve(0, 99, (v) => ({ churn: v })), better: "lower" },
    bizModel === "sub"
      ? { id: "fee", now: subFee, at: solve(500, 0, (v) => ({ subFee: v })), better: "higher" }
      : { id: "split", now: splitPct, at: solve(100, 0, (v) => ({ splitPct: v })), better: "higher" },
  ];
  if (rows[0].at != null) rows[0].at = (bat.c * rows[0].at) / 100;
  // A flat fee doesn't depend on what the battery saves; a split does.
  if (bizModel !== "sub" && usd > 0) {
    const k = solve(50, 0, (v) => ({ assetRows: assetRows.map((r) => ({ ...r, kwh: r.kwh * v, arbUSD: r.arbUSD * v })) }));
    rows.push({ id: "savings", now: usd, at: k == null ? null : usd * k, better: "higher" });
  }
  return rows;
}

// --- selling to the owner --------------------------------------------------

/**
 * The firm sells the battery outright and the owner keeps every dollar saved.
 * An optional monthly software fee runs on top until the customer cancels.
 *
 * Two prices decide whether there's a business:
 *   floor    lowest price at which the firm comes out even, after its costs
 *            and whatever the software stream is worth today
 *   ceiling  highest price at which the battery still pays the owner back
 *            within `targetYears`, after the software fee
 * If the ceiling is below the floor, no price works for both.
 * installCost is what the owner pays separately to have it wired in; it comes
 * out of what they can afford for the unit.
 */
export function sellEconomics({
  bat, assetRows, price, hwPct, cac, shipping, returnsPct, softFee, softCost, softChurn,
  discount, targetYears, premiumYr = 0, rateGrowth = 0, installCost = 0,
}) {
  const hw = bat.c * (hwPct / 100);
  const keep = 1 - returnsPct / 100;
  const margin = price * keep - hw - cac - shipping;
  // No fee, no subscribers, so no cost to serve them.
  const perYr = softFee > 0 ? (softFee - softCost) * 12 : 0;
  const flows = [margin, ...assetRows.map((r) => perYr * Math.pow(1 - softChurn / 100, r.y))];
  const firmNPV = npv(discount / 100, flows);
  const softNPV = firmNPV - margin;

  const ownerFees = premiumYr + softFee * 12;
  const inTarget = assetRows.slice(0, targetYears).map((r) => (r.y === targetYears ? { ...r, replaced: false } : r));
  const ceiling = Math.max(0, ownerCashFlow({ assetRows: inTarget, price: 0, premiumYr: ownerFees, rateGrowth }).breakEvenPrice - installCost);
  const floor = Math.max(0, (hw + cac + shipping - softNPV) / keep);
  return {
    hw, returns: price * (returnsPct / 100), margin, softNPV, flows, firmNPV,
    floor, ceiling, works: ceiling >= floor,
    owner: ownerCashFlow({ assetRows, price: price + installCost, premiumYr: ownerFees, rateGrowth }),
  };
}

// --- fleet: cohort ramp, peak funding, aggregation ------------------------

/**
 * Deploys `perMonth` units each month for `rampMonths`, then holds.
 * Returns the monthly cash curve, peak funding requirement, and fleet IRR.
 */
export function fleetEconomics({ unitOpFlows, perMonth, rampMonths, horizonYears, discount, recoveryRate, churn, hw, refurb, deliverableKw, dispatchSuccess, minAggKw }) {
  const months = horizonYears * 12;
  const monthly = Array(months + 1).fill(0);
  // spread each unit-year flow evenly across its 12 months
  const unitMonthly = [unitOpFlows[0]];
  for (let y = 1; y < unitOpFlows.length; y++) for (let k = 0; k < 12; k++) unitMonthly.push(unitOpFlows[y] / 12);

  let deployed = 0;
  for (let m = 0; m <= months; m++) {
    const cohort = m < rampMonths ? perMonth : 0;
    if (cohort) deployed += cohort;
    for (let t = 0; t <= m; t++) {
      const size = t < rampMonths ? perMonth : 0;
      if (!size) continue;
      const age = m - t;
      if (age < unitMonthly.length) monthly[m] += size * unitMonthly[age];
    }
  }

  // Churned units return hardware worth (residual - refurb). Churn is taken
  // from the units still in the field, not everything ever deployed --
  // counting churn off the gross fleet would "recover" units that already
  // left in earlier years, and over a 10-year horizon credits back far more
  // hardware than the per-unit flows ever lost. unitOpFlows already apply
  // survival from year 1, so recovery starts in month 1 to match.
  const keepMonthly = Math.pow(1 - churn / 100, 1 / 12);
  for (let m = 1; m <= months; m++) {
    let inField = 0;
    for (let t = 0; t < Math.min(rampMonths, m); t++) inField += perMonth * Math.pow(keepMonthly, m - 1 - t);
    const churnedThisMonth = inField * (1 - keepMonthly);
    const residual = hw * Math.max(0, 1 - 0.08 * Math.floor(m / 12));
    // Never book a negative "recovery": a unit worth less than its refurb
    // cost is simply not recovered.
    monthly[m] += churnedThisMonth * (recoveryRate / 100) * Math.max(0, residual - refurb);
  }

  const cum = [];
  let c = 0;
  monthly.forEach((v) => { c += v; cum.push(c); });
  const peakFunding = -Math.min(0, ...cum);

  const yearly = [];
  for (let y = 0; y <= horizonYears; y++) {
    let s = 0;
    for (let m = y === 0 ? 0 : (y - 1) * 12 + 1; m <= y * 12; m++) s += monthly[m] || 0;
    yearly.push(y === 0 ? monthly[0] : s);
  }

  // Capacity is what's still in the field at the end of the ramp -- the most
  // the fleet ever has -- not the gross count ever shipped, which includes
  // units that churned out along the way.
  let inFieldAtRampEnd = 0;
  for (let t = 0; t < rampMonths; t++) inFieldAtRampEnd += perMonth * Math.pow(keepMonthly, rampMonths - 1 - t);
  const fleetKw = inFieldAtRampEnd * deliverableKw * dispatchSuccess;
  return {
    monthly, cum, peakFunding, yearly, deployed, inField: Math.round(inFieldAtRampEnd),
    fleetNPV: npv(discount / 100, yearly),
    fleetIRR: irr(yearly),
    fleetKw,
    meetsAggMin: fleetKw >= minAggKw,
    unitsForAggMin: deliverableKw > 0 ? Math.ceil(minAggKw / (deliverableKw * dispatchSuccess)) : Infinity,
  };
}

// --- battery selection -----------------------------------------------------

/**
 * Ranks every battery on discounted net value to whoever pays for the hardware.
 *
 * Without `opTerms` that is the owner: full price, all the savings. With
 * `opTerms` it is a company running the configured offer, which is a different
 * objective and often a different winner.
 */
export function rankBatteries({ plan, batteries, counts, sq, applianceOverrides, years, preserve, eventDays, discount, hwPct = 100, drFn, opTerms, priceOf = (b) => b.c, premiumYr = plan.fixed * 12, rateGrowth = 0, cppOn = false, cppEvents = null, dispatchSuccess = 1, monthlyActual = null, monthlyActualByTier = null, sys = DEFAULT_SYS }) {
  const rows = batteries.map((bat) => {
    const proj = projectAsset({
      plan, bat, counts, sq, applianceOverrides, years, preserve, eventDays,
      drFn: drFn ? (a, capFrac) => drFn(bat, a, capFrac) : null,
      // Full retail: operatorEconomics applies hwPct to replaceCost itself, and
      // ownerCashFlow prices replacements on its own.
      hwCostFn: () => bat.c,
      cppOn, cppEvents, dispatchSuccess, monthlyActual, monthlyActualByTier, sys,
    });
    const cost = opTerms ? bat.c * (hwPct / 100) : priceOf(bat);
    const arb1 = annualArbitrage({ plan, bat, counts, sq, applianceOverrides, preserve, eventDays, cppOn, cppEvents, dispatchSuccess, monthlyActual, monthlyActualByTier, sys });

    let flows, yr1;
    if (opTerms) {
      // Same cash flows as the configured offer on Operator Economics -- the
      // operator only ever captures a subscription fee or a split of
      // savings, never the full arbitrage + DR value outright. Reusing
      // operatorEconomics directly guarantees this never drifts from what
      // that tab shows for the currently selected unit.
      const deemedSpreadC = Math.round((arb1.usd / Math.max(1, arb1.kwh)) * 100);
      const op = operatorEconomics({
        assetRows: proj, bat, hwPct, cac: opTerms.cac, svcMo: opTerms.svcMo, churn: opTerms.churn,
        bizModel: opTerms.bizModel, subFee: opTerms.subFee, splitPct: opTerms.splitPct, upfront: opTerms.upfront,
        planFixed: premiumYr / 12, discount, deemedSpreadC,
      });
      flows = op.opFlows;
      yr1 = flows[1] ?? 0;
    } else {
      flows = ownerCashFlow({ assetRows: proj, price: cost, premiumYr, rateGrowth }).flows;
      yr1 = arb1.usd - premiumYr;
    }

    return {
      bat, cost,
      npv: npv(discount / 100, flows),
      irr: irr(flows),
      payback: paybackYear(flows),
      yr1,
      cyclesYr: arb1.cycles,
      eolYear: proj.findIndex((r) => r.replaced) + 1 || null,
      binding: arb1.bindingConstraint,
      blockedCount: arb1.blocked.length,
      lifetime: flows.reduce((a, b) => a + b, 0),
    };
  });
  rows.sort((a, b) => b.npv - a.npv);
  return rows;
}

/**
 * The same home and battery on every rate plan, best first. Monthly totals
 * only: usage entered by rate period belongs to one plan's hours. Plan fees
 * are charged to the battery except on `currentPlanId`, the one already held.
 */
export function comparePlans({ plans, bat, counts, sq, applianceOverrides, years, price, rateGrowth = 0, cppOn = false, currentPlanId = null, monthlyActual = null, sys = DEFAULT_SYS }) {
  return plans.map((plan) => {
    const premiumYr = plan.id === currentPlanId ? 0 : plan.fixed * 12;
    const assetRows = projectAsset({
      plan, bat, counts, sq, applianceOverrides, years, preserve: 0, eventDays: 0,
      cppOn: cppOn && !!plan.cpp, monthlyActual, sys,
    });
    const cf = ownerCashFlow({ assetRows, price, premiumYr, rateGrowth });
    return { plan, saved: assetRows[0].arbUSD - premiumYr, payback: cf.payback, net: cf.net, breakEvenPrice: cf.breakEvenPrice };
  }).sort((a, b) => b.saved - a.saved);
}
