// ---------------------------------------------------------------------------
// pathways.js — where a battery distributor can make money, and how. Pure.
//
// A market is a state. In each one, every library rate is crossed with every
// battery and every customer segment (a home type). The slow part, what each
// pair saves over ten years, is computed once (scanPairs, run in a worker).
// Each business model then judges those savings under its own terms, which is
// cheap enough to redo on every slider move:
//
//   sell     sell the unit; the owner keeps the savings. Works when a price
//            exists that covers the seller's costs and pays the buyer back
//            within the payback they'll accept.
//   operate  own the unit in the home and bill a share of the savings or a
//            flat fee. Works when it clears the hurdle rate and the household
//            still comes out ahead in year 1.
//   supply   be the household's electricity supplier, in retail-choice
//            states only; the battery cuts the supplier's cost to serve.
//            Works when a customer earns back their sign-up cost.
// ---------------------------------------------------------------------------

import { PLANS, STATE_NAMES, DR_PROGRAMS, HARDWIRED_ONLY } from "./tariffs.js";
import { projectAsset, sellEconomics, operatorEconomics, breakEvenTargets, drRevenue, DEFAULT_SYS } from "./model.js";
import { MARKETS, SUPPLIER_DEFAULTS, annualLoadShape, supplierEconomics, supplierBusiness } from "./supply.js";

/** Every state with a library rate or a retail-choice market, A–Z. */
export const MARKET_STATES = [...new Set([...PLANS.filter((p) => !p.custom).map((p) => p.st), ...MARKETS.map((m) => m.state)])]
  .map((st) => ({
    st, n: STATE_NAMES[st] ?? st,
    plans: PLANS.filter((p) => !p.custom && p.st === st),
    supplier: MARKETS.find((m) => m.state === st) ?? null,
    programs: DR_PROGRAMS.filter((p) => p.st?.includes(st)),
    wiredPrograms: HARDWIRED_ONLY.filter((p) => p.st.includes(st)),
  }))
  .sort((a, b) => a.n.localeCompare(b.n));

const pairKey = (planId, homeId, batId) => `${planId}|${homeId}|${batId}`;

/**
 * Ten years of savings for every plan × home × battery. CPP is counted at the
 * owner's full participation; operate() scales it down for missed events.
 * @param onPlan  called after each plan with the pairs so far, for progress
 */
export function scanPairs({ plans, batteries, homes, sys = DEFAULT_SYS, cppOn, years = 10, onPlan }) {
  const pairs = {};
  plans.forEach((plan, i) => {
    for (const home of homes) for (const bat of batteries) {
      pairs[pairKey(plan.id, home.id, bat.id)] = projectAsset({
        plan, bat, counts: home.counts, sq: home.sq, applianceOverrides: home.overrides, monthlyActual: home.monthly ?? null,
        years, preserve: 0, eventDays: 0, cppOn: cppOn && !!plan.cpp, dispatchSuccess: 1, sys, hwCostFn: () => bat.c,
      });
    }
    onPlan?.(i + 1, pairs);
  });
  return pairs;
}

export const getRows = (pairs, plan, home, bat) => pairs[pairKey(plan.id, home.id, bat.id)];

// --- judging --------------------------------------------------------------

/**
 * @param t sale terms: hwPct, cac, shipping, returnsPct, softFee, softCost,
 *          softChurn, discount, targetYears, installCost
 */
export function judgeSell(rows, bat, plan, t, premiumYr) {
  const s = sellEconomics({ ...t, bat, assetRows: rows, price: bat.c, premiumYr, rateGrowth: 0 });
  return { ...s, room: s.ceiling - s.floor, score: s.ceiling - s.floor };
}

/**
 * The operator's view of the same pair. Its fleet misses some CPP events
 * (dispatchSuccess), and it earns whatever third-party programs pay on top.
 * Baseline programs pay nothing to a battery that runs every day, so only
 * the flat estimates for indirect programs remain.
 */
export function judgeOperate(rows, bat, plan, t, premiumYr, dr) {
  const drUSD = drRevenue({
    plan, bat, arb: { peakWindowLoadKwh: 0, peakWindowHours: 1 }, enabled: dr.enabled, preserve: 0,
    dispatchSuccess: dr.dispatchSuccess, overrides: dr.overrides, programs: DR_PROGRAMS,
  }).total;
  const assetRows = rows.map((r) => ({ ...r, arbUSD: r.arbUSD - (r.cppUSD || 0) * (1 - dr.dispatchSuccess), drUSD }));
  const y1 = assetRows[0];
  const args = {
    ...t, assetRows, bat, planFixed: premiumYr / 12,
    deemedSpreadC: Math.round((y1.arbUSD / Math.max(1, y1.kwh)) * 100),
  };
  const o = operatorEconomics(args);
  return { ...o, args, works: o.opNPV > 0 && o.hoYr1 > 0, score: o.opNPV };
}

