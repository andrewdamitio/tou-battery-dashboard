// All inputs and everything computed from them. Tabs receive the returned
// object and render it; none of them hold model state of their own (except
// Retail Choice, whose supplier assumptions are used nowhere else).

import { useState, useMemo, useEffect, useCallback } from "react";
import { PLANS, BATTERIES, APPLIANCE_CATS, MONTHS, DR_PROGRAMS } from "./tariffs.js";
import {
  annualArbitrage, drRevenue, projectAsset, operatorEconomics, fleetEconomics,
  billComparison, rankBatteries, loadShapeForMonth, ratePeriodsForMonth, dayCounts,
  ownerCashFlow, marginalValues, breakEvenTargets, sellEconomics, DEFAULT_SYS,
} from "./model.js";

export const LIFE = 10;
export const EV_CAT = APPLIANCE_CATS.findIndex((c) => c.t === "EV charging");

// The battery always shaves every peak day — it never idles to protect a Peak
// Time Rebates / ELRP baseline. A battery that only pencils out by sitting idle
// isn't worth buying, so that strategy isn't modeled.
const PRESERVE = 0;

const CUSTOM_BAT = { id: "cusb", n: "Custom battery", kw: 2, c: 1000, pw: 2, sg: 4, ck: 1, vo: 120, ct: "c", chem: "LFP", cyc: 3500, custom: true };
const CUSTOM_PLAN = {
  rPeakS: 30, rOffS: 10, rPeakW: 25, rOffW: 10, peakStart: 16, peakEnd: 21, fixed: 0, weekdayOnly: false,
  cppOn: false, cppName: "Custom CPP", cppAdder: 50, cppEvMin: 1, cppEvMax: 18, cppEvDefault: 12,
};

// The owner's setup survives a reload, so twelve months of bill data only get
// typed once. Stays in this browser.
const STORE = "tou-battery:v1:";
function useStored(key, init) {
  const [v, setV] = useState(() => {
    try {
      const raw = window.localStorage.getItem(STORE + key);
      if (raw == null) return init;
      const saved = JSON.parse(raw);
      const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
      return isObj(init) && isObj(saved) ? { ...init, ...saved } : saved;
    } catch { return init; }
  });
  useEffect(() => {
    try { window.localStorage.setItem(STORE + key, JSON.stringify(v)); } catch { /* private mode: just don't persist */ }
  }, [key, v]);
  return [v, setV];
}
export function resetSetup() {
  try {
    Object.keys(window.localStorage).filter((k) => k.startsWith(STORE)).forEach((k) => window.localStorage.removeItem(k));
  } catch { /* nothing stored */ }
  window.location.reload();
}

function buildCustomPlan(p, custom) {
  const peak = [];
  // Peak end can be earlier than peak start -- an overnight window like
  // 22 to 2 -- in which case it wraps past midnight instead of being empty.
  if (custom.peakStart !== custom.peakEnd) {
    for (let h = custom.peakStart; h !== custom.peakEnd; h = (h + 1) % 24) peak.push(h);
  }
  return {
    ...p,
    weekdayOnly: custom.weekdayOnly,
    fixed: custom.fixed,
    s: { ...p.s, peak, rPeak: custom.rPeakS, rOff: custom.rOffS, partial: null, superOff: null },
    w: { ...p.w, peak, rPeak: custom.rPeakW, rOff: custom.rOffW, partial: null, superOff: null },
    phLabel: `${custom.peakStart}:00–${custom.peakEnd}:00 ${custom.weekdayOnly ? "weekdays" : "daily"}`,
    cpp: custom.cppOn ? {
      n: custom.cppName || "Custom CPP", adder: custom.cppAdder,
      ev: custom.cppEvDefault, mn: custom.cppEvMin, mx: custom.cppEvMax, src: "user-defined",
    } : undefined,
  };
}

