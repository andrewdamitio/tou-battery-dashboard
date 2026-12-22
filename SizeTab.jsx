// For a homeowner: what kind and size of battery to buy, given where they live
// and how their home uses power.

import { useMemo, useState } from "react";
import { ComposedChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer, Legend } from "recharts";
import { PLANS, PLANS_BY_STATE, BATTERIES, STATE_NAMES, DR_PROGRAMS, HARDWIRED_ONLY, ALL_APPLIANCES } from "./tariffs.js";
import { sizeSweep, recommendSize, specFor, rankProducts, levelOff, SIZES } from "./sizing.js";
import { HomeSection } from "./SetupPanel.jsx";
import { LIFE } from "./useDashboard.js";
import { useScan } from "./useScan.js";
import {
  fm, fp, payback as paybackText, Metric, Slider, Note, NumberField, Check, SectionTitle, InputGroup, InputsAndResults, PageAnswer,
  DataTable, Chip, Progress, CsvButton, downloadCsv, Segmented, BIND_TEXT, C, AXIS, GRID, TOOLTIP_STYLE, LEGEND, LEGEND_STYLE,
} from "./ui.jsx";

const CUSTOM_ID = PLANS.find((p) => p.custom).id;
const TYPE = {
  outlet: { short: "Plug-in", long: "a plug-in battery", how: "Appliances plug into it; it plugs into the wall. No electrician, nothing to ask the utility." },
  home: { short: "Wired in", long: "a battery wired into your home", how: "Feeds the home's circuits, so it can offset everything, hardwired loads included. Needs an installer and often utility approval." },
};
const kwhText = (k) => `${k} kWh`;
const gapOf = (p) => Math.round(p.s.rPeak - (p.s.superOff ? p.s.rSuperOff : p.s.rOff));

// ---------------------------------------------------------------------------
// Inputs

