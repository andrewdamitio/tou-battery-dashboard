// The operator's deal repeated across a deployment ramp.

import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from "recharts";
import { LIFE } from "./useDashboard.js";
import ScenarioBar from "./ScenarioBar.jsx";
import { fm, pct, Metric, Row, Slider, Note, NumberField, SectionTitle, InputGroup, InputsAndResults, PageAnswer, C, AXIS, GRID, TOOLTIP_STYLE } from "./ui.jsx";

export default function FleetTab({ m }) {
  const {
    fleet, discount, perMonth, setPerMonth, rampMonths, setRampMonths, recoveryRate, setRecoveryRate,
    refurb, setRefurb, minAggKw, setMinAggKw, deliverableKw, dispatchSuccess,
  } = m;
  const net = fleet.cum.at(-1);
  const inputs = (
    <>
      <InputGroup title="Rollout">
        <Slider stack label="Units deployed each month" value={perMonth} onChange={setPerMonth} min={10} max={1000} step={10} fmt={(v) => v.toLocaleString()} />
        <Slider stack label="Rollout length" value={rampMonths} onChange={setRampMonths} min={6} max={60} step={6} fmt={(v) => v + " months"} />
      </InputGroup>
      <InputGroup title="When customers leave">
        <Slider stack label="Units you get back" value={recoveryRate} onChange={setRecoveryRate} min={0} max={100} step={5} fmt={(v) => v + "%"}
          hint="A plug-in battery fits in a car, so it's easier to recover than solar panels. But nobody has done it at scale, so there's no data behind this number." />
        <NumberField label="Refurbish and reship" value={refurb} onChange={setRefurb} step={10} unit="$/unit" />
      </InputGroup>
      <InputGroup title="Wholesale market entry">
        <Slider stack label="Minimum bid size" value={minAggKw} onChange={setMinAggKw} min={20} max={1000} step={10} fmt={(v) => v + " kW"}
          hint="100 kW approximates the minimum for California's Proxy Demand Resource. Confirm it in the current CAISO manual." />
      </InputGroup>
      <div className="p-4 text-[13px] text-zinc-500 leading-relaxed">Pricing, costs, and customers leaving come from Operator economics.</div>
    </>
  );
  return (
    <>
    <ScenarioBar m={m} />
    <InputsAndResults inputs={inputs}>
      <PageAnswer title={net >= 0 ? `Needs ${fm(fleet.peakFunding)} and returns ${pct(fleet.fleetIRR)} a year` : `Needs ${fm(fleet.peakFunding)} and is still ${fm(-net)} short after ${LIFE} years`}>
        The Operator economics deal repeated across {fleet.deployed.toLocaleString()} homes.{" "}
        {net < 0 ? "Each unit loses money, so deploying more only deepens the hole. Fix the single-unit deal first." : "More units scale the result, but also the money you need before it comes back."}
      </PageAnswer>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <Metric label="Peak funding need" value={fm(fleet.peakFunding)} sub="max cumulative deficit" />
        <Metric label="Fleet IRR" value={pct(fleet.fleetIRR)} positive={fleet.fleetIRR !== null && fleet.fleetIRR * 100 > discount} />
        <Metric label={`Fleet NPV @ ${discount}%`} value={fm(fleet.fleetNPV)} positive={fleet.fleetNPV > 0} />
        <Metric label="Units deployed" value={fleet.deployed.toLocaleString()} sub={`${perMonth}/mo for ${rampMonths} mo`} />
      </div>

      <div className="mb-5">
        <SectionTitle>Cumulative fleet cash</SectionTitle>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={fleet.cum.map((v, i) => ({ m: i, Cash: Math.round(v) }))} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="m" {...AXIS} tickFormatter={(v) => v % 12 === 0 ? "Y" + v / 12 : ""} interval={0} />
            <YAxis {...AXIS} width={82} tickFormatter={fm} />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fm(v)} labelFormatter={(l) => `Month ${l}`} />
            <ReferenceLine y={0} stroke={C.zero} strokeWidth={1.5} strokeDasharray="6 4" />
            <ReferenceLine y={-fleet.peakFunding} stroke="#DC2626" strokeDasharray="3 3" label={{ value: "peak funding", fontSize: 10, fill: "#DC2626", position: "insideBottomRight" }} />
            <Line isAnimationActive={false} type="linear" dataKey="Cash" stroke={C.operator} strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
        <p className="text-xs text-zinc-500 mt-1.5">
          Each monthly cohort brings its own capital outlay and revenue ramp, so the deficit deepens as long as you keep
          deploying. The trough, not year-one revenue, is how much you need to raise. Churned units are credited back at{" "}
          {recoveryRate}% recovery times declining residual value, less {fm(refurb)} refurbishment. Revenue from redeploying
          recovered units isn't counted, which keeps this conservative.
        </p>
      </div>

      <div className="mb-5">
        <SectionTitle>Wholesale markets</SectionTitle>
        <div className="p-4 panel">
          <Row label="Delivered per unit at peak" value={`${deliverableKw.toFixed(2)} kW`} />
          <Row label="After missed events" value={`${((deliverableKw * dispatchSuccess) / 100).toFixed(2)} kW`} hint={`${dispatchSuccess}% delivered`} />
          <Row label="Units needed to bid" value={fleet.unitsForAggMin.toLocaleString()} hint="in one pricing zone" />
          <Row label="Fleet capacity" value={`${Math.round(fleet.fleetKw).toLocaleString()} kW`} hint={`${fleet.inField.toLocaleString()} units still in use after the rollout`} />
          <div className="mt-3"><Note tone={fleet.meetsAggMin ? "green" : "amber"}>
            {fleet.meetsAggMin
              ? `The fleet clears ${minAggKw} kW in total, but the minimum applies to each pricing zone. ${fleet.unitsForAggMin.toLocaleString()} units have to sit in the same zone before you can bid, so how densely you deploy matters more than how many.`
              : `The fleet is below ${minAggKw} kW, so it can't bid in wholesale markets yet.`}
          </Note></div>
        </div>
      </div>
    </InputsAndResults>
    </>
  );
}