export function useDashboard() {
  // --- rate
  const [planId, setPlanId] = useStored("plan", "sdr");
  const [custom, setCustom] = useStored("customPlan", CUSTOM_PLAN);
  const [onPlan, setOnPlan] = useStored("onPlan", false);
  const [custCppOn, setCustCppOn] = useStored("cppOn", true);
  const [custCppEvents, setCustCppEvents] = useStored("cppEvents", null);
  const [rateGrowth, setRateGrowth] = useStored("rateGrowth", 0);

  // --- home
  const [sq, setSq] = useStored("sq", 1600);
  const [counts, setCounts] = useStored("counts", {});
  const [evTimer, setEvTimer] = useStored("evTimer", false);
  const [loadInputMode, setLoadInputMode] = useStored("loadMode", "appliances");
  const [calibMode, setCalibMode] = useStored("calibMode", "total");
  const [monthlyActual, setMonthlyActual] = useStored("monthlyActual", {});
  const [monthlyActualByTier, setMonthlyActualByTier] = useStored("monthlyByTier", {});

  // --- battery
  const [batId, setBatId] = useStored("bat", "al");
  const [customBat, setCustomBat] = useStored("customBat", CUSTOM_BAT);
  const [prices, setPrices] = useStored("prices", {});
  const [sys, setSys] = useStored("run", DEFAULT_SYS);

  // --- DR inputs (the operator's fleet program, independent of the owner's)
  const [dispatchSuccess, setDispatchSuccess] = useState(95);
  const [drEnabled, setDrEnabled] = useState({ cpp: true, elrp: false, ptr: false, cpk: false, whl: false });
  const [drOverrides, setDrOverrides] = useState({ cpk: 40, whl: 0 });
  const [cppEvents, setCppEvents] = useState(null);

  // --- operator inputs
  const [hwPct, setHwPct] = useState(55);
  const [cac, setCac] = useState(150);
  const [svcMo, setSvcMo] = useState(3);
  const [churn, setChurn] = useState(8);
  const [bizModel, setBizModel] = useState("split");
  const [subFee, setSubFee] = useState(15);
  const [splitPct, setSplitPct] = useState(65);
  const [upfront, setUpfront] = useState(0);
  const [discount, setDiscount] = useState(12);

  // --- selling-to-owners inputs (hardware cost and discount rate are shared
  // with the operator: same firm, same supplier, same cost of money)
  const [salePrices, setSalePrices] = useState({});
  const [saleCac, setSaleCac] = useState(100);
  const [shipping, setShipping] = useState(60);
  const [returnsPct, setReturnsPct] = useState(8);
  const [softFee, setSoftFee] = useState(0);
  const [softCost, setSoftCost] = useState(1);
  const [softChurn, setSoftChurn] = useState(20);
  const [targetYears, setTargetYears] = useState(10);

  // --- fleet inputs
  const [perMonth, setPerMonth] = useState(100);
  const [rampMonths, setRampMonths] = useState(24);
  const [recoveryRate, setRecoveryRate] = useState(60);
  const [refurb, setRefurb] = useState(120);
  const [minAggKw, setMinAggKw] = useState(100);

  const plan = useMemo(() => {
    const p = PLANS.find((x) => x.id === planId) ?? PLANS[1];
    return p.custom ? buildCustomPlan(p, custom) : p;
  }, [planId, custom]);

  const batteries = useMemo(() => (batId === customBat.id ? [...BATTERIES, customBat] : BATTERIES), [batId, customBat]);
  const bat = useMemo(() => batteries.find((b) => b.id === batId) ?? BATTERIES[0], [batteries, batId]);
  const priceOf = useCallback((b) => prices[b.id] ?? b.c, [prices]);
  const price = priceOf(bat);
  const evLoad = (counts.e1 || 0) + (counts.e2 || 0);

  // Usage entered by rate period is matched to this plan's periods by position,
  // so it means nothing under another plan's hours. Drop it on every switch.
  // Monthly totals don't depend on the plan and are kept.
  const choosePlan = (id) => { setPlanId(id); setMonthlyActualByTier({}); };

  // An events/yr value set under one plan's range can land outside another's.
  // Reclamp whenever the range changes, so a stale value never overstates
  // savings.
  useEffect(() => {
    if (!plan.cpp) return;
    const { mn, mx } = plan.cpp;
    const clamp = (v) => (v == null ? v : Math.min(mx, Math.max(mn, v)));
    setCppEvents(clamp);
    setCustCppEvents(clamp);
  }, [plan.cpp?.mn, plan.cpp?.mx]);

  // Charging schedule, not charger size, decides whether an EV is worth anything
  // to a battery. A timer that already charges off-peak leaves nothing to shift.
  const applianceOverrides = useMemo(() => (
    evTimer ? { e1: { prof: "overnight" }, e2: { prof: "overnight" } }
            : { e1: { prof: "evArriveL1" }, e2: { prof: "evNoTimer" } }
  ), [evTimer]);

  // What the appliance list alone implies, in total and by rate period. Shown
  // as placeholders next to the bill-calibration fields.
  const ratePeriods = useMemo(() => MONTHS.map((_, m) => ratePeriodsForMonth(plan, m)), [plan]);
  const impliedTierKwh = useMemo(() => MONTHS.map((_, m) => {
    const ls = loadShapeForMonth({ counts, sq, month: m, plan, bat, applianceOverrides, sys });
    return ratePeriods[m].map((tier) => tier.hours.reduce((s, h) => s + ls.total[h], 0) * dayCounts(m).total);
  }), [counts, sq, plan, bat, applianceOverrides, ratePeriods, sys]);
  const impliedMonthlyKwh = useMemo(() => impliedTierKwh.map((t) => t.reduce((a, b) => a + b, 0)), [impliedTierKwh]);

  // Only the active calibration mode drives the model -- switching modes
  // doesn't erase what was typed in the other one.
  const calibrating = loadInputMode === "calibrate";
  const activeMonthly = calibrating && calibMode === "total" ? monthlyActual : null;
  const activeByTier = calibrating && calibMode === "periods" ? monthlyActualByTier : null;

  // Retail Choice and the all-plans comparison have no use for one plan's rate
  // periods. Collapse per-period entries to a monthly total, backfilling any
  // untouched period with its estimate, so the calibration still reaches them.
  const monthlyTotals = useMemo(() => {
    if (!calibrating) return null;
    if (calibMode === "total") return monthlyActual;
    const out = {};
    for (let m = 0; m < 12; m++) {
      const entered = monthlyActualByTier[m];
      if (!entered) continue;
      out[m] = ratePeriods[m].reduce((s, _, ti) => s + (entered[ti] ?? impliedTierKwh[m][ti]), 0);
    }
    return Object.keys(out).length ? out : null;
  }, [calibrating, calibMode, monthlyActual, monthlyActualByTier, ratePeriods, impliedTierKwh]);

  // -------------------------------------------------------------------------
  // OWNER: buys one unit, keeps every dollar saved
  // -------------------------------------------------------------------------
  // CPP avoidance is part of the owner's own bill, so it counts as savings. No
  // fleet here, so no dispatch-failure haircut, and no baseline-paid programs:
  // those need an aggregator.
  const custCppActive = !!(custCppOn && plan.cpp);
  const base = useMemo(() => ({
    plan, bat, counts, sq, applianceOverrides, sys, preserve: PRESERVE,
    monthlyActual: activeMonthly, monthlyActualByTier: activeByTier,
  }), [plan, bat, counts, sq, applianceOverrides, sys, activeMonthly, activeByTier]);
  const custArgs = useMemo(() => ({
    ...base, eventDays: 0, cppOn: custCppActive, cppEvents: custCppEvents, dispatchSuccess: 1,
  }), [base, custCppActive, custCppEvents]);

  const custArb = useMemo(() => annualArbitrage(custArgs), [custArgs]);
  const custAssetRows = useMemo(() => projectAsset({ ...custArgs, years: LIFE }), [custArgs]);
  const marginals = useMemo(() => marginalValues(custArgs), [custArgs]);
  // The plan's monthly fee is a cost of the battery only if the household is
  // moving onto this rate to use it.
  const premiumYr = onPlan ? 0 : plan.fixed * 12;
  const owner = useMemo(
    () => ownerCashFlow({ assetRows: custAssetRows, price, premiumYr, rateGrowth: rateGrowth / 100 }),
    [custAssetRows, price, premiumYr, rateGrowth]
  );
  // The same setup under each connection, so the choice shows its price.
  const savingsByReach = useMemo(() => Object.fromEntries(["outlet", "home"].map((reach) => [
    reach, annualArbitrage({ ...custArgs, sys: { ...custArgs.sys, reach } }).usd - premiumYr,
  ])), [custArgs, premiumYr]);
  // Every battery in this setup, by what the owner has after LIFE years.
  const rankForOwner = useCallback(() => rankBatteries({
    ...custArgs, batteries, years: LIFE, discount: 0, priceOf, premiumYr, rateGrowth: rateGrowth / 100,
  }), [custArgs, batteries, priceOf, premiumYr, rateGrowth]);
  // Everything a ranking depends on except the battery itself, so a "best"
  // result can tell when it has gone out of date.
  const setupKey = useMemo(() => JSON.stringify([
    plan, counts, sq, applianceOverrides, sys, activeMonthly, activeByTier, custCppActive, custCppEvents, prices, premiumYr, rateGrowth,
  ]), [plan, counts, sq, applianceOverrides, sys, activeMonthly, activeByTier, custCppActive, custCppEvents, prices, premiumYr, rateGrowth]);
  const bills = useMemo(() => billComparison({ ...base, arb: custArb }), [base, custArb]);

  // -------------------------------------------------------------------------
  // OPERATOR: a company owns the units. Shares the rate, home, and battery
  // above; everything else is its own.
  // -------------------------------------------------------------------------
  const opCppActive = !!(drEnabled.cpp && plan.cpp);
  const eligible = useCallback(
    (p) => (!p.st || p.st.includes(plan.st)) && (p.basis !== "avoidance" || !!plan.cpp),
    [plan.st, plan.cpp]
  );
  const eventDays = useMemo(
    () => DR_PROGRAMS.reduce((e, p) => (drEnabled[p.id] && p.basis === "baseline" && eligible(p) ? Math.max(e, p.events) : e), 0),
    [drEnabled, eligible]
  );
  const anyDrActive = useMemo(() => DR_PROGRAMS.some((p) => drEnabled[p.id] && eligible(p)), [drEnabled, eligible]);

  const opArgs = useMemo(() => ({
    ...base, eventDays, cppOn: opCppActive, cppEvents, dispatchSuccess: dispatchSuccess / 100,
  }), [base, eventDays, opCppActive, cppEvents, dispatchSuccess]);
  const drFor = useCallback((b, arb, capFrac = 1, onRate = plan) => drRevenue({
    plan: onRate, bat: b, arb, enabled: drEnabled, preserve: PRESERVE, dispatchSuccess: dispatchSuccess / 100,
    overrides: drOverrides, programs: DR_PROGRAMS, capFrac, sys,
  }), [plan, drEnabled, dispatchSuccess, drOverrides, sys]);

  const opArb = useMemo(() => annualArbitrage(opArgs), [opArgs]);
  const dr = useMemo(() => drFor(bat, opArb), [drFor, bat, opArb]);
  const opAssetRows = useMemo(() => projectAsset({
    ...opArgs, years: LIFE, drFn: (a, capFrac) => drFor(bat, a, capFrac).total, hwCostFn: () => bat.c,
  }), [opArgs, drFor, bat]);

  // Deemed billing rate: the whole-year average value per kWh released,
  // rounded to a cent. Not a dial, since there's no honest reason to move it.
  const effDeemed = Math.round((opArb.usd / Math.max(1, opArb.kwh)) * 100);

  const offerTerms = useMemo(
    () => ({ hwPct, cac, svcMo, churn, bizModel, subFee, splitPct, upfront, discount }),
    [hwPct, cac, svcMo, churn, bizModel, subFee, splitPct, upfront, discount]
  );
  const opDeal = useMemo(
    () => ({ ...offerTerms, assetRows: opAssetRows, bat, planFixed: premiumYr / 12, deemedSpreadC: effDeemed }),
    [offerTerms, opAssetRows, bat, premiumYr, effDeemed]
  );
  const op = useMemo(() => operatorEconomics(opDeal), [opDeal]);
  const targets = useMemo(() => breakEvenTargets(opDeal), [opDeal]);

  const deliverableKw = useMemo(() => Math.max(0, ...(opArb.months[6]?.dischargeShape ?? [0])), [opArb]);
  const fleet = useMemo(() => fleetEconomics({
    unitOpFlows: op.opFlows, perMonth, rampMonths, horizonYears: LIFE, discount,
    recoveryRate, churn, hw: op.hw, refurb, deliverableKw, dispatchSuccess: dispatchSuccess / 100, minAggKw,
  }), [op.opFlows, perMonth, rampMonths, discount, recoveryRate, churn, op.hw, refurb, deliverableKw, dispatchSuccess, minAggKw]);

  // Operator (volume price, full DR stack) and homeowner (retail, own CPP
  // choice) ranked side by side, so a disagreement between them is visible.
  const rankForOperator = () => {
    const shared = { batteries, years: LIFE, discount, premiumYr };
    const hoById = Object.fromEntries(rankBatteries({ ...custArgs, ...shared }).map((r) => [r.bat.id, r]));
    return rankBatteries({
      ...opArgs, ...shared, hwPct, drFn: (b, a, capFrac) => drFor(b, a, capFrac).total,
      opTerms: { cac, svcMo, churn, bizModel, subFee, splitPct, upfront },
    }).map((r) => {
      const ho = hoById[r.bat.id];
      return {
        bat: r.bat, eolYear: r.eolYear, binding: r.binding,
        opCost: r.cost, opNpv: r.npv, opPayback: r.payback, hoNpv: ho.npv, hoPayback: ho.payback,
      };
    });
  };

  // -------------------------------------------------------------------------
  // SELLER: a company sells the unit; the owner keeps the savings
  // -------------------------------------------------------------------------
  const salePrice = salePrices[bat.id] ?? price;
  const setSalePrice = (v) => setSalePrices((p) => ({ ...p, [bat.id]: v }));
  const saleTerms = useMemo(() => ({
    hwPct, cac: saleCac, shipping, returnsPct, softFee, softCost, softChurn, discount, targetYears, rateGrowth: rateGrowth / 100,
  }), [hwPct, saleCac, shipping, returnsPct, softFee, softCost, softChurn, discount, targetYears, rateGrowth]);
  const sale = useMemo(
    () => sellEconomics({ ...saleTerms, bat, assetRows: custAssetRows, price: salePrice, premiumYr }),
    [saleTerms, bat, custAssetRows, salePrice, premiumYr]
  );

  return {
    // rate
    plan, planId, choosePlan, custom, setCustom, onPlan, setOnPlan, custCppOn, setCustCppOn,
    custCppEvents, setCustCppEvents, rateGrowth, setRateGrowth, premiumYr, custCppActive,
    // home
    sq, setSq, counts, setCounts, evTimer, setEvTimer, evLoad, loadInputMode, setLoadInputMode,
    calibMode, setCalibMode, monthlyActual, setMonthlyActual, monthlyActualByTier, setMonthlyActualByTier,
    ratePeriods, impliedTierKwh, impliedMonthlyKwh, monthlyTotals, applianceOverrides,
    // battery
    bat, batId, setBatId, batteries, customBat, setCustomBat, price, prices, setPrices, priceOf, sys, setSys,
    // owner results
    custArgs, custArb, custAssetRows, marginals, owner, savingsByReach, bills, rankForOwner, setupKey,
    // operator inputs and results
    dispatchSuccess, setDispatchSuccess, drEnabled, setDrEnabled, drOverrides, setDrOverrides, cppEvents, setCppEvents,
    hwPct, setHwPct, cac, setCac, svcMo, setSvcMo, churn, setChurn, bizModel, setBizModel, subFee, setSubFee,
    splitPct, setSplitPct, upfront, setUpfront, discount, setDiscount,
    eligible, eventDays, anyDrActive, opArb, dr, opAssetRows, op, targets, offerTerms, opArgs, drFor, rankForOperator,
    // seller
    salePrice, setSalePrice, saleCac, setSaleCac, shipping, setShipping, returnsPct, setReturnsPct,
    softFee, setSoftFee, softCost, setSoftCost, softChurn, setSoftChurn, targetYears, setTargetYears, saleTerms, sale,
    // fleet
    perMonth, setPerMonth, rampMonths, setRampMonths, recoveryRate, setRecoveryRate, refurb, setRefurb,
    minAggKw, setMinAggKw, deliverableKw, fleet,
  };
}
