// The owner's view: setup on the left, what the battery does for them on the right.

import { useState } from "react";
import {
  ResponsiveContainer, ComposedChart, BarChart, LineChart, Bar, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ReferenceLine, ReferenceArea, Legend,
} from "recharts";
import SetupPanel from "./SetupPanel.jsx";
import { MONTHS } from "./tariffs.js";
import { LIFE } from "./useDashboard.js";
import { deliverableKwh } from "./model.js";
import {
  fm, fp, niceTicks, fmtHour, fmtHours, BIND_TEXT, SectionTitle, Metric, Note, Segmented, DataTable,
  C, AXIS, GRID, TOOLTIP_STYLE, LEGEND, LEGEND_STYLE,
} from "./ui.jsx";

const YW = 40;   // y-axis width, shared so the day charts and price ribbon line up
const PR = 8;    // plot right margin

const hoursWhere = (arr, f) => arr.flatMap((v, h) => (f(v) ? [h] : []));

/** "12–2 AM at 31¢" — hours with any flow, and their flow-weighted price. */
function flowText(flow, rate) {
  const hours = hoursWhere(flow, (v) => v > 0.01);
  const sum = flow.reduce((a, b) => a + b, 0);
  const avg = flow.reduce((a, v, h) => a + v * rate[h], 0) / sum;
  return `${fmtHours(hours)} at ${avg < 0.5 ? "no charge" : Math.round(avg) + "¢"}`;
}

// ---------------------------------------------------------------------------

function Headline({ m }) {
  const { owner, custArb, bat, price, premiumYr } = m;
  const yr1 = custArb.usd - premiumYr;
  const paysBack = owner.payback <= LIFE;
  // July unless the battery sits idle then.
  const month = [6, 0, ...Array(12).keys()].map((i) => custArb.months[i]).find((x) => x.weekday.discharged > 0.01);
  return (
    <div className="mb-6">
      <h1 className="text-[28px] sm:text-[36px] leading-[1.15] font-semibold tracking-tight text-zinc-900">
        {yr1 > 0.5
          ? <>Saves <span className="text-[#007d5e]">{fm(yr1)} a year</span>. {price === 0 ? "" : paysBack ? `Pays for itself in ${owner.payback.toFixed(1)} years.` : `Doesn't earn back its ${fm(price)} price within ${LIFE} years.`}</>
          : custArb.usd > 0.5 ? <>Saves {fm(custArb.usd)} a year, but the plan fee eats all of it.</>
          : "No savings on this rate."}
      </h1>
      <p className="mt-2.5 text-[15px] sm:text-base text-zinc-600 leading-relaxed max-w-[680px]">
        {month ? (
          <>On a typical {month.isSummer ? "summer" : "winter"} weekday, {bat.custom ? "your battery" : `the ${bat.n}`} charges {flowText(month.weekday.charge, month.rateShape)}, then
            runs {m.sys.reach === "home" ? "your home" : "what's plugged into it"} {flowText(month.weekday.d, month.rateShape).replace(" at ", " instead of buying at ")}. It never sends power to
            the grid, so every dollar here is power you didn't have to buy.</>
        ) : BIND_TEXT.none[1]}
      </p>
      <button type="button" onClick={() => document.getElementById("setup")?.scrollIntoView({ behavior: "smooth" })}
        className="lg:hidden mt-3 text-sm font-medium text-blue-700">Change the rate, battery, or home</button>
    </div>
  );
}

function Stats({ m }) {
  const { owner, custArb, bat, price } = m;
  const covered = custArb.peakKwh > 0 ? custArb.peakCoveredKwh / custArb.peakKwh : 0;
  const life = custArb.cycles > 0 ? bat.cyc / custArb.cycles : Infinity;
  return (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-8">
      <Metric label={`Net after ${LIFE} years`} value={fp(owner.net)} sub={`after paying ${fm(price)}`} positive={owner.net > 0} />
      <Metric label="Break-even price" value={fm(owner.breakEvenPrice)} sub={`the most it's worth paying, over ${LIFE} years`} />
      <Metric label="Peak-hour use covered" value={Math.round(covered * 100) + "%"} sub={`${Math.round(custArb.peakCoveredKwh).toLocaleString()} of ${Math.round(custArb.peakKwh).toLocaleString()} kWh a year`} />
      <Metric label="Battery wear" value={`${Math.round(custArb.cycles)} cycles/yr`} positive={life < LIFE ? false : undefined}
        sub={life === Infinity ? "never used" : life >= 25 ? `rated ${bat.cyc.toLocaleString()}, so 25+ years` : `reaches its rated ${bat.cyc.toLocaleString()} in ${life.toFixed(0)} years`} />
    </div>
  );
}

