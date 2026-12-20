// Every library rate crossed with every battery, for the home in Calculator.
// The physics (what each pair saves over ten years) is slow and only changes
// with the home; a deal's terms are cheap to re-apply, so sliders stay live.

import { useEffect, useMemo, useState } from "react";
import { PLANS } from "./tariffs.js";
import { projectAsset } from "./model.js";
import { LIFE } from "./useDashboard.js";
import { fm, SectionTitle } from "./ui.jsx";

const cache = new Map();

/**
 * @param args  annualArbitrage inputs as they stand for the selected rate
 * @param drFor demand-response revenue for (bat, arb, capFrac, plan), if any
 * @returns { pairs: [{ plan, bat, assetRows }], done } — `pairs` fills in as it goes
 */
export function useDealScan({ m, args, cppWanted, drFor, drKey = "" }) {
  const { plan, batteries, monthlyTotals } = m;
  // The selected rate matters only where its own settings do: custom prices,
  // usage entered by its periods, or a non-default number of event days.
  const ownSettings = plan.custom || args.monthlyActualByTier || args.cppEvents != null;
  const key = JSON.stringify([
    args.counts, args.sq, args.applianceOverrides, args.sys, args.dispatchSuccess, monthlyTotals, cppWanted, drKey,
    batteries.length > 15 ? batteries.at(-1) : null,
    ownSettings ? [plan, args.monthlyActualByTier, args.cppEvents] : null,
  ]);
  const [result, setResult] = useState(() => ({ key, pairs: cache.get(key) ?? [], done: cache.has(key) }));

  useEffect(() => {
    if (cache.has(key)) { setResult({ key, pairs: cache.get(key), done: true }); return; }
    const plans = PLANS.filter((p) => !p.custom || p.id === plan.id).map((p) => (p.id === plan.id ? plan : p));
    let pairs = [], i = 0, timer;
    // One rate per tick, so the page stays responsive.
    const step = () => {
      const p = plans[i++];
      const own = p.id === plan.id;
      pairs = pairs.concat(batteries.map((bat) => ({
        plan: p, bat,
        assetRows: projectAsset({
          ...args, plan: p, bat, years: LIFE,
          cppOn: cppWanted && !!p.cpp, cppEvents: own ? args.cppEvents : null,
          monthlyActual: own ? args.monthlyActual : monthlyTotals, monthlyActualByTier: own ? args.monthlyActualByTier : null,
          drFn: drFor ? (a, capFrac) => drFor(bat, a, capFrac, p).total : null,
          hwCostFn: () => bat.c,
        }),
      })));
      const done = i >= plans.length;
      if (done) { cache.set(key, pairs); if (cache.size > 6) cache.delete(cache.keys().next().value); }
      setResult({ key, pairs, done });
      if (!done) timer = setTimeout(step, 0);
    };
    // Short pause first: dragging a slider in Calculator shouldn't queue scans.
    timer = setTimeout(step, 60);
    return () => clearTimeout(timer);
  }, [key]);

  return result.key === key ? result : { pairs: [], done: false };
}

/**
 * Best battery on each rate.
 * @param judge (pair) => { works, score, cells: node[] } — cells match `head`
 */
export function DealTable({ m, scan, judge, title, head, describe }) {
  const [all, setAll] = useState(false);
  const { rows, working, total, byRate } = useMemo(() => {
    const judged = scan.pairs.map((p) => ({ ...p, ...judge(p) }));
    const best = new Map();
    for (const j of judged) {
      const b = best.get(j.plan.id);
      if (!b || (j.works && !b.works) || (j.works === b.works && j.score > b.score)) best.set(j.plan.id, j);
    }
    const rows = [...best.values()].sort((a, b) => b.works - a.works || b.score - a.score);
    const ok = judged.filter((j) => j.works);
    return { rows, working: ok, total: judged.length, byRate: rows.filter((r) => r.works).length };
  }, [scan.pairs, judge]);

  const shown = all ? rows : rows.slice(0, Math.max(5, Math.min(10, byRate)));
  const needEv = working.filter((w) => w.plan.ev).length;
  return (
    <section className="mb-9">
      <SectionTitle aside={!scan.done && <span role="status" className="text-xs text-zinc-500">Checking every rate…</span>}>{title}</SectionTitle>
      {scan.done && (
        <p className="text-sm text-zinc-600 leading-relaxed mb-3">
          <strong className="font-semibold text-zinc-900">{working.length} of {total}</strong> rate-and-battery pairs {describe}
          {working.length > 0 && `, across ${byRate} ${byRate === 1 ? "rate" : "rates"}`}.
          {needEv > 0 && m.evLoad === 0 && ` ${needEv === working.length ? (working.length === 1 ? "It's" : "All of them are") : `${needEv} are`} on rates that require an EV, and this home has none.`}
        </p>
      )}
      <div className="panel overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-[13px] text-zinc-500"><tr>
            <th className="py-2 px-3 text-left font-medium">Rate</th>
            <th className="py-2 px-3 text-left font-medium">Best battery for it</th>
            {head.map((h) => <th key={h} className="py-2 px-3 text-right font-medium whitespace-nowrap">{h}</th>)}
          </tr></thead>
          <tbody>
            {shown.map((r) => {
              const on = r.plan.id === m.plan.id && r.bat.id === m.bat.id;
              return (
                <tr key={r.plan.id} className={`border-t border-zinc-100 ${on ? "bg-blue-50" : "hover:bg-zinc-50"}`}>
                  <td className="py-2 px-3 min-w-[130px]">
                    <button type="button" onClick={() => { if (r.plan.id !== m.plan.id) m.choosePlan(r.plan.id); m.setBatId(r.bat.id); }}
                      className="text-left font-medium text-zinc-900 hover:text-blue-700 hover:underline underline-offset-2">{r.plan.n}</button>
                    <span className="block text-xs text-zinc-500">{r.plan.st}{r.plan.ev && <span className="text-amber-800">, EV required</span>}</span>
                  </td>
                  <td className="py-2 px-3 min-w-[150px] text-zinc-700">{r.bat.n}<span className="block text-xs text-zinc-500">{r.bat.kw} kWh, {fm(r.bat.c)} list</span></td>
                  {r.cells.map((c, i) => <td key={i} className="py-2 px-3 text-right whitespace-nowrap">{c}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > shown.length || all ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 text-[13px] font-medium text-blue-700 hover:text-blue-900">{all ? "Show fewer" : `Show all ${rows.length} rates`}</button>
      ) : null}
      <p className="text-xs text-zinc-500 mt-2">Your home and connection type, with these assumptions, on every rate. Choose one to load it.</p>
    </section>
  );
}
