// A company owns the battery in the customer's home and shares the savings.

import { useCallback, useState } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer, Legend } from "recharts";
import { DR_PROGRAMS } from "./tariffs.js";
import { operatorEconomics } from "./model.js";
import { LIFE } from "./useDashboard.js";
import { useDealScan, DealTable } from "./DealScan.jsx";
import ScenarioBar from "./ScenarioBar.jsx";
import {
  fm, fp, pct, Metric, Row, Slider, Note, NumberField, SectionTitle, BIND_TEXT, InputGroup, InputsAndResults, PageAnswer, DataTable,
  C, AXIS, GRID, TOOLTIP_STYLE, LEGEND, LEGEND_STYLE,
} from "./ui.jsx";

const BADGE = {
  baseline: ["Erodes", "bg-amber-100 text-amber-800"],
  avoidance: ["Stacks", "bg-green-100 text-green-800"],
  indirect: ["Indirect", "bg-zinc-200 text-zinc-600"],
};

function Programs({ m }) {
  const { bizPlan: plan, eligible, dr, opArb, drEnabled, setDrEnabled, drOverrides, setDrOverrides, cppEvents, setCppEvents } = m;
  const list = DR_PROGRAMS.filter(eligible);
  return (
    <InputGroup title="Programs on this rate">
      {!list.length && <p className="text-[13px] text-zinc-500">None of the demand-response (DR) programs listed here is available on {plan.n}.</p>}
      {list.map((p) => {
        const isCpp = p.id === "cpp";
        const on = !!drEnabled[p.id];
        const item = dr.items.find((x) => x.id === p.id);
        const value = !on ? null : isCpp ? opArb.cppUsd : item?.value ?? 0;
        return (
          <div key={p.id} className="text-sm">
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" checked={on} onChange={(e) => setDrEnabled((v) => ({ ...v, [p.id]: e.target.checked }))} className="w-4 h-4 mt-0.5 accent-blue-600 shrink-0" />
              <span className="flex-1 text-zinc-900">{isCpp ? `${plan.cpp.n} (critical peak pricing)` : p.n}
                <span className={`ml-1.5 text-[11px] px-1.5 py-0.5 rounded font-medium ${BADGE[p.basis][1]}`}>{BADGE[p.basis][0]}</span>
              </span>
              <span className="font-medium tabular-nums">{value == null ? "–" : fm(value) + "/yr"}</span>
            </label>
            <div className="pl-6 mt-1 space-y-1.5">
              {p.basis === "indirect" && on && (
                <label className="flex items-center gap-2 text-[13px] text-zinc-600">Your estimate, $/yr
                  <input type="number" min={0} step={5} value={drOverrides[p.id] ?? 0} onChange={(e) => setDrOverrides((v) => ({ ...v, [p.id]: Math.max(0, +e.target.value || 0) }))} className="field w-20 py-1 tabular-nums" />
                </label>
              )}
              {isCpp && on && <Slider stack label="Event days a year" value={cppEvents ?? plan.cpp.ev} onChange={setCppEvents} min={plan.cpp.mn} max={plan.cpp.mx} hint={plan.cpp.src} />}
              <details className="text-xs text-zinc-500 leading-relaxed">
                <summary className="text-blue-700 w-fit">About this program</summary>
                <p className="mt-1">{p.note}</p>
                {isCpp && <p className="mt-1">Counted in bill savings, not DR revenue: it avoids a published price, so nothing erodes. The enrollment discount isn't counted, since the household gets it with or without a battery.</p>}
                {p.basis === "baseline" && <p className="mt-1">It pays for using less than your own recent days. This battery works every day, which pulls that baseline down within about two weeks, so it's shown at its value under daily use: $0{item?.eroded > 0 ? `, with ${fm(item.gross)}/yr lost` : ""}. Sitting idle to protect the payment isn't modeled.</p>}
              </details>
            </div>
          </div>
        );
      })}
      <Slider stack label="Events the fleet delivers" value={m.dispatchSuccess} onChange={m.setDispatchSuccess} min={40} max={100} step={5} disabled={!m.anyDrActive} fmt={(v) => v + "%"}
        hint={m.anyDrActive
          ? "The rest are unplugged, moved, or low on charge. Plan on 60–70% with no monitoring, 70–85% if an app can nudge customers, 85–95% with full monitoring. Daily savings aren't affected."
          : "No program is switched on, so this has no effect."} />
    </InputGroup>
  );
}

function Inputs({ m }) {
  const { bizModel, splitPct, op } = m;
  return (
    <>
      <InputGroup title="The offer">
        {[["split", "Share of savings", "You bill a share of what the battery saves. The homeowner can't lose, but your income depends on how much it's used."],
          ["sub", "Flat monthly fee", "Steady income that's easy to collect. The homeowner carries the risk, and on a thin price gap the fee can exceed the savings."]].map(([id, t, d]) => (
          <label key={id} className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer ${bizModel === id ? "border-blue-600 ring-1 ring-blue-600 bg-blue-50/50" : "border-zinc-300 hover:border-zinc-500"}`}>
            <input type="radio" name="offer" checked={bizModel === id} onChange={() => m.setBizModel(id)} className="w-4 h-4 mt-0.5 accent-blue-600 shrink-0" />
            <span><span className="block text-sm font-medium text-zinc-900">{t}</span><span className="block text-[13px] text-zinc-600 leading-relaxed mt-0.5">{d}</span></span>
          </label>
        ))}
        {bizModel === "sub"
          ? <Slider stack label="Monthly fee" value={m.subFee} onChange={m.setSubFee} min={0} max={50} fmt={(v) => "$" + v} />
          : <Slider stack label="Your share" value={splitPct} onChange={m.setSplitPct} min={30} max={90} step={5} fmt={(v) => v + "%"} hint={`Homeowner keeps ${100 - splitPct}%.`} />}
        <NumberField label="Homeowner pays upfront" value={m.upfront} onChange={m.setUpfront} step={50} unit="$" />
      </InputGroup>
      <InputGroup title="Your costs">
        <Slider stack label="Hardware cost" value={m.hwPct} onChange={m.setHwPct} min={30} max={100} step={5} fmt={(v) => `${v}% of list, ${fm(op.hw)}`} />
        <NumberField label="Sign-up and delivery" value={m.cac} onChange={m.setCac} step={25} unit="$/unit" />
        <NumberField label="Service and software" value={m.svcMo} onChange={m.setSvcMo} step={1} unit="$/mo" />
        <Slider stack label="Customers leaving each year" value={m.churn} onChange={m.setChurn} min={0} max={30} fmt={(v) => v + "%"} />
        <Slider stack label="Discount rate (your hurdle)" value={m.discount} onChange={m.setDiscount} min={4} max={25} fmt={(v) => v + "%"} hint="Your cost of money. The deal has to return more than this." />
      </InputGroup>
      <Programs m={m} />
    </>
  );
}

// ---------------------------------------------------------------------------

const LEVERS = {
  hw: ["Hardware cost per unit", fm],
  cac: ["Sign-up and delivery per unit", fm],
  svc: ["Service and software per month", (v) => "$" + v.toFixed(2)],
  churn: ["Customers leaving each year", (v) => v.toFixed(1) + "%"],
  split: ["Your share of savings", (v) => v.toFixed(0) + "%"],
  fee: ["Monthly fee", (v) => "$" + v.toFixed(2)],
  savings: ["What the battery saves in year 1", fm],
};

function Targets({ m, clears }) {
  const { targets, discount, bizModel, op, subFee } = m;
  const maxFee = subFee + op.hoYr1 / 12;
  const reachable = targets.some((t) => t.at != null);
  return (
    <section className="mb-9">
      <SectionTitle>{clears ? "How much room there is" : "What would have to be true"}</SectionTitle>
      <p className="text-sm text-zinc-600 leading-relaxed mb-3 max-w-[700px]">
        {clears
          ? `How far each assumption could slip, with everything else unchanged, before the deal falls to your ${discount}% hurdle.`
          : reachable
            ? `How far each assumption would have to move, with everything else unchanged, to reach your ${discount}% hurdle.`
            : "No single change is enough, even at its best possible value. It would take several at once."}
      </p>
      <div className="panel overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-[13px] text-zinc-500"><tr>
            <th className="py-2 px-3 text-left font-medium">Assumption</th><th className="py-2 px-3 text-right font-medium">Now</th><th className="py-2 px-3 text-right font-medium">Break-even</th>
          </tr></thead>
          <tbody>{targets.map((t) => {
            const [name, f] = LEVERS[t.id];
            return (
              <tr key={t.id} className="border-t border-zinc-100">
                <td className="py-2 px-3 text-zinc-700">{name}</td>
                <td className="py-2 px-3 text-right">{f(t.now)}</td>
                <td className="py-2 px-3 text-right font-medium">
                  {t.at == null
                    ? <span className="font-normal text-zinc-500">{t.better === "lower" ? `not enough at ${f(0)}` : t.id === "split" ? "not enough at 100%" : "out of reach"}</span>
                    : `${f(t.at)} or ${t.better === "lower" ? "less" : "more"}`}
                </td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      {bizModel === "sub" && <p className="text-xs text-zinc-500 mt-2">{maxFee > 0 ? `The homeowner breaks even in year 1 at $${maxFee.toFixed(2)} a month. Any fee above that costs them more than the battery saves.` : "No fee works for the homeowner here: the plan costs them more than the battery saves."}</p>}
    </section>
  );
}

function Ranking({ m }) {
  const [ranking, setRanking] = useState(null);
  const { bizBat: bat, discount, bizPlan: plan } = m;
  const th = "py-2 px-3 font-medium whitespace-nowrap";
  return (
    <section>
      <SectionTitle aside={<button type="button" onClick={() => setRanking(m.rankForOperator())} className="px-3 py-1.5 text-sm font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700">Rank batteries</button>}>
        Best battery for this offer on {plan.n}
      </SectionTitle>
      <p className="text-sm text-zinc-600 mb-3 leading-relaxed max-w-[700px]">
        Your value per unit next to what a homeowner would get buying the same one at list price, both at {discount}%. Uses the inputs as they were when you pressed the button.
      </p>
      {ranking && (
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-[13px] text-zinc-500"><tr>
              <th className={`${th} text-left`}>Battery</th><th className={`${th} text-right`}>Your cost</th><th className={`${th} text-right`}>Your value</th>
              <th className={`${th} text-right`}>Homeowner's value</th><th className={`${th} text-left`}>Held back by</th>
            </tr></thead>
            <tbody>{ranking.map((r) => (
              <tr key={r.bat.id} className={`border-t border-zinc-100 ${r.bat.id === bat.id ? "bg-blue-50" : "hover:bg-zinc-50"}`}>
                <td className="py-2 px-3"><button type="button" onClick={() => m.setBizBatId(r.bat.id)} className="text-left font-medium hover:text-blue-700 hover:underline underline-offset-2">{r.bat.n}</button>
                  {r.eolYear && <span className="block text-xs text-red-600">replaced in year {r.eolYear}</span>}</td>
                <td className="py-2 px-3 text-right">{fm(r.opCost)}</td>
                <td className={`py-2 px-3 text-right font-medium ${r.opNpv > 0 ? "text-green-700" : "text-red-600"}`}>{fp(r.opNpv)}</td>
                <td className={`py-2 px-3 text-right font-medium ${r.hoNpv > 0 ? "text-green-700" : "text-red-600"}`}>{fp(r.hoNpv)}</td>
                <td className="py-2 px-3 text-zinc-500">{BIND_TEXT[r.binding][0]}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function OperatorTab({ m }) {
  const { bizPlan: plan, bizBat: bat, opArb, dr, op, opAssetRows, discount, bizPremiumYr: premiumYr, offerTerms, opArgs, drFor, drEnabled, drOverrides, bizPremiumFor, installCost } = m;
  const dealHo = op.hoYr1 > 0;
  const dealOp = op.opNPV > 0;
  const works = dealHo && dealOp;

  const scan = useDealScan({ m, args: opArgs, cppWanted: drEnabled.cpp, drFor, drKey: JSON.stringify([drEnabled, drOverrides]) });
  const judge = useCallback((p) => {
    const y1 = p.assetRows[0];
    const r = operatorEconomics({
      ...offerTerms, ...p, planFixed: bizPremiumFor(p.plan) / 12,
      deemedSpreadC: Math.round((y1.arbUSD / Math.max(1, y1.kwh)) * 100),
    });
    const c = (v) => <span className={v > 0 ? "text-green-700 font-medium" : "text-red-600 font-medium"}>{fp(v)}</span>;
    return { works: r.opNPV > 0 && r.hoYr1 > 0, score: r.opNPV, cells: [c(r.opNPV), pct(r.opIRR), c(r.hoYr1)] };
  }, [offerTerms, bizPremiumFor]);

  return (
    <>
    <ScenarioBar m={m} />
    <InputsAndResults inputs={<Inputs m={m} />}>
      <PageAnswer title={works ? `Returns ${pct(op.opIRR)} a year, above your ${discount}% hurdle`
        : !dealHo ? "The homeowner loses money, so nobody signs up"
        : `Returns ${pct(op.opIRR)} a year, below your ${discount}% hurdle`}>
        You buy the {bat.custom ? "battery" : bat.n}, {installCost > 0 ? `pay ${fm(installCost)} to wire it in` : "place it in the home"}, and earn {m.bizModel === "sub" ? "a monthly fee" : "a share of what it saves"}.{" "}
        {dealHo
          ? `The homeowner keeps ${fm(op.hoYr1)} a year; each unit is worth ${fp(op.opNPV)} to you in today's money.`
          : `This offer costs the homeowner ${fm(-op.hoYr1)} a year more than the battery saves them. Lower your price, or pick a rate with a wider gap.`}
        {premiumYr > 0 && ` Their side includes ${plan.n}'s ${fm(premiumYr)} yearly plan fee.`}
      </PageAnswer>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-8">
        <Metric label={`Value per unit at ${discount}%`} value={fp(op.opNPV)} sub={`after ${fm(Math.max(0, -op.opFlows[0]))} upfront`} positive={dealOp} />
        <Metric label="Payback" value={op.opPayback === Infinity ? `Over ${LIFE} yrs` : op.opPayback.toFixed(1) + " yrs"} sub="ignores the cost of money" />
        <Metric label="Battery saves, year 1" value={fm(opArb.usd)} sub={dr.total > 0 ? `plus ${fm(dr.total)} DR revenue to you` : "no DR revenue"} />
        <Metric label="Homeowner keeps, year 1" value={fp(op.hoYr1)} positive={dealHo} />
      </div>

      <Targets m={m} clears={dealOp} />

      <DealTable m={m} scan={scan} judge={judge} title="Where this offer works" describe={`clear ${discount}% for you and leave the homeowner ahead`}
        head={["Your value", "Your return", "Homeowner, yr 1"]} />

      <section className="mb-9">
        <SectionTitle>Running total per unit, both sides</SectionTitle>
        <div className="panel p-4">
          <ResponsiveContainer width="100%" height={250}>
            <LineChart data={op.opCum.map((v, i) => ({ year: i, You: v, Homeowner: op.hoCum[i] }))} margin={{ top: 5, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid {...GRID} />
              <XAxis dataKey="year" {...AXIS} tickFormatter={(v) => (v === 0 ? "Start" : `Yr ${v}`)} />
              <YAxis {...AXIS} width={58} tickFormatter={fm} />
              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fm(v)} labelFormatter={(v) => (v === 0 ? "Start" : `After year ${v}`)} />
              <Legend wrapperStyle={LEGEND_STYLE} {...LEGEND} />
              <ReferenceLine y={0} stroke={C.zero} strokeWidth={1.5} strokeDasharray="6 4" />
              <Line isAnimationActive={false} type="linear" dataKey="You" stroke={C.operator} strokeWidth={2} dot={{ r: 4, fill: C.operator, stroke: "#fff", strokeWidth: 2 }} />
              <Line isAnimationActive={false} type="linear" dataKey="Homeowner" stroke={C.battery} strokeWidth={2} dot={{ r: 4, fill: C.battery, stroke: "#fff", strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
          <div className="mt-2 text-sm">
            {opAssetRows.filter((r) => r.replaced).map((r) => <Row key={r.y} label={`Replacement in year ${r.y}`} value={fm((r.replaceCost * m.hwPct) / 100)} hint="rated cycles used up" />)}
            <Row label={`Capacity left in year ${LIFE}`} value={`${((opAssetRows[LIFE - 1]?.capFrac ?? 1) * 100).toFixed(0)}%`} />
          </div>
          <DataTable head={["Year", "You", "Homeowner"]} rows={op.opCum.map((v, i) => [i === 0 ? "Start" : i, fp(v), fp(op.hoCum[i])])} />
        </div>
      </section>

      <Ranking m={m} />
    </InputsAndResults>
    </>
  );
}