// ---------------------------------------------------------------------------

function Swatch({ color, children }) {
  return <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: color }} />{children}</span>;
}

function DayTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const line = (label, v, unit = " kWh") => <div className="flex justify-between gap-5"><span className="text-zinc-500">{label}</span><span className="font-medium tabular-nums">{v}{unit}</span></div>;
  return (
    <div className="bg-white px-3 py-2 text-xs min-w-[190px]" style={TOOLTIP_STYLE}>
      <div className="font-medium mb-1">{fmtHour(d.h)}–{fmtHour(d.h + 1)}</div>
      {line("Price", d.rate, "¢/kWh")}
      {line("Home uses", d.home.toFixed(2))}
      {d.battery > 0.005 && line("From battery", d.battery.toFixed(2))}
      {d.charge > 0.005 && line("Charging", d.charge.toFixed(2))}
      {line("Bought from grid", (d.grid + d.charge).toFixed(2))}
      {line("Battery level", d.soc.toFixed(2))}
    </div>
  );
}

/** One segment per stretch of equal price, aligned to the hour columns below. */
function PriceRibbon({ rate }) {
  const runs = [];
  rate.forEach((r, h) => { if (runs.length && runs.at(-1).r === r) runs.at(-1).n++; else runs.push({ r, h, n: 1 }); });
  const lo = Math.min(...rate), hi = Math.max(...rate);
  return (
    <div className="flex items-center" style={{ paddingRight: PR }}>
      <div className="text-[11px] text-zinc-500 shrink-0" style={{ width: YW }}>Price</div>
      <div className="flex flex-1 gap-[2px]">
        {runs.map(({ r, h, n }) => {
          const t = hi > lo ? (r - lo) / (hi - lo) : 0;
          return (
            <div key={h} title={`${fmtHour(h)}–${fmtHour(h + n)}: ${r}¢/kWh`} style={{ flex: n, background: `color-mix(in srgb, #f2a600 ${Math.round(12 + 78 * t)}%, white)` }}
              className="h-7 rounded-[4px] flex items-center justify-center text-xs font-medium text-zinc-900 tabular-nums overflow-hidden min-w-0">
              {n >= 2 ? (r === 0 ? "Free" : `${Math.round(r)}¢`) : ""}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DayChart({ m }) {
  const [month, setMonth] = useState(6);
  const [dayType, setDayType] = useState("weekday");
  const mo = m.custArb.months[month];
  const day = mo[dayType], rate = mo.rates[dayType];
  const data = rate.map((r, h) => ({
    h, rate: r, home: mo.totalLoadShape[h], battery: day.d[h],
    grid: mo.totalLoadShape[h] - day.d[h], charge: day.charge[h], soc: day.soc[h],
  }));
  const cap = Math.max(0.1, deliverableKwh(m.bat, m.sys));
  const loadTicks = niceTicks(Math.max(...data.map((d) => d.home + d.charge)));
  const hi = Math.max(...rate), lo = Math.min(...rate);
  // Contiguous most-expensive stretches, shaded behind both charts.
  const peaks = [];
  rate.forEach((r, h) => { if (hi > lo && r === hi) { if (peaks.at(-1)?.[1] === h - 1) peaks.at(-1)[1] = h; else peaks.push([h, h]); } });
  const shade = peaks.map(([a, b]) => <ReferenceArea key={a} x1={a} x2={b} fill="#f2a600" fillOpacity={0.1} />);
  const margin = { top: 6, right: PR, left: 0, bottom: 0 };
  return (
    <section className="mb-9">
      <SectionTitle aside={
        <div className="flex gap-2">
          <Segmented label="Day type" value={dayType} onChange={setDayType} options={[["weekday", "Weekday"], ["weekend", "Weekend"]]} />
          <select aria-label="Month" value={month} onChange={(e) => setMonth(+e.target.value)} className="field py-1.5">
            {MONTHS.map((x, i) => <option key={x} value={i}>{x}</option>)}
          </select>
        </div>
      }>A day with the battery</SectionTitle>
      <div className="panel p-4">
        <div className="flex gap-x-4 gap-y-1 flex-wrap text-xs text-zinc-600 mb-3" style={{ paddingLeft: YW }}>
          <span className="text-zinc-500">kWh each hour</span>
          <Swatch color={C.grid}>Home use from the grid</Swatch>
          <Swatch color={C.battery}>Home use from the battery</Swatch>
          <Swatch color={C.charge}>Charging the battery</Swatch>
        </div>
        <PriceRibbon rate={rate} />
        <ResponsiveContainer width="100%" height={210}>
          <ComposedChart data={data} margin={margin} syncId="day" barCategoryGap="18%">
            <CartesianGrid {...GRID} />
            {shade}
            <XAxis dataKey="h" hide />
            <YAxis {...AXIS} width={YW} ticks={loadTicks} domain={[0, loadTicks.at(-1)]} />
            <Tooltip content={<DayTip />} cursor={{ fill: "#14202b", fillOpacity: 0.05 }} isAnimationActive={false} />
            <Bar dataKey="grid" stackId="a" fill={C.grid} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
            <Bar dataKey="battery" stackId="a" fill={C.battery} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
            <Bar dataKey="charge" stackId="a" fill={C.charge} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
        <p className="text-xs text-zinc-500 mt-3" style={{ paddingLeft: YW }}>Battery level at the end of each hour, out of {cap.toFixed(2)} kWh</p>
        <ResponsiveContainer width="100%" height={104}>
          <ComposedChart data={data} margin={margin} syncId="day" barCategoryGap="18%">
            <CartesianGrid {...GRID} />
            {shade}
            <XAxis dataKey="h" {...AXIS} interval={2} tickFormatter={fmtHour} />
            <YAxis {...AXIS} width={YW} ticks={[0, cap]} tickFormatter={(v) => +v.toFixed(1)} domain={[0, cap]} />
            <Tooltip content={() => null} cursor={{ fill: "#14202b", fillOpacity: 0.05 }} isAnimationActive={false} />
            <Bar dataKey="soc" fill={C.battery} fillOpacity={0.4} radius={[2, 2, 0, 0]} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
        <p className="text-[13px] text-zinc-500 mt-3 leading-relaxed">
          {day.discharged < 0.01
            ? "The battery sits out: there's no price gap on this day worth cycling for."
            : `Green never rises above your home's use. That ceiling is what "no export" means: when the home uses less, the battery earns less.`}
        </p>
        <DataTable head={["Hour", "Price ¢", "Home kWh", "From battery", "Charging", "From grid", "Battery level"]}
          rows={data.map((d) => [fmtHour(d.h), d.rate, d.home.toFixed(2), d.battery.toFixed(2), d.charge.toFixed(2), (d.grid + d.charge).toFixed(2), d.soc.toFixed(2)])} />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------

function Statement({ m }) {
  const { custArb: a, premiumYr, plan } = m;
  const line = (label, detail, amount, strong) => (
    <tr className={strong ? "border-t-2 border-zinc-900" : "border-t border-zinc-100 first:border-0"}>
      <td className={`py-2.5 pr-3 ${strong ? "font-semibold" : "text-zinc-700"}`}>{label}</td>
      <td className="py-2.5 pr-3 text-right text-zinc-500 whitespace-nowrap">{detail}</td>
      <td className={`py-2.5 text-right whitespace-nowrap ${strong ? "font-semibold text-base" : "font-medium"}`}>{amount}</td>
    </tr>
  );
  const kwh = (v) => Math.round(v).toLocaleString() + " kWh";
  return (
    <section className="panel p-4">
      <SectionTitle>Where the savings come from</SectionTitle>
      <table className="w-full text-sm tabular-nums">
        <tbody>
          {line("Expensive power you didn't buy", kwh(a.kwh), fp(a.avoidedUSD))}
          {line("Cheap power to charge it", kwh(a.drawnKwh), fp(-a.chargeUSD))}
          {a.cppUsd > 0 && line(`${plan.cpp.n} event surcharges avoided`, "", fp(a.cppUsd))}
          {premiumYr > 0 && line(`${plan.n} plan fee`, "", fp(-premiumYr))}
          {line("First-year savings", "", fm(a.usd - premiumYr), true)}
        </tbody>
      </table>
      <p className="text-xs text-zinc-500 mt-2 leading-relaxed">
        {kwh(a.drawnKwh - a.kwh)} a year is lost as heat in charging and releasing; you pay for it in the charging line. Sold to the grid: 0 kWh, $0.
      </p>
    </section>
  );
}

function Levers({ m }) {
  const { custArb: a, marginals } = m;
  const [title, text] = BIND_TEXT[a.bindingConstraint];
  // Seasons differ: a pack can run dry in summer and have charge to spare in
  // winter. Say so instead of naming whichever covers more days.
  const days = Object.values(a.bind).reduce((x, y) => x + y, 0);
  const limits = Object.entries(a.bind).filter(([, d]) => d > 0).sort((x, y) => y[1] - x[1]);
  const mixed = limits.length > 1;
  const max = Math.max(1, ...marginals.map((x) => x.usd));
  return (
    <section className="panel p-4">
      <SectionTitle>What's holding it back{mixed ? "" : `: ${title.toLowerCase()}`}</SectionTitle>
      <p className="text-[13px] text-zinc-600 leading-relaxed mb-3">
        {mixed
          ? <>It changes through the year: {limits.map(([k, d]) => `${BIND_TEXT[k][0].toLowerCase()} on ${Math.round((100 * d) / days)}% of working days`).join(", ")}.</>
          : text}
      </p>
      <p className="text-xs text-zinc-500 mb-2">Extra savings a year from each change on its own</p>
      <ul className="space-y-2.5">
        {marginals.map((x) => (
          <li key={x.id} className="text-sm">
            <div className="flex justify-between gap-3 mb-1"><span className="text-zinc-700">{x.n}</span><span className="font-medium tabular-nums">{fp(x.usd)}</span></div>
            <div className="h-1.5 rounded-full bg-zinc-100"><div className="h-full rounded-full" style={{ width: `${(100 * x.usd) / max}%`, background: C.battery }} /></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------

function Alerts({ m }) {
  const { custArb, plan, evLoad, evTimer, bat, custAssetRows, loadInputMode, counts } = m;
  const notes = [];
  if (plan.ev && evLoad === 0) notes.push(["amber", <><strong className="font-semibold">{plan.n} is only for homes with an EV.</strong> There's no EV charging in your setup, so this is the result for a home that couldn't sign up.</>]);
  if (evLoad > 0) notes.push([evTimer ? "amber" : "zinc", evTimer
    ? <><strong className="font-semibold">Your EV timer already does this job for free.</strong> It charges off-peak, so that use leaves nothing for the battery to shift.</>
    : <><strong className="font-semibold">Try an EV timer first.</strong> Plugging in on arrival draws through peak hours, which is what the battery is offsetting. A timer in the car moves the same use at no cost. Switch the schedule under EV charging to see the difference.</>]);
  const worn = custAssetRows.filter((r) => r.replaced).map((r) => r.y);
  if (worn.length) notes.push(["red", <><strong className="font-semibold">It wears out in year {worn[0]}.</strong> Daily use passes its rated {bat.cyc.toLocaleString()} cycles, so the 10-year figures include buying {worn.length === 1 ? "a replacement" : `${worn.length} replacements`} at full price. Check what cycle count the warranty covers.</>]);
  if (custArb.blocked.length) notes.push(["amber", <><strong className="font-semibold">Not counted in savings:</strong> {custArb.blocked.map((b) => b.n).join(", ")}. {custArb.blocked.length === 1 ? "It" : "They"} can't run from a battery you plug things into; the reason is next to each one in the appliance list. Feeding the home's wiring would reach {custArb.blocked.length === 1 ? "it" : "them"}: see How it runs.</>]);
  if (loadInputMode === "appliances" && !Object.keys(counts).length) notes.push(["zinc", <><strong className="font-semibold">Only always-on use is counted so far.</strong> Add your appliances, or enter bills, before trusting results for a larger battery.</>]);
  if (!notes.length) return null;
  return <div className="space-y-2 mb-9">{notes.map(([tone, body], i) => <Note key={i} tone={tone}>{body}</Note>)}</div>;
}

function Bills({ m }) {
  const { bills, plan } = m;
  const without = bills.reduce((s, b) => s + b.without, 0), saved = bills.reduce((s, b) => s + b.saved, 0);
  return (
    <section className="mb-9">
      <SectionTitle>Your bill, month by month</SectionTitle>
      <div className="panel p-4">
        <p className="text-sm text-zinc-600 mb-3">
          {fm(without)} a year becomes <strong className="font-semibold text-zinc-900">{fm(without - saved)}</strong>, {without > 0 ? ((100 * saved) / without).toFixed(0) : 0}% less{plan.fixed > 0 ? ". The plan fee is in both." : "."}
        </p>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={bills.map((b) => ({ m: MONTHS[b.m], With: b.with, Saved: b.saved }))} margin={{ top: 5, right: 5, left: 0, bottom: 0 }} maxBarSize={24}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="m" {...AXIS} />
            <YAxis {...AXIS} width={48} tickFormatter={fm} />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fm(v)} cursor={{ fill: "#14202b", fillOpacity: 0.05 }} />
            <Legend wrapperStyle={LEGEND_STYLE} {...LEGEND} />
            <Bar dataKey="With" stackId="b" fill={C.grid} stroke="#fff" strokeWidth={1} name="Bill with battery" isAnimationActive={false} />
            <Bar dataKey="Saved" stackId="b" fill={C.battery} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} name="Saved" isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
        <p className="text-xs text-zinc-500 mt-2">Energy charges and plan fee only. Baseline credits, minimum bills, and taxes aren't modeled.</p>
        <DataTable head={["Month", "Without", "With", "Saved"]} rows={bills.map((b) => [MONTHS[b.m], fm(b.without), fm(b.with), fm(b.saved)])} />
      </div>
    </section>
  );
}

function CashFlow({ m }) {
  const { owner, price, rateGrowth, premiumYr, plan } = m;
  const replaced = owner.rows.filter((r) => r.replaced).map((r) => r.y);
  return (
    <section>
      <SectionTitle>{LIFE} years of owning it</SectionTitle>
      <div className="panel p-4">
        <p className="text-sm text-zinc-600 mb-3">
          Running total, starting from the {fm(price)} you pay.{" "}
          {owner.payback <= LIFE ? <>It crosses zero at <strong className="font-semibold text-zinc-900">{owner.payback.toFixed(1)} years</strong>.</> : <>After {LIFE} years it's still {fm(Math.abs(owner.net))} short.</>}
        </p>
        <ResponsiveContainer width="100%" height={230}>
          <LineChart data={owner.rows.map((r) => ({ y: r.y, Total: r.cum }))} margin={{ top: 5, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="y" {...AXIS} tickFormatter={(v) => (v === 0 ? "Buy" : `Yr ${v}`)} />
            <YAxis {...AXIS} width={58} tickFormatter={fm} />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fm(v)} labelFormatter={(v) => (v === 0 ? "Purchase" : `After year ${v}`)} />
            <ReferenceLine y={0} stroke={C.zero} strokeWidth={1.5} strokeDasharray="6 4" label={{ value: "Paid off", position: "insideTopLeft", fontSize: 11, fill: "#55626c" }} />
            <Line isAnimationActive={false} type="linear" dataKey="Total" name="Running total" stroke={C.battery} strokeWidth={2} dot={{ r: 4, fill: C.battery, stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 5 }} />
          </LineChart>
        </ResponsiveContainer>
        <p className="text-xs text-zinc-500 mt-2 leading-relaxed">
          Includes capacity fading with use{replaced.length ? ` and replacement at full price in year ${replaced.join(", ")}` : ""}. Electricity prices {rateGrowth > 0 ? `grow ${rateGrowth}% a year` : "stay flat"}.
          {premiumYr > 0 && ` ${plan.n}'s ${fm(premiumYr)} yearly fee is subtracted.`}
        </p>
        <DataTable head={["Year", "Saved", "Net that year", "Running total"]} rows={owner.rows.map((r) => [r.y === 0 ? "Purchase" : r.y, r.y === 0 ? "–" : fm(r.saved), fp(r.flow), fp(r.cum)])} />
      </div>
    </section>
  );
}

export default function CalculatorTab({ m, onCompare }) {
  return (
    <div className="grid lg:grid-cols-[360px_minmax(0,1fr)] gap-x-8 gap-y-8 items-start">
      {/* On a phone the answer comes first, then the setup that produced it. */}
      <div id="setup" className="order-2 lg:order-1 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto rounded-xl">
        <SetupPanel m={m} onCompare={onCompare} />
      </div>
      <div className="order-1 lg:order-2 min-w-0">
        <Headline m={m} />
        <Stats m={m} />
        <Alerts m={m} />
        <DayChart m={m} />
        <div className="grid xl:grid-cols-2 gap-4 mb-9 items-start">
          <Statement m={m} />
          <Levers m={m} />
        </div>
        <Bills m={m} />
        <CashFlow m={m} />
      </div>
    </div>
  );
}
