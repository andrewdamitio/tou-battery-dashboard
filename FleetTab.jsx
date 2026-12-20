// The operator's deal repeated across a deployment ramp.

import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from "recharts";
import { fm, pct, Metric, Row, Slider, Note, NumberField, SectionTitle, C, AXIS, GRID, TOOLTIP_STYLE } from "./ui.jsx";

export default function FleetTab({ m }) {
  const {
    fleet, discount, perMonth, setPerMonth, rampMonths, setRampMonths, recoveryRate, setRecoveryRate,
    refurb, setRefurb, minAggKw, setMinAggKw, deliverableKw, dispatchSuccess,
  } = m;
  return (
    <div>
      <p className="text-[15px] text-zinc-600 mb-5 leading-relaxed">
        The deal on Operator economics repeated across a deployment ramp: how much capital it takes, and whether the fleet ever
        pays it back.
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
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
        <p className="text-xs text-zinc-400 mt-1.5">
          Each monthly cohort brings its own capital outlay and revenue ramp, so the deficit deepens as long as you keep
          deploying. The trough, not year-one revenue, is how much you need to raise. Churned units are credited back at{" "}
          {recoveryRate}% recovery times declining residual value, less {fm(refurb)} refurbishment. Revenue from redeploying
          recovered units isn't counted, which keeps this conservative.
        </p>
      </div>

      <div className="mb-5">
        <SectionTitle>Ramp and recovery</SectionTitle>
        <div className="p-3 panel space-y-3">
          <Slider label="Units deployed / month" value={perMonth} onChange={setPerMonth} min={10} max={1000} step={10} fmt={(v) => v.toLocaleString()} />
          <Slider label="Ramp duration" value={rampMonths} onChange={setRampMonths} min={6} max={60} step={6} fmt={(v) => v + " mo"} />
          <Slider label="Hardware recovery on churn" value={recoveryRate} onChange={setRecoveryRate} min={0} max={100} step={5} fmt={(v) => v + "%"} hint="units you get back" />
          <NumberField label="Refurb + reship" value={refurb} onChange={setRefurb} step={10} unit="$/recovered unit" />
          <Note>Recovery is the structural advantage over residential solar leasing: the collateral fits in a car. It is also
          the assumption with no market data behind it — nobody has run a recovery operation on 10,000 portable batteries.</Note>
        </div>
      </div>

      <div className="mb-5">
        <SectionTitle>Wholesale aggregation</SectionTitle>
        <div className="p-3 panel space-y-3">
          <Slider label="Minimum aggregation" value={minAggKw} onChange={setMinAggKw} min={20} max={1000} step={10} fmt={(v) => v + " kW"} />
          <div className="text-sm">
            <Row label="Deliverable per unit" value={`${deliverableKw.toFixed(2)} kW`} hint="peak-hour discharge" />
            <Row label="After dispatch success" value={`${(deliverableKw * dispatchSuccess / 100).toFixed(2)} kW`} />
            <Row label="Units needed to bid" value={fleet.unitsForAggMin.toLocaleString()} hint="in a single node/zone" />
            <Row label="Fleet capacity" value={`${Math.round(fleet.fleetKw).toLocaleString()} kW`} hint={`${fleet.inField.toLocaleString()} units still in the field after churn`} />
          </div>
          <Note tone={fleet.meetsAggMin ? "green" : "amber"}>
            {fleet.meetsAggMin
              ? `The fleet clears ${minAggKw} kW in aggregate — but the requirement is per pricing node, not nationwide. ${fleet.unitsForAggMin.toLocaleString()} units have to sit in the same zone before you can bid anything.`
              : `The fleet is below ${minAggKw} kW. No wholesale participation until it isn't.`}
            {" "}The 100 kW default approximates CAISO's Proxy Demand Resource minimum; confirm it against the current CAISO
            Business Practice Manual. This one constraint is why fleet density, not fleet size, drives go-to-market.
          </Note>
        </div>
      </div>
    </div>
  );
}