/** Supplier value for one home and battery, at the market's own defaults. */
export function judgeSupply(market, home, bat, sys, t = SUPPLIER_DEFAULTS) {
  const loadShape = annualLoadShape({ counts: home.counts, sq: home.sq, bat, applianceOverrides: home.overrides, monthlyActual: home.monthly ?? null, sys });
  const econ = supplierEconomics({
    market, loadShape, bat, plcMethod: market.plcDefault, capPrice: market.capPrice, transRate: market.transRate,
    transSupplierBorne: market.transAlloc !== "delivery", forecastHit: t.forecastHit, availability: t.availability,
    socReady: t.socReady, retailRate: market.retailRate, ancillaryAdder: 1.0, scarcityHrs: market.scarcityHrs,
    scarcityPrice: market.scarcityPrice, includeScarcity: true, sys,
  });
  const biz = supplierBusiness({ econ, sharePct: t.sharePct, cac: t.cac, softwareMo: t.softwareMo, churnPct: t.churnPct, years: 10, lagYears: 1, termContract: t.termContract });
  return { econ, biz, works: biz.ltvCac >= 1, score: biz.ltv - t.cac, gated: econ.profileGated };
}

// --- what it would take ---------------------------------------------------

/** The cheapest hardware, as % of list, at which this sale still works. */
export function sellHardwareNeeded(rows, bat, plan, t, premiumYr) {
  const s = judgeSell(rows, bat, plan, t, premiumYr);
  const keep = 1 - t.returnsPct / 100;
  const hw = s.ceiling * keep - t.cac - t.shipping + s.softNPV;
  return (100 * hw) / bat.c;
}

/** Shortest payback buyers would have to accept, in whole years, or null past `max`. */
export function sellPaybackNeeded(rows, bat, plan, t, premiumYr, max = 10) {
  for (let y = 1; y <= max; y++) if (judgeSell(rows, bat, plan, { ...t, targetYears: y }, premiumYr).works) return y;
  return null;
}

// --- one market -----------------------------------------------------------

const best = (list) => list.reduce((a, b) => (b.works && !a.works) || (b.works === a.works && b.score > a.score) ? b : a, list[0]);

/**
 * Every pathway in one state, for the homes and batteries given.
 * @returns per pathway: the best pair, how many plan × home combinations
 *          work, and, if none does, what it would take
 */
export function judgeMarket({ market, pairs, homes, batteries, sellTerms, opTerms, dr, sys, onPlan = () => false, supplyCache }) {
  const sell = [], operate = [];
  for (const plan of market.plans) for (const home of homes) {
    const premiumYr = onPlan(plan) ? 0 : plan.fixed * 12;
    const s = [], o = [];
    for (const bat of batteries) {
      const rows = getRows(pairs, plan, home, bat);
      if (!rows) continue;
      s.push({ plan, home, bat, rows, premiumYr, ...judgeSell(rows, bat, plan, sellTerms, premiumYr) });
      o.push({ plan, home, bat, rows, premiumYr, ...judgeOperate(rows, bat, plan, opTerms, premiumYr, dr) });
    }
    if (s.length) { sell.push(best(s)); operate.push(best(o)); }
  }
  const out = { market };
  if (sell.length) {
    const top = best(sell);
    out.sell = {
      top, combos: sell.length, working: sell.filter((x) => x.works).length,
      hwNeeded: top.works ? null : sellHardwareNeeded(top.rows, top.bat, top.plan, sellTerms, top.premiumYr),
      paybackNeeded: top.works ? null : sellPaybackNeeded(top.rows, top.bat, top.plan, sellTerms, top.premiumYr),
    };
    const otop = best(operate);
    out.operate = {
      top: otop, combos: operate.length, working: operate.filter((x) => x.works).length,
      targets: otop.works ? null : breakEvenTargets(otop.args),
    };
  }
  if (market.supplier) {
    const list = homes.flatMap((home) => batteries.map((bat) => {
      const k = `${market.supplier.id}|${home.id}|${bat.id}`;
      const r = supplyCache?.get(k) ?? judgeSupply(market.supplier, home, bat, sys);
      supplyCache?.set(k, r);
      return { home, bat, ...r };
    }));
    // Best battery per home, then the best home.
    const perHome = homes.map((h) => best(list.filter((x) => x.home.id === h.id)));
    const top = best(perHome);
    out.supply = { top, combos: perHome.length, working: perHome.filter((x) => x.works).length };
  }
  out.works = ["sell", "operate", "supply"].filter((k) => out[k]?.working > 0);
  return out;
}
