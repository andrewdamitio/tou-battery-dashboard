// A company owns the battery in the customer's home and shares the savings.

import { useState } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer, Legend } from "recharts";
import { DR_PROGRAMS } from "./tariffs.js";
import { LIFE } from "./useDashboard.js";
import {
  fm, fp, pct, Metric, Row, Slider, Note, NumberField, SectionTitle, PhaseLabel, BIND_TEXT,
  C, AXIS, GRID, TOOLTIP_STYLE, LEGEND, LEGEND_STYLE,
} from "./ui.jsx";

export default function OperatorTab({ m }) {
  const {
    plan, bat, eligible, opArb, dr, op, opAssetRows, eventDays, anyDrActive,
    drEnabled, setDrEnabled, drOverrides, setDrOverrides, cppEvents, setCppEvents, dispatchSuccess, setDispatchSuccess,
    bizModel, setBizModel, subFee, setSubFee, splitPct, setSplitPct, upfront, setUpfront,
    hwPct, setHwPct, cac, setCac, svcMo, setSvcMo, churn, setChurn, discount, setDiscount,
  } = m;
  const [ranking, setRanking] = useState(null);
  const runRanking = () => setRanking(m.rankForOperator());

  // Does each side of the deal actually make money?
  const dealHo = op.hoYr1 > 0;
  const dealOp = op.opIRR !== null && op.opIRR * 100 > discount;

  return (
    <div>
      <p className="text-[15px] text-zinc-600 mb-5 leading-relaxed">
        A company buys the battery at volume, places it in the home, and earns a share of the bill savings plus any
        demand-response (DR) payments. Like the owner's battery, it never exports.
      </p>

      {plan.cpp && (
        <div className="mb-4"><Note>
          <strong>CPP (critical peak pricing)</strong> behaves differently from every other program here. Event days
          are called the afternoon before, and the battery avoids the {plan.cpp.adder}¢/kWh adder by covering the
          load. That's bill avoidance, not a rebate, so nothing erodes and it stacks cleanly on daily TOU shaving. Only
          the avoided adder is counted; the enrollment discount isn't, since the household gets it with or without a
          battery.
        </Note></div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <Metric label="TOU savings" value={fm(opArb.usd)} sub="bill savings, incl. CPP" />
        <Metric label="DR revenue" value={fm(dr.total)} sub="to the operator" />
        <Metric label="Forfeited to erosion" value={fm(dr.foregone)} sub="baseline-basis only" positive={dr.foregone > 0 ? false : undefined} />
        <Metric label="Combined" value={fm(opArb.usd + dr.total)} positive={opArb.usd + dr.total > 0} />
      </div>

      <div className="mb-5">
        <SectionTitle>Programs</SectionTitle>
        <p className="text-xs text-zinc-400 mb-2 leading-relaxed">
          A tariff is the rate you're billed under, and you're on exactly one. Programs are optional overlays or side
          payments on top of it; you can stack several. Only programs available on {plan.n} ({plan.st}) are listed.
        </p>
        <div className="panel overflow-hidden">
          {DR_PROGRAMS.filter(eligible).map((p) => {
            const isCpp = p.id === "cpp";
            const item = isCpp ? null : dr.items.find((x) => x.id === p.id);
            const cppActive = isCpp && drEnabled.cpp;
            const badge = { baseline: ["Erodes", "bg-amber-100 text-amber-700"], avoidance: ["Stacks", "bg-green-100 text-green-700"], indirect: ["Indirect", "bg-zinc-200 text-zinc-600"] }[p.basis];
            return (
              <div key={p.id} className="border-b border-zinc-200 last:border-0 p-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="flex items-center gap-2 font-medium text-sm min-w-[200px] cursor-pointer text-zinc-900">
                    <input type="checkbox" checked={!!drEnabled[p.id]} onChange={(e) => setDrEnabled((v) => ({ ...v, [p.id]: e.target.checked }))} className="w-4 h-4" />
                    {p.id === "cpp" && plan.cpp ? `${plan.cpp.n} (critical peak pricing)` : p.n}
                  </label>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded uppercase tracking-wide font-medium ${badge[1]}`}>{badge[0]}</span>
                  {p.basis === "indirect" && drEnabled[p.id] && (
                    <span className="flex items-center gap-1 text-sm"><span className="text-zinc-400">$</span>
                      <input type="number" min={0} step={5} value={drOverrides[p.id] ?? 0} onChange={(e) => setDrOverrides((v) => ({ ...v, [p.id]: Math.max(0, +e.target.value || 0) }))} className="p-1 w-20 text-sm rounded border border-zinc-300 bg-white" />
                      <span className="text-zinc-400">/yr</span></span>
                  )}
                  <span className="ml-auto font-data text-sm font-medium text-green-700">
                    {isCpp ? (cppActive ? fm(opArb.cppUsd) + "/yr" : "—") : item ? fm(item.value) + "/yr" : "—"}
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">{p.note}</p>
                {isCpp && cppActive && (
                  <>
                    <p className="text-xs text-zinc-400 mt-1">Counted in TOU savings above, not DR revenue — it's a rate feature, not a third-party payment.</p>
                    <div className="mt-2">
                      <Slider label={`${plan.cpp.n} events/yr`} value={cppEvents ?? plan.cpp.ev} onChange={setCppEvents} min={plan.cpp.mn} max={plan.cpp.mx} fmt={(v) => v} hint={plan.cpp.src} />
                    </div>
                  </>
                )}
                {p.basis === "baseline" && (
                  <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                    Pays for measured reduction against a baseline built from your own recent non-event days. Daily shaving
                    drags that baseline down within about two weeks, and this battery shaves daily, so the program is shown
                    at its value under daily use{item && item.eroded > 0 ? ` — ${fm(item.gross)}/yr lost to erosion` : ": $0"}.
                  </p>
                )}
              </div>
            );
          })}
          {!DR_PROGRAMS.some(eligible) && (
            <p className="p-3 text-xs text-zinc-400 leading-relaxed">
              No program on this list is available on {plan.n} ({plan.st}) — see Export programs for what's
              available to a battery that can export.
            </p>
          )}
        </div>
      </div>

      <div className="mb-5">
        <SectionTitle>Dispatch strategy</SectionTitle>
        <div className="p-3 panel space-y-3">
          <Note>
            The battery shaves every peak day for TOU savings and never sits idle to protect a Peak Time Rebate or ELRP
            baseline. Idling can inflate those payments, but a battery that only pays off by not being used isn't worth
            buying, so that strategy isn't modeled. CPP is unaffected: it avoids a published price rather than earning
            a measured reduction.
          </Note>
          <Slider label="Dispatch success" value={dispatchSuccess} onChange={setDispatchSuccess} min={40} max={100} step={5} disabled={!anyDrActive} fmt={(v) => v + "%"} hint={anyDrActive ? "unplugged, moved, or low SoC at call time" : "no DR program active"} />
          <Note tone={anyDrActive ? "zinc" : "amber"}>
            {anyDrActive ? (
              <>Share of DR calls the fleet actually delivers; the rest are unplugged, moved, or too low on charge when
              the event fires. {eventDays > 0 && <>Of <strong>{eventDays} baseline-program event days/yr</strong>, about{" "}
              <strong>{Math.round((eventDays * dispatchSuccess) / 100)}</strong> are delivered at {dispatchSuccess}%. </>}
              This moves DR revenue and the CPP part of TOU savings; ordinary daily shaving is unaffected. Telemetry
              helps — state of charge and location let you target reliable accounts — but can't stop a customer taking
              the unit camping, so 100% is unrealistic. Planning ranges: <strong>60–70%</strong> with no telemetry;{" "}
              <strong>70–85%</strong> if the app can nudge customers before a call; <strong>85–95%</strong> with full
              telemetry and account targeting (default 95%). Replace with an observed rate once you have one.</>
            ) : (
              <>Grayed out: no DR program is enabled and eligible on {plan.n}. Check one in Programs above.</>
            )}
          </Note>
        </div>
      </div>

      <PhaseLabel sub="what the programs above are worth to each side">Result</PhaseLabel>

      <div className={`py-5 px-5 rounded-xl mb-5 ${dealHo && dealOp ? "bg-green-50" : "bg-red-50"}`}>
        <div className={`text-lg font-medium mb-1 ${dealHo && dealOp ? "text-green-700" : "text-red-600"}`}>
          {dealHo && dealOp ? `Clears on both sides — ${pct(op.opIRR)} unit IRR against a ${discount}% hurdle`
            : !dealHo ? "Homeowner loses money — nobody signs up"
            : `Unit IRR ${pct(op.opIRR)} is below the ${discount}% hurdle`}
        </div>
        <p className="text-sm text-zinc-600">
          {!dealHo
            ? `The offer costs the homeowner ${fm(-op.hoYr1)}/yr more than the battery saves them. Lower the fee or split, or pick a wider-spread tariff.`
            : `Homeowner nets ${fm(op.hoYr1)}/yr; operator NPV ${fm(op.opNPV)} per unit at ${discount}%.`}
          {plan.fixed > 0 && ` Homeowner figures are net of ${plan.n}'s ${fm(plan.fixed)}/mo plan premium (${fm(plan.fixed * 12)}/yr), on the assumption they switch onto this tariff for the battery.`}
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <Metric label="Unit IRR" value={pct(op.opIRR)} sub={`vs ${discount}% hurdle`} positive={dealOp} />
        <Metric label={`NPV @ ${discount}%`} value={fm(op.opNPV)} positive={op.opNPV > 0} />
        <Metric label="Payback (undiscounted)" value={op.opPayback === Infinity ? "Never" : op.opPayback.toFixed(1) + " yrs"} sub="flatters the deal — use IRR" />
        <Metric label="Homeowner yr 1" value={fp(op.hoYr1)} positive={dealHo} />
      </div>

      <div className="mb-5">
        <SectionTitle>Offer structure</SectionTitle>
        <div className="grid grid-cols-2 gap-2 mb-2">
          {[["sub", "Flat subscription", "Fixed monthly fee; homeowner keeps all bill savings. Predictable revenue, easy collections — but the homeowner carries performance risk and on a thin spread the fee exceeds the savings."],
            ["split", "Savings split", "No fixed fee; you bill a share of savings. The homeowner can't lose, which maximizes sign-ups — but revenue tracks utilization, and you're invoicing people for money they never saw leave their account."]].map(([id, t, b]) => (
            <button key={id} onClick={() => setBizModel(id)} className={`p-3 rounded-lg border text-xs leading-relaxed text-left transition-colors ${bizModel === id ? "border-blue-300 bg-blue-50" : "border-zinc-200"}`}>
              <div className="font-medium text-sm text-zinc-900 mb-1">{t}</div>
              <p className="text-zinc-500">{b}</p>
            </button>
          ))}
        </div>
        <div className="p-3 panel space-y-3">
          {bizModel === "sub"
            ? <Slider label="Monthly fee" value={subFee} onChange={setSubFee} min={0} max={50} fmt={(v) => "$" + v + "/mo"} />
            : <Slider label="Operator share" value={splitPct} onChange={setSplitPct} min={30} max={90} step={5} fmt={(v) => v + "%"} hint={`homeowner keeps ${100 - splitPct}%`} />}
          <NumberField label="Homeowner upfront" value={upfront} onChange={setUpfront} step={50} unit="deposit / activation fee" />
        </div>
      </div>

      <div className="mb-5">
        <SectionTitle>Operator costs and capital</SectionTitle>
        <div className="p-3 panel space-y-3">
          <Slider label="Hardware cost" value={hwPct} onChange={setHwPct} min={30} max={100} step={5} fmt={(v) => v + "% = " + fm(op.hw)} hint="of retail" />
          <NumberField label="Acquisition + deploy" value={cac} onChange={setCac} step={25} unit="$/unit" />
          <NumberField label="Servicing + software" value={svcMo} onChange={setSvcMo} step={1} unit="$/unit/mo" />
          <Slider label="Annual churn" value={churn} onChange={setChurn} min={0} max={30} fmt={(v) => v + "%"} />
          <Slider label="Discount rate" value={discount} onChange={setDiscount} min={4} max={25} fmt={(v) => v + "%"} hint="cost of capital" />
          <Note>
            The discount rate doesn't change Unit IRR, which depends only on the cash flows. It moves{" "}
            <strong>NPV</strong> ({fm(op.opNPV)} above) and the pass/fail verdict, which compares IRR against this hurdle.
          </Note>
        </div>
      </div>

      <div className="mb-5">
        <SectionTitle>Cumulative cash — both sides, per unit</SectionTitle>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={op.opCum.map((v, i) => ({ year: "Y" + i, Operator: Math.round(v), Homeowner: Math.round(op.hoCum[i]) }))} margin={{ top: 5, right: 5, left: 0, bottom: 5 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="year" {...AXIS} />
            <YAxis {...AXIS} tickFormatter={(v) => fm(v)} />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fm(v)} />
            <Legend wrapperStyle={LEGEND_STYLE} {...LEGEND} />
            <ReferenceLine y={0} stroke={C.zero} strokeWidth={1.5} strokeDasharray="6 4" />
            <Line isAnimationActive={false} type="linear" dataKey="Operator" stroke={C.operator} strokeWidth={2} dot={{ r: 4, fill: C.operator, stroke: "#fff", strokeWidth: 2 }} />
            <Line isAnimationActive={false} type="linear" dataKey="Homeowner" stroke={C.battery} strokeWidth={2} dot={{ r: 4, fill: C.battery, stroke: "#fff", strokeWidth: 2 }} />
          </LineChart>
        </ResponsiveContainer>
        <div className="mt-2 p-3 panel text-sm">
          {opAssetRows.filter((r) => r.replaced).map((r) => (
            <Row key={r.y} label={`Replacement booked — year ${r.y}`} value={fm(r.replaceCost * hwPct / 100)} hint="cycle life exhausted" />
          ))}
          <Row label="Capacity remaining at Y10" value={`${(opAssetRows[LIFE - 1]?.capFrac * 100).toFixed(0)}%`} />
          <Row label="Cumulative equivalent cycles" value={Math.round(opAssetRows[LIFE - 1]?.cumCycles || 0).toLocaleString()} hint={`rated ${bat.cyc.toLocaleString()}`} />
        </div>
      </div>

      <div className="mb-5">
        <SectionTitle aside={<button type="button" onClick={runRanking} className="px-3 py-1.5 text-sm font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700">Rank batteries</button>}>
          Best battery for this offer
        </SectionTitle>
        <p className="text-xs text-zinc-500 mb-3 leading-relaxed">
          Ranks every battery by the operator's NPV under the offer above, next to what a homeowner buying the same unit at list
          price would net at the same {discount}% hurdle. The ranking uses the inputs as they were when you pressed the button.
        </p>
            {ranking && (() => {
              const opWinners = ranking.filter((r) => r.opNpv > 0);
              const hoWinners = ranking.filter((r) => r.hoNpv > 0);
              const top = ranking[0];
              const hoTop = [...ranking].sort((a, b) => b.hoNpv - a.hoNpv)[0];
              return (
                <div>
                  <div className={`p-3 rounded-lg mb-2 text-xs leading-relaxed ${opWinners.length ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-800"}`}>
                    {opWinners.length
                      ? <><strong>{top.bat.n}</strong> is the operator's best pick — NPV {fm(top.opNpv)}, payback {top.opPayback === Infinity ? "never" : top.opPayback.toFixed(1) + " yrs"}. {opWinners.length} of {ranking.length} clear the {discount}% hurdle for the operator.</>
                      : <><strong>Nothing clears the {discount}% hurdle for the operator.</strong> {top.bat.n} is the least-bad at {fm(top.opNpv)}.</>}
                    {" "}For a homeowner at retail, {hoWinners.length
                      ? <>{hoWinners.length} of {ranking.length} clear it, best is <strong>{hoTop.bat.n}</strong> at {fm(hoTop.hoNpv)}{hoTop.bat.id !== top.bat.id ? " — a different pick than the operator's" : ""}.</>
                      : <>nothing clears it, which is the usual result at retail prices.</>}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead><tr className="text-zinc-400 text-left">
                        <th className="py-1 pr-2 font-medium">Unit</th>
                        <th className="py-1 px-2 font-medium text-right">Op cost</th>
                        <th className="py-1 px-2 font-medium text-right">Op NPV</th>
                        <th className="py-1 px-2 font-medium text-right">Op payback</th>
                        <th className="py-1 px-2 font-medium text-right">Ho NPV</th>
                        <th className="py-1 px-2 font-medium text-right">Ho payback</th>
                        <th className="py-1 pl-2 font-medium">Limited by</th>
                      </tr></thead>
                      <tbody>
                        {ranking.map((r, i) => (
                          <tr key={r.bat.id} onClick={() => m.setBatId(r.bat.id)} className={`cursor-pointer border-t border-zinc-200 ${r.bat.id === bat.id ? "bg-blue-50" : "hover:bg-white"}`}>
                            <td className="py-1.5 pr-2">
                              <span className="text-zinc-400 mr-1.5">{i + 1}</span>
                              <span className="font-medium text-zinc-800">{r.bat.n}</span>
                              {r.eolYear && <span className="ml-1.5 text-[10px] text-red-600">replace y{r.eolYear}</span>}
                              {r.bat.id === hoTop.bat.id && r.bat.id !== top.bat.id && <span className="ml-1.5 text-[10px] text-blue-500"><i className="ti ti-star-filled" /> homeowner's pick</span>}
                            </td>
                            <td className="py-1.5 px-2 text-right font-data text-zinc-500">{fm(r.opCost)}</td>
                            <td className={`py-1.5 px-2 text-right font-data font-medium ${r.opNpv > 0 ? "text-green-700" : "text-red-600"}`}>{fp(r.opNpv)}</td>
                            <td className="py-1.5 px-2 text-right font-data text-zinc-500">{r.opPayback === Infinity ? "—" : r.opPayback.toFixed(1)}</td>
                            <td className={`py-1.5 px-2 text-right font-data font-medium ${r.hoNpv > 0 ? "text-green-700" : "text-red-600"}`}>{fp(r.hoNpv)}</td>
                            <td className="py-1.5 px-2 text-right font-data text-zinc-500">{r.hoPayback === Infinity ? "—" : r.hoPayback.toFixed(1)}</td>
                            <td className="py-1.5 pl-2 text-zinc-400">{BIND_TEXT[r.binding][0]}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-zinc-400 mt-2">Click any row to load that unit. Note how often the cheapest unit wins: the extra kWh in a larger pack never get used in a home without the peak-hour load to empty them.</p>
                </div>
              );
            })()}
      </div>
    </div>
  );
}