function MarketSection({ m }) {
  const { plan } = m;
  const st = plan.custom ? "custom" : plan.st;
  const rates = PLANS.filter((p) => !p.custom && p.st === plan.st).sort((a, b) => a.n.localeCompare(b.n));
  const pickState = (v) => {
    if (v === "custom") return m.choosePlan(CUSTOM_ID);
    m.choosePlan(PLANS_BY_STATE.find((s) => s.st === v).plans[0].id);
  };
  return (
    <InputGroup title="Where you live">
      <label className="flex flex-col gap-1">
        <span className="field-label">State</span>
        <select aria-label="State" value={st} onChange={(e) => pickState(e.target.value)} className="w-full field-select">
          {PLANS_BY_STATE.map((s) => <option key={s.st} value={s.st}>{s.n}</option>)}
          <option value="custom">Somewhere else: enter my own rate</option>
        </select>
      </label>
      {plan.custom ? (
        <Note>Using the rate entered under <strong className="font-semibold">Check one battery</strong>: {plan.phLabel}, {plan.s.rPeak}¢ peak and {plan.s.rOff}¢ off-peak in summer.</Note>
      ) : (
        <fieldset className="space-y-1.5">
          <legend className="field-label mb-1">Your utility's time-of-use rates</legend>
          {rates.map((p) => {
            const on = p.id === plan.id;
            return (
              <label key={p.id} className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer ${on ? "border-blue-600 ring-1 ring-blue-600 bg-blue-50/50" : "border-zinc-300 hover:border-zinc-500"}`}>
                <input type="radio" name="size-rate" checked={on} onChange={() => m.choosePlan(p.id)} className="w-4 h-4 mt-0.5 accent-blue-600 shrink-0" />
                <span className="min-w-0 text-[13px] leading-snug">
                  <span className="block text-sm font-medium text-zinc-900">{p.n}</span>
                  <span className="text-zinc-600">{p.phLabel}. Summer gap {gapOf(p)}¢.</span>
                  {p.ev && <span className="block text-amber-800">EV owners only</span>}
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {plan.fixed > 0 && (
        <Check checked={m.onPlan} onChange={m.setOnPlan}>
          I'm already on {plan.n}
          <span className="block text-xs text-zinc-500">If not, its {fm(plan.fixed)}/mo fee is counted against the battery.</span>
        </Check>
      )}
      {plan.cpp && (
        <Check checked={m.custCppOn} onChange={m.setCustCppOn}>
          Enroll in {plan.cpp.n}
          <span className="block text-xs text-zinc-500">Critical peak pricing: {plan.cpp.adder}¢/kWh extra on a few announced days, which a charged battery skips.</span>
        </Check>
      )}
    </InputGroup>
  );
}

function CostSection({ m }) {
  const c = m.sizeCosts;
  const set = (k) => (v) => m.setSizeCosts((p) => ({ ...p, [k]: v }));
  return (
    <InputGroup title="What batteries cost">
      <NumberField label="Price per kWh" value={c.perKwh} onChange={set("perKwh")} step={10} unit="$" />
      <NumberField label="Plus, per unit" value={c.base} onChange={set("base")} step={25} unit="$" />
      <NumberField label="Wiring it in" value={c.install} onChange={set("install")} step={100} unit="$, once" />
      <NumberField label="Rebates you qualify for" value={c.incentive} onChange={set("incentive")} step={100} unit="$" />
      <p className="text-xs text-zinc-500 leading-relaxed">
        The defaults follow the best-value batteries listed here at full price. Wiring in is a placeholder for a transfer
        switch or interconnection kit and an electrician; get a quote.
      </p>
      <details className="text-sm">
        <summary className="text-[13px] font-medium text-blue-700 hover:text-blue-900 w-fit">More</summary>
        <div className="mt-2.5 space-y-3">
          <NumberField label="Rated cycles" value={c.cycles} onChange={set("cycles")} step={500} unit="LFP: 3,000–6,000" />
        </div>
      </details>
    </InputGroup>
  );
}

/** "+ $2,000 to wire in, − $500 incentive" — or "" when the sticker is the whole price. */
function extras(type, costs) {
  const parts = [];
  if (type === "home" && costs.install > 0) parts.push(`+ ${fm(costs.install)} to wire in`);
  if (costs.incentive > 0) parts.push(`− ${fm(costs.incentive)} incentive`);
  return parts.join(", ");
}

function GoalSection({ m }) {
  const reserve = Math.round(m.sys.reserve * 100);
  return (
    <InputGroup title="What you want from it">
      <Slider stack label="Longest payback you'd accept" value={m.sizeTarget} onChange={m.setSizeTarget} min={3} max={LIFE} fmt={(v) => v + " yrs"} />
      <Slider stack label="Kept charged for outages" value={reserve} onChange={(v) => m.setSys((p) => ({ ...p, reserve: v / 100 }))} min={0} max={80} step={5} fmt={(v) => v + "%"}
        hint="Backup you never cycle. It earns nothing, so it raises the size you need." />
    </InputGroup>
  );
}

// ---------------------------------------------------------------------------
// Results

function TypeCards({ m, sweeps, recs, view, setView, rec }) {
  const hardwired = Object.entries(m.counts).filter(([id, q]) => q && !ALL_APPLIANCES.find((a) => a.id === id)?.cord)
    .map(([id]) => ALL_APPLIANCES.find((a) => a.id === id).n);
  return (
    <section className="mb-9">
      <SectionTitle>Plug it in, or wire it in?</SectionTitle>
      <div className="grid sm:grid-cols-2 gap-3">
        {["outlet", "home"].map((t) => {
          const r = recs[t].pick ?? recs[t].best;
          const ok = !!recs[t].pick;
          const reach = Math.round(sweeps[t].at(-1).covered * 100);
          return (
            <button key={t} type="button" onClick={() => setView(t)} aria-pressed={view === t}
              className={`text-left panel p-4 transition-colors ${view === t ? "ring-2 ring-blue-600" : "hover:border-zinc-400"}`}>
              <div className="flex items-start justify-between gap-2 mb-1">
                <span className="text-[15px] font-semibold text-zinc-900">{TYPE[t].short}</span>
                {rec === t ? <Chip kind="yes">Best here</Chip> : ok ? <Chip kind="near">Also pays back</Chip> : <Chip kind="no">Doesn't pay back in {m.sizeTarget} yrs</Chip>}
              </div>
              <p className="text-[13px] text-zinc-600 leading-relaxed mb-3">{TYPE[t].how}</p>
              <div className="grid grid-cols-3 gap-2 text-sm tabular-nums">
                <div><div className="text-xs text-zinc-500">{ok ? "Best size" : "Closest"}</div><div className="font-semibold">{kwhText(r.kwh)}</div></div>
                <div><div className="text-xs text-zinc-500">Sticker price</div><div className="font-semibold">{fm(r.hardware)}</div></div>
                <div><div className="text-xs text-zinc-500">After {LIFE} yrs</div><div className={`font-semibold ${r.net > 0 ? "text-green-700" : "text-red-600"}`}>{fp(r.net)}</div></div>
              </div>
              <p className="text-xs text-zinc-500 mt-2.5">{extras(t, m.sizeCosts) && <>{extras(t, m.sizeCosts)}, so {fm(r.price)} all in. </>}Can reach {reach}% of your peak-hour use.</p>
            </button>
          );
        })}
      </div>
      {hardwired.length > 0 && (
        <p className="text-[13px] text-zinc-600 mt-3 leading-relaxed max-w-[720px]">
          A plug-in battery can't run {hardwired.join(", ")}: {hardwired.length === 1 ? "it's" : "they're"} hardwired. That's most of the
          gap between the two. Never connect an ordinary power station's output to a wall outlet to get around it.
        </p>
      )}
    </section>
  );
}

function SizeChart({ rows, pickKwh, type, costs }) {
  const allIn = !!extras(type, costs);
  const data = rows.map((r) => ({ kwh: r.kwh, Saved: Math.round(r.saved), Price: Math.round(r.price), net: r.net }));
  return (
    <section className="mb-9">
      <SectionTitle>{TYPE[type].short}: what each size saves and costs</SectionTitle>
      <div className="panel p-4">
        <p className="text-sm text-zinc-600 mb-3 leading-relaxed">
          Where the green line is above the gray one, that size earns back its price within {LIFE} years. Savings stop
          growing once the battery can cover all the peak-hour use it reaches; past that, extra kWh only add cost.
        </p>
        <ResponsiveContainer width="100%" height={260}>
          <ComposedChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="kwh" type="number" domain={[0, "dataMax"]} ticks={[0, 2, 4, 6, 8, 10, 12, 14]} {...AXIS} tickFormatter={(v) => v + " kWh"} />
            <YAxis {...AXIS} width={58} tickFormatter={fm} />
            <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(v) => `${v} kWh`} formatter={(v, n) => [fm(v), n === "Saved" ? `Saved over ${LIFE} years` : "Price"]} />
            <Legend wrapperStyle={LEGEND_STYLE} {...LEGEND} formatter={(v) => <span className="text-zinc-600">{v === "Saved" ? `Saved over ${LIFE} years` : "Price, all in"}</span>} />
            {pickKwh != null && <ReferenceLine x={pickKwh} stroke="#14202b" strokeDasharray="4 4" label={{ value: "Recommended", position: "insideTopLeft", fontSize: 11, fill: "#3d4a54" }} />}
            <Line isAnimationActive={false} type="linear" dataKey="Price" stroke={C.grid} strokeWidth={2} dot={{ r: 3, fill: C.grid, stroke: "#fff", strokeWidth: 1.5 }} />
            <Line isAnimationActive={false} type="linear" dataKey="Saved" stroke={C.battery} strokeWidth={2} dot={{ r: 4, fill: C.battery, stroke: "#fff", strokeWidth: 2 }} />
          </ComposedChart>
        </ResponsiveContainer>
        <DataTable head={["Size", "Sticker price", ...(allIn ? ["All in"] : []), `Saved, ${LIFE} yrs`, "Year 1", "Payback", "Net"]}
          rows={rows.map((r) => [kwhText(r.kwh), fm(r.hardware), ...(allIn ? [fm(r.price)] : []), fm(r.saved), fm(r.yr1), paybackText(r.payback, LIFE, r.yr1), fp(r.net)])} />
      </div>
    </section>
  );
}

function Spec({ spec, type, chosen }) {
  const rows = [
    ["Capacity", `${spec.kwh} kWh rated`, `About ${spec.usableKwh.toFixed(1)} kWh usable each day after reserve and losses.`],
    ["Output power", `${spec.powerKw} kW or more`, "Enough to cover your peak-hour use; more adds under $5 a year."],
    ...(type === "outlet" ? [["Outlets", spec.needs240 ? "240V needed" : "120V is enough", spec.needs240
      ? `A 120V-only unit can't run your 240V plug-in loads and would save ${fm(spec.lossAt120)} a year less.`
      : "None of the loads it would run need 240V."]] : []),
    ["Charging speed", `${spec.chargeKw} kW or more`, "Refills it within the cheap hours."],
    ["Rated cycles", `${spec.cyclesNeeded.toLocaleString()} or more`, `What ${LIFE} years of daily use takes, so it isn't replaced early.${spec.cyclesNeeded > 1500 ? " That means LFP chemistry." : ""}`],
    ["Connection", TYPE[type].short, type === "home" ? "Certified to connect to house wiring, with a sensor that stops it sending power to the grid." : "Any portable power station; the battery's own outlets run your devices."],
  ];
  return (
    <section className="mb-9">
      <SectionTitle>The spec to shop for</SectionTitle>
      {!chosen && <p className="text-sm text-zinc-600 mb-3">Nothing pays back in time, so this is the size where savings level off: the most a battery can do here.</p>}
      <div className="panel overflow-x-auto">
        <table className="w-full text-sm">
          <tbody>{rows.map(([k, v, why]) => (
            <tr key={k} className="border-t border-zinc-100 first:border-0 align-top">
              <th scope="row" className="py-2.5 px-4 text-left font-medium text-zinc-600 whitespace-nowrap w-[1%]">{k}</th>
              <td className="py-2.5 px-4 font-semibold text-zinc-900 whitespace-nowrap tabular-nums w-[1%]">{v}</td>
              <td className="py-2.5 px-4 text-[13px] text-zinc-600 leading-relaxed min-w-[220px]">{why}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

function Products({ m, products, type, onCheck }) {
  const allIn = !!extras(type, m.sizeCosts);
  const head = ["Battery", "Size", "Output", "Sticker price", ...(allIn ? ["All in"] : []), "Saves yr 1", "Payback", `After ${LIFE} yrs`, "Meets the spec"];
  const last = head.length - 1;
  const label = { size: "size", power: "output", voltage: "240V", charge: "charging", cycles: "cycles" };
  const misses = (r) => Object.entries(r.meets).filter(([k, ok]) => !ok && label[k]).map(([k]) => label[k]);
  const csv = () => downloadCsv(`batteries-${m.plan.id}-${type}.csv`, head, products.map((r) => [
    r.bat.n, r.bat.kw, r.bat.pw, Math.round(r.sticker), ...(allIn ? [Math.round(r.cost)] : []), Math.round(r.yr1), r.payback === Infinity ? "" : r.payback.toFixed(1), Math.round(r.npv), misses(r).length ? "short on " + misses(r).join(", ") : "yes",
  ]));
  return (
    <section className="mb-9">
      <SectionTitle aside={<CsvButton onClick={csv} />}>Batteries that fit, {TYPE[type].short.toLowerCase()}</SectionTitle>
      <p className="text-sm text-zinc-600 mb-3 leading-relaxed max-w-[720px]">
        Each one modeled in your home on its own output, charging, and outlet limits. Sticker prices are list prices unless you've
        entered your own under Check one battery{allIn ? `; all in is the sticker price ${extras(type, m.sizeCosts)}` : ""}.{type === "home" ? " Only units with a home-connection option are listed." : ""}
        Choose one to see how it runs, hour by hour.
      </p>
      <div className="panel overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-[13px] text-zinc-500"><tr>
            {head.map((h, i) => <th key={h} className={`py-2 px-3 font-medium whitespace-nowrap ${i === 0 || i === last ? "text-left" : "text-right"}`}>{h}</th>)}
          </tr></thead>
          <tbody>{products.map((r) => {
            const miss = misses(r);
            return (
              <tr key={r.bat.id} className="border-t border-zinc-100 hover:bg-zinc-50">
                <td className="py-2 px-3 min-w-[150px]">
                  <button type="button" onClick={() => onCheck(r.bat)} className="text-left font-medium text-zinc-900 hover:text-blue-700 hover:underline underline-offset-2">{r.bat.n}</button>
                  {r.eolYear && <span className="block text-xs text-red-600">replaced in year {r.eolYear}</span>}
                </td>
                <td className="py-2 px-3 text-right whitespace-nowrap">{r.bat.kw} kWh</td>
                <td className="py-2 px-3 text-right whitespace-nowrap">{r.bat.pw} kW, {r.bat.vo}V</td>
                <td className="py-2 px-3 text-right font-medium text-zinc-900">{fm(r.sticker)}</td>
                {allIn && <td className="py-2 px-3 text-right">{fm(r.cost)}</td>}
                <td className="py-2 px-3 text-right">{fm(r.yr1)}</td>
                <td className="py-2 px-3 text-right whitespace-nowrap">{paybackText(r.payback, LIFE, r.yr1)}</td>
                <td className={`py-2 px-3 text-right font-medium ${r.npv > 0 ? "text-green-700" : "text-red-600"}`}>{fp(r.npv)}</td>
                <td className="py-2 px-3 min-w-[130px]">{miss.length ? <Chip kind="near" wrap>Short on {miss.join(", ")}</Chip> : <Chip kind="yes">Yes</Chip>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </section>
  );
}

function OtherRates({ m, scan, current, type }) {
  const { plan } = m;
  if (plan.custom) return null;
  const rates = PLANS.filter((p) => !p.custom && p.st === plan.st);
  if (rates.length < 2) return null;
  const rows = scan.result ? rates.map((p) => ({ p, r: p.id === plan.id ? current : scan.result[p.id] })).filter((x) => x.r) : [];
  rows.sort((a, b) => (b.r.pick?.net ?? b.r.best.net - 1e6) - (a.r.pick?.net ?? a.r.best.net - 1e6));
  return (
    <section className="mb-9">
      <SectionTitle aside={!scan.done && <Progress value={scan.progress}>Checking each rate…</Progress>}>
        Your utility's other rates, {TYPE[type].short.toLowerCase()}
      </SectionTitle>
      <p className="text-sm text-zinc-600 mb-3 leading-relaxed max-w-[720px]">
        The same home and costs on every time-of-use rate in {STATE_NAMES[plan.st]}. A rate with a wider gap between peak
        and cheap hours can change both the size and the answer. You can only choose rates your own utility offers.
      </p>
      {scan.done && (
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-[13px] text-zinc-500"><tr>
              {["Rate", "Summer gap", "Best size", "Saves yr 1", "Payback", `After ${LIFE} yrs`].map((h, i) => <th key={h} className={`py-2 px-3 font-medium whitespace-nowrap ${i ? "text-right" : "text-left"}`}>{h}</th>)}
            </tr></thead>
            <tbody>{rows.map(({ p, r }) => {
              const x = r.pick ?? r.best;
              const on = p.id === plan.id;
              return (
                <tr key={p.id} className={`border-t border-zinc-100 ${on ? "bg-blue-50" : "hover:bg-zinc-50"}`}>
                  <td className="py-2 px-3 min-w-[150px]">
                    <button type="button" onClick={() => m.choosePlan(p.id)} className="text-left font-medium text-zinc-900 hover:text-blue-700 hover:underline underline-offset-2">{p.n}</button>
                    {on && <span className="ml-2 text-xs text-blue-700">selected</span>}
                    {p.ev && <span className="block text-xs text-amber-800">EV owners only</span>}
                  </td>
                  <td className="py-2 px-3 text-right">{gapOf(p)}¢</td>
                  <td className="py-2 px-3 text-right">{r.pick ? kwhText(x.kwh) : <span className="text-zinc-500">none pays back</span>}</td>
                  <td className="py-2 px-3 text-right">{fm(x.yr1)}</td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">{paybackText(x.payback, LIFE, x.yr1)}</td>
                  <td className={`py-2 px-3 text-right font-medium ${x.net > 0 ? "text-green-700" : "text-red-600"}`}>{fp(x.net)}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Programs({ m }) {
  const { plan } = m;
  if (plan.custom) return null;
  const st = plan.st;
  const cppRates = PLANS.filter((p) => p.st === st && p.cpp);
  const dr = DR_PROGRAMS.filter((p) => p.st?.includes(st));
  const wired = HARDWIRED_ONLY.filter((p) => p.st.includes(st));
  if (!cppRates.length && !dr.length && !wired.length) return null;
  return (
    <section>
      <SectionTitle>Programs in {STATE_NAMES[st]}</SectionTitle>
      <div className="panel p-4 text-[13px] text-zinc-600 leading-relaxed space-y-3">
        {cppRates.length > 0 && <p><strong className="font-semibold text-zinc-900">Critical peak pricing</strong> on {cppRates.map((p) => `${p.n} (${p.cpp.n})`).join(", ")}. Counted in the savings above when you enroll.</p>}
        {dr.map((p) => <p key={p.id}><strong className="font-semibold text-zinc-900">{p.n}.</strong> {p.note} Not counted: most need an aggregator, and a battery used every day lowers the baseline they pay against.</p>)}
        {wired.map((p) => <p key={p.n}><strong className="font-semibold text-zinc-900">{p.n}:</strong> {p.v} Only for batteries wired in and approved by the utility, and they control when it runs. Not counted.</p>)}
      </div>
    </section>
  );
}

export default function SizeTab({ m, onCheck }) {
  const { plan, custArgs, sizeCosts: costs, sizeTarget: target, premiumYr, rateGrowth } = m;
  const growth = rateGrowth / 100;

  const sweeps = useMemo(() => ({
    outlet: sizeSweep({ args: custArgs, reach: "outlet", costs, premiumYr, rateGrowth: growth }),
    home: sizeSweep({ args: custArgs, reach: "home", costs, premiumYr, rateGrowth: growth }),
  }), [custArgs, costs, premiumYr, growth]);
  const recs = useMemo(() => ({ outlet: recommendSize(sweeps.outlet, target), home: recommendSize(sweeps.home, target) }), [sweeps, target]);
  // The type to buy: whichever pays back and leaves more after LIFE years;
  // plug-in on a tie, since it needs no installer.
  const rec = recs.outlet.pick && recs.home.pick ? (recs.home.pick.net > recs.outlet.pick.net ? "home" : "outlet")
    : recs.outlet.pick ? "outlet" : recs.home.pick ? "home" : null;
  const closest = recs.home.best.net > recs.outlet.best.net ? "home" : "outlet";
  const [chosenView, setView] = useState(null);
  const view = chosenView ?? rec ?? closest;
  const pick = recs[view].pick;
  const specKwh = pick?.kwh ?? levelOff(sweeps[view]).kwh;

  const spec = useMemo(() => specFor({ args: custArgs, reach: view, kwh: specKwh, costs }), [custArgs, view, specKwh, costs]);
  const products = useMemo(() => rankProducts({
    args: custArgs, reach: view, batteries: BATTERIES, priceOf: m.priceOf, costs, premiumYr, rateGrowth: growth, spec,
  }), [custArgs, view, m.priceOf, costs, premiumYr, growth, spec]);

  const stateRates = plan.custom ? [] : PLANS.filter((p) => !p.custom && p.st === plan.st && p.id !== plan.id);
  const scan = useScan("sizes", JSON.stringify([plan.st, view, costs, target, m.counts, m.sq, m.applianceOverrides, m.sys, m.monthlyTotals, m.custCppOn, m.onPlan && plan.id]), () => ({
    plans: stateRates, reach: view, costs, target, cppWanted: m.custCppOn,
    premiums: Object.fromEntries(stateRates.map((p) => [p.id, m.premiumFor(p)])),
    args: { ...custArgs, plan: undefined, bat: undefined, monthlyActual: m.monthlyTotals, monthlyActualByTier: null },
  }), stateRates.length > 0);

  const best = recs[view].best;
  const show = pick ?? sweeps[view].find((r) => r.kwh === specKwh);
  const bestProduct = products[0];
  const inTime = best.yearly.slice(0, target).reduce((a, b) => a + b, 0);
  const where = plan.custom ? "on your rate" : `on ${plan.n}`;
  const title = rec
    ? <>Get {recs[rec].pick.kwh === SIZES.at(-1) ? `${SIZES.at(-1)} kWh or more` : `about ${recs[rec].pick.kwh} kWh`}, {rec === "home" ? "wired into your home" : "plugged in"}</>
    : "No battery pays for itself here yet";

  return (
    <InputsAndResults inputs={<><MarketSection m={m} /><HomeSection m={m} /><CostSection m={m} /><GoalSection m={m} /></>}>
      <PageAnswer title={title} jump="Change your rate, home, or costs">
        {rec ? (
          <>{TYPE[rec].short} {where}, {kwhText(recs[rec].pick.kwh)} saves about {fm(recs[rec].pick.yr1)} a year and pays for itself in {recs[rec].pick.payback.toFixed(1)} years at {fm(recs[rec].pick.price)}.
            {recs[rec].pick.kwh === SIZES.at(-1) && ` Savings were still growing at the largest size checked, so a bigger system may do better still.`}
            {recs[rec].best.kwh !== recs[rec].pick.kwh && ` Going up to ${kwhText(recs[rec].best.kwh)} adds only ${fm(recs[rec].best.net - recs[rec].pick.net)} over ${LIFE} years.`}
            {bestProduct && bestProduct.npv > 0 && ` Best value in the list below: ${bestProduct.bat.n}.`}</>
        ) : (
          <>The closest is {kwhText(best.kwh)} {TYPE[closest].short.toLowerCase()} {where}: {fm(best.yr1)} a year against {fm(best.price)}, so{" "}
            {best.net > 0 ? `it takes ${best.payback.toFixed(1)} years to pay back, longer than your ${target}.` : `it's ${fm(-best.net)} short after ${LIFE} years.`}{" "}
            {inTime > 0 ? `It would pay back in ${target} years if it cost under ${fm(inTime)}, about ${fm(inTime / best.kwh)} per kWh.` : BIND_TEXT.none[1]}</>
        )}
      </PageAnswer>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-8">
        <Metric label="Size" value={kwhText(specKwh)} sub={`${TYPE[view].short.toLowerCase()}, ${spec.powerKw} kW${view === "outlet" && spec.needs240 ? " at 240V" : ""}`} />
        <Metric label="Sticker price" value={fm(show.hardware)} sub={extras(view, costs) ? `${extras(view, costs)}: ${fm(show.price)} all in` : `at ${fm(costs.perKwh)}/kWh + ${fm(costs.base)}`} />
        <Metric label="Saves in year 1" value={fm(show.yr1)} sub={premiumYr > 0 ? "after the plan fee" : `${spec.usableKwh.toFixed(1)} kWh usable a day`} />
        <Metric label="Payback" value={paybackText(show.payback, LIFE, show.yr1)} sub={`you'd accept ${target} years`} positive={show.payback <= target} />
      </div>

      {plan.ev && m.evLoad === 0 && <div className="mb-6"><Note tone="amber">{plan.n} is only for homes with an EV, and there's no EV charging in your home. Add one, or pick another rate.</Note></div>}
      {m.loadInputMode === "appliances" && !Object.keys(m.counts).length && <div className="mb-6"><Note>Only always-on use is counted so far. Add your appliances, or enter your bills, before trusting the size.</Note></div>}

      <TypeCards m={m} sweeps={sweeps} recs={recs} view={view} setView={setView} rec={rec} />
      <SizeChart rows={sweeps[view]} pickKwh={pick?.kwh ?? null} type={view} costs={costs} />
      <Spec spec={spec} type={view} chosen={!!pick} />
      <Products m={m} products={products} type={view} onCheck={(b) => onCheck(b, view)} />
      <OtherRates m={m} scan={scan} current={recs[view]} type={view} />
      <Programs m={m} />
      <p className="text-xs text-zinc-500 mt-8 leading-relaxed max-w-[720px]">
        Sizes are modeled as packs with output and charging to spare, so storage is the only limit; the spec then finds how
        much of each you actually need. The batteries listed are modeled on their real limits. Electricity prices{" "}
        {rateGrowth > 0 ? `grow ${rateGrowth}% a year` : "stay flat"}; set that under Check one battery.
      </p>
    </InputsAndResults>
  );
}
