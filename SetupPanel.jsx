// The owner's inputs: rate, battery, home, and how the battery is run.

import { Fragment, useState } from "react";
import { PLANS, PLANS_BY_STATE, BATTERIES, BAT_CLASSES, APPLIANCE_CATS, MONTHS, baselineKw } from "./tariffs.js";
import { servabilityFailure, deliverableKwh, DEFAULT_SYS } from "./model.js";
import { EV_CAT, LIFE } from "./useDashboard.js";
import { fm, fp, Row, Slider, Note, Segmented, Check } from "./ui.jsx";

const CUSTOM_PLAN_ID = PLANS.find((p) => p.custom).id;
const num = (v, lo = 0, hi = Infinity) => Math.min(hi, Math.max(lo, +v || 0));

// Starting points only; every count stays editable.
const PRESETS = [
  { id: "apt", n: "Apartment", sq: 800, counts: { wac: 1, tv: 1, mw: 1, pc: 1 } },
  { id: "fam", n: "Family home", sq: 2000, counts: { cac: 1, xfr: 1, fan: 2, tv: 2, pc: 1, mw: 1, dw: 1, ws: 1, dr: 1, ov: 1 } },
  { id: "all", n: "All-electric", sq: 2200, counts: { cac: 1, hp: 1, wh: 1, xfr: 1, tv: 2, pc: 1, mw: 1, dw: 1, ws: 1, dr: 1, ck: 1, ov: 1, e2: 1 } },
];

function Section({ title, children }) {
  return (
    <section className="p-4 border-b border-zinc-200 last:border-0">
      <h2 className="text-[15px] font-semibold text-zinc-900 mb-2.5">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}
function More({ label, children, open }) {
  return (
    <details open={open} className="text-sm">
      <summary className="text-[13px] font-medium text-blue-700 hover:text-blue-900 w-fit">{label}</summary>
      <div className="mt-2.5 space-y-3">{children}</div>
    </details>
  );
}
function Num({ label, value, onChange, ...rest }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="field-label">{label}</span>
      <input type="number" value={value} onChange={(e) => onChange(e.target.value)} className="field w-full tabular-nums" {...rest} />
    </label>
  );
}

// ---------------------------------------------------------------------------

function RateSection({ m }) {
  const { plan, custom, setCustom } = m;
  const set = (k, v) => setCustom((p) => ({ ...p, [k]: v }));
  return (
    <Section title="Your rate">
      <select aria-label="Rate plan" value={m.planId} onChange={(e) => m.choosePlan(e.target.value)} className="w-full field-select">
        <option value={CUSTOM_PLAN_ID}>Enter my own rate</option>
        {PLANS_BY_STATE.map((s) => (
          <Fragment key={s.st}>
            <hr />
            <optgroup label={s.n}>
              {s.plans.map((p) => <option key={p.id} value={p.id}>{p.n}{p.ev ? " – EV required" : ""}</option>)}
            </optgroup>
          </Fragment>
        ))}
      </select>

      {plan.custom ? (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <Num label="Summer peak, ¢" min={0} value={custom.rPeakS} onChange={(v) => set("rPeakS", num(v))} />
            <Num label="Summer off-peak, ¢" min={0} value={custom.rOffS} onChange={(v) => set("rOffS", num(v))} />
            <Num label="Winter peak, ¢" min={0} value={custom.rPeakW} onChange={(v) => set("rPeakW", num(v))} />
            <Num label="Winter off-peak, ¢" min={0} value={custom.rOffW} onChange={(v) => set("rOffW", num(v))} />
            <Num label="Peak starts (0–23)" min={0} max={23} value={custom.peakStart} onChange={(v) => set("peakStart", Math.round(num(v, 0, 23)))} />
            <Num label="Peak ends (0–23)" min={0} max={23} value={custom.peakEnd} onChange={(v) => set("peakEnd", Math.round(num(v, 0, 23)))} />
            <Num label="Plan fee, $/mo" min={0} value={custom.fixed} onChange={(v) => set("fixed", num(v))} />
          </div>
          <Check checked={custom.weekdayOnly} onChange={(v) => set("weekdayOnly", v)}>Peak prices on weekdays only</Check>
          {custom.peakStart === custom.peakEnd && <Note tone="amber">Peak starts and ends at the same hour, so this is a flat rate and there's nothing to save. Set them apart.</Note>}
          <Check checked={custom.cppOn} onChange={(v) => set("cppOn", v)}>This rate has critical peak pricing (CPP) days</Check>
          {custom.cppOn && (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 col-span-2"><span className="field-label">Name</span>
                <input type="text" value={custom.cppName} onChange={(e) => set("cppName", e.target.value)} className="field" /></label>
              <Num label="Extra ¢/kWh on those days" min={0} value={custom.cppAdder} onChange={(v) => set("cppAdder", num(v))} />
              <Num label="Usual days a year" min={custom.cppEvMin} max={custom.cppEvMax} value={custom.cppEvDefault} onChange={(v) => setCustom((p) => ({ ...p, cppEvDefault: num(v, p.cppEvMin, p.cppEvMax) }))} />
              <Num label="Fewest days" min={1} value={custom.cppEvMin} onChange={(v) => setCustom((p) => { const mn = num(v, 1); return { ...p, cppEvMin: mn, cppEvMax: Math.max(mn, p.cppEvMax), cppEvDefault: Math.max(mn, p.cppEvDefault) }; })} />
              <Num label="Most days" min={custom.cppEvMin} value={custom.cppEvMax} onChange={(v) => setCustom((p) => { const mx = num(v, p.cppEvMin); return { ...p, cppEvMax: mx, cppEvDefault: Math.min(mx, p.cppEvDefault) }; })} />
            </div>
          )}
        </>
      ) : (
        <div>
          <Row label="Peak hours" value={plan.phLabel} />
          <Row label="Summer" value={`${plan.s.rPeak}¢ peak, ${plan.s.superOff ? plan.s.rSuperOff : plan.s.rOff}¢ cheapest`} />
          <Row label="Winter" value={`${plan.w.rPeak}¢ peak, ${plan.w.superOff ? plan.w.rSuperOff : plan.w.rOff}¢ cheapest`} />
          {plan.fixed > 0 && <Row label="Plan fee" value={`$${plan.fixed}/mo`} />}
          <Row label="Rates as of" value={plan.asOf} />
        </div>
      )}

      {plan.approx && <p className="text-xs text-amber-800 leading-relaxed">Simplified to fixed peak and off-peak blocks. The real rate has more detail, so treat savings as approximate.</p>}
      {plan.ev && m.evLoad === 0 && <Note tone="amber">This rate is only for homes with an EV. Add EV charging under Your home, or the result describes a home that couldn't sign up.</Note>}
      {plan.fixed > 0 && (
        <Check checked={m.onPlan} onChange={m.setOnPlan}>
          I'm already on this plan
          <span className="block text-xs text-zinc-500">If not, the {fm(plan.fixed)}/mo fee is counted against the battery.</span>
        </Check>
      )}
      {plan.cpp && (
        <>
          <Check checked={m.custCppOn} onChange={m.setCustCppOn}>
            Enroll in {plan.cpp.n}
            <span className="block text-xs text-zinc-500 leading-relaxed">
              Critical peak pricing: a small year-round discount in exchange for paying {plan.cpp.adder}¢/kWh extra on a few
              announced days. A charged battery skips the extra. The discount itself isn't counted.
            </span>
          </Check>
          {m.custCppOn && <Slider stack label="Event days a year" value={m.custCppEvents ?? plan.cpp.ev} onChange={m.setCustCppEvents} min={plan.cpp.mn} max={plan.cpp.mx} hint={plan.cpp.src} />}
        </>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------------

function BatterySection({ m, onCompare }) {
  const { bat, customBat, setCustomBat } = m;
  const [best, setBest] = useState(null);
  const findBest = () => {
    const ranked = m.rankForOwner();
    m.setBatId(ranked[0].bat.id);
    setBest({ key: m.setupKey, id: ranked[0].bat.id, net: ranked[0].npv, count: ranked.length });
  };
  // Only claim "best" while it's still the selected unit in the same setup.
  const showBest = best && best.id === bat.id && best.key === m.setupKey;
  const setB = (k, v) => setCustomBat((p) => ({ ...p, [k]: v }));
  return (
    <Section title="Your battery">
      <div className="flex gap-2">
      <select aria-label="Battery" value={m.batId} onChange={(e) => m.setBatId(e.target.value)} className="flex-1 field-select">
        <option value={customBat.id}>Enter my own battery</option>
        {BAT_CLASSES.map((c) => (
          <optgroup key={c.id} label={c.n}>
            {BATTERIES.filter((b) => b.ct === c.id).map((b) => <option key={b.id} value={b.id}>{b.n} – {b.kw} kWh, {b.vo}V</option>)}
          </optgroup>
        ))}
      </select>
      <button type="button" onClick={findBest} className="px-3 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap">Find best</button>
      </div>
      <p role="status" className="text-[13px] text-zinc-600 leading-relaxed">
        {!showBest ? `Find best picks the battery that leaves you with the most money after ${LIFE} years in this setup.`
          : best.net > 0 ? <><strong className="font-semibold text-zinc-900">Best of {best.count} for this setup:</strong> {fp(best.net)} after {LIFE} years.</>
          : <><strong className="font-semibold text-zinc-900">None of the {best.count} pays for itself here.</strong> This one comes closest, at {fp(best.net)} after {LIFE} years.</>}
      </p>

      <label className="flex items-center justify-between gap-3 text-sm">
        <span className="text-zinc-600">Price you'd pay</span>
        <span className="flex items-center gap-2">
          {m.prices[bat.id] != null && m.prices[bat.id] !== bat.c && (
            <button type="button" onClick={() => m.setPrices((p) => { const n = { ...p }; delete n[bat.id]; return n; })} className="text-xs text-blue-700 underline underline-offset-2">list {fm(bat.c)}</button>
          )}
          <span className="text-zinc-500">$</span>
          <input type="number" min={0} step={50} value={m.price} onChange={(e) => { const v = num(e.target.value); m.setPrices((p) => ({ ...p, [bat.id]: v })); }} className="field w-24 tabular-nums" />
        </span>
      </label>

      {bat.custom ? (
        <div className="grid grid-cols-2 gap-2.5">
          <Num label="Capacity, kWh" min={0.1} step={0.1} value={customBat.kw} onChange={(v) => setB("kw", num(v, 0, 100))} />
          <Num label="Output, kW" min={0.1} step={0.1} value={customBat.pw} onChange={(v) => setCustomBat((p) => { const pw = num(v, 0, 100); return { ...p, pw, sg: pw * 2 }; })} />
          <Num label="Charging speed, kW" min={0.1} step={0.1} value={customBat.ck} onChange={(v) => setB("ck", num(v, 0, 100))} />
          <Num label="Rated cycles" min={100} step={100} value={customBat.cyc} onChange={(v) => setB("cyc", num(v, 1))} />
          <label className="flex flex-col gap-1"><span className="field-label">Outlet</span>
            <select value={customBat.vo} onChange={(e) => setB("vo", +e.target.value)} className="field"><option value={120}>120V</option><option value={240}>240V</option></select></label>
        </div>
      ) : (
        <div>
          <Row label="Delivers per charge" value={`${deliverableKwh(bat, m.sys).toFixed(2)} kWh`} hint={`of ${bat.kw} rated`} />
          <Row label="Output" value={`${bat.pw} kW at ${bat.vo}V`} />
          <Row label="Time to recharge" value={`${(deliverableKwh(bat, m.sys) / m.sys.rte / bat.ck).toFixed(1)} hrs`} hint={`at ${bat.ck} kW`} />
          <Row label="Rated life" value={`${bat.cyc.toLocaleString()} cycles`} hint={bat.chem} />
        </div>
      )}
      <button type="button" onClick={onCompare} className="text-[13px] font-medium text-blue-700 hover:text-blue-900">Compare all {BATTERIES.length} batteries in your home</button>
    </Section>
  );
}

// ---------------------------------------------------------------------------

function Appliances({ m }) {
  const [open, setOpen] = useState({ 1: true });
  const setCount = (id, delta) => m.setCounts((prev) => {
    const nv = Math.max(0, Math.min(6, (prev[id] || 0) + delta));
    const next = { ...prev };
    if (nv === 0) delete next[id]; else next[id] = nv;
    return next;
  });
  const wholeHome = m.sys.reach === "home";
  const needsEv = m.plan.ev && m.evLoad === 0;
  return (
    <div className="border border-zinc-200 rounded-lg divide-y divide-zinc-200">
      {APPLIANCE_CATS.map((cat, ci) => {
        const n = cat.i.reduce((s, a) => s + (m.counts[a.id] || 0), 0);
        const isOpen = open[ci] ?? (ci === EV_CAT && m.plan.ev);
        return (
          <div key={cat.t}>
            <button type="button" aria-expanded={!!isOpen} onClick={() => setOpen((p) => ({ ...p, [ci]: !isOpen }))} className="w-full flex items-center gap-2 px-3 py-2.5 text-[13px] font-medium text-zinc-700 hover:bg-zinc-50">
              <i className={`ti ti-chevron-right text-[14px] text-zinc-400 transition-transform ${isOpen ? "rotate-90" : ""}`} aria-hidden="true" />
              {cat.t}
              <span className={`ml-auto text-xs font-normal ${ci === EV_CAT && needsEv ? "text-amber-800" : "text-zinc-500"}`}>{ci === EV_CAT && needsEv ? "needed for this rate" : n || ""}</span>
            </button>
            {isOpen && (
              <div className="px-3 pb-2.5">
                {ci === EV_CAT && m.evLoad > 0 && (
                  <div className="mb-2"><Segmented label="EV charging schedule" value={m.evTimer} onChange={m.setEvTimer} options={[[false, "Plugs in on arrival"], [true, "Runs on a timer"]]} /></div>
                )}
                {cat.i.map((a) => {
                  const q = m.counts[a.id] || 0;
                  const kwRun = a.szf ? a.szf(m.sq) : a.kwRun;
                  const fail = wholeHome ? null : servabilityFailure(a, kwRun, a.sgMult ? kwRun * a.sgMult : a.sg, m.bat);
                  return (
                    <div key={a.id} className="py-1.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 min-w-0 text-[13px] leading-tight">
                          <span className={q ? "font-medium text-zinc-900" : "text-zinc-700"}>{a.n}</span>
                          <span className="block text-xs text-zinc-500">{kwRun.toFixed(kwRun < 1 ? 2 : 1)} kW, {a.hrsDay} hrs a day</span>
                        </div>
                        <button type="button" aria-label={`Remove one ${a.n}`} disabled={!q} onClick={() => setCount(a.id, -1)} className="w-7 h-7 rounded-md border border-zinc-300 disabled:opacity-35 hover:bg-zinc-50">−</button>
                        <span className="w-4 text-center text-sm font-medium tabular-nums">{q}</span>
                        <button type="button" aria-label={`Add one ${a.n}`} onClick={() => setCount(a.id, 1)} className="w-7 h-7 rounded-md border border-zinc-300 hover:bg-zinc-50">+</button>
                      </div>
                      {q > 0 && fail && <p className="text-xs text-amber-800 mt-0.5">Battery can't run this: {fail}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Calibration({ m }) {
  const { calibMode, monthlyActual, setMonthlyActual, monthlyActualByTier, setMonthlyActualByTier } = m;
  const filled = Object.keys(calibMode === "total" ? monthlyActual : monthlyActualByTier).length;
  return (
    <div className="space-y-2.5">
      <p className="text-[13px] text-zinc-500 leading-relaxed">
        Enter kWh from your bills. Grey numbers are estimates and stay in use wherever you leave a blank. Your appliance list
        still sets the hour-by-hour pattern.
      </p>
      <Segmented label="Bill detail" value={calibMode} onChange={m.setCalibMode} options={[["total", "Monthly total"], ["periods", "By rate period"]]} />
      {calibMode === "total" ? (
        <div className="grid grid-cols-3 gap-2">
          {MONTHS.map((mo, i) => (
            <Num key={mo} label={mo} min={0} step={10} value={monthlyActual[i] ?? ""} placeholder={Math.round(m.impliedMonthlyKwh[i])}
              onChange={(v) => setMonthlyActual((p) => { const n = { ...p }; if (v === "") delete n[i]; else n[i] = num(v); return n; })} />
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {MONTHS.map((mo, mi) => (
            <fieldset key={mo} className="p-2.5 rounded-lg border border-zinc-200">
              <legend className="text-xs font-medium text-zinc-700 px-1">{mo}</legend>
              <div className="grid grid-cols-2 gap-2">
                {m.ratePeriods[mi].map((tier, ti) => (
                  <Num key={ti} label={`${tier.label}, ${tier.rate}¢`} min={0} step={5} value={monthlyActualByTier[mi]?.[ti] ?? ""} placeholder={Math.round(m.impliedTierKwh[mi][ti])}
                    onChange={(v) => setMonthlyActualByTier((p) => {
                      const n = { ...p, [mi]: { ...(p[mi] || {}) } };
                      if (v === "") delete n[mi][ti]; else n[mi][ti] = num(v);
                      if (!Object.keys(n[mi]).length) delete n[mi];
                      return n;
                    })} />
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      )}
      {filled > 0 && <p className="text-xs text-zinc-500">{filled} of 12 months use your numbers.</p>}
    </div>
  );
}

function HomeSection({ m }) {
  const yearly = m.impliedMonthlyKwh.reduce((a, b) => a + b, 0);
  return (
    <Section title="Your home">
      <Segmented label="How to enter usage" value={m.loadInputMode} onChange={m.setLoadInputMode} options={[["appliances", "Appliances"], ["calibrate", "From my bills"]]} />
      {m.loadInputMode === "calibrate" ? <Calibration m={m} /> : (
        <>
          <div className="flex items-center gap-2 flex-wrap text-[13px]">
            <span className="text-zinc-500">Start from</span>
            {PRESETS.map((p) => (
              <button key={p.id} type="button" onClick={() => { m.setSq(p.sq); m.setCounts(p.counts); }} className="px-2.5 py-1 rounded-full border border-zinc-300 text-zinc-700 hover:border-zinc-500">{p.n}</button>
            ))}
          </div>
          <Slider stack label="Home size" value={m.sq} onChange={m.setSq} min={400} max={3500} step={50} fmt={(v) => v.toLocaleString() + " sq ft"}
            hint={`Sets the always-on use (fridge, lights, standby): about ${Math.round(baselineKw(m.sq) * 1000)} watts on average.`} />
          <Appliances m={m} />
          <p className="text-[13px] text-zinc-500">Adds up to about <strong className="font-medium text-zinc-900">{Math.round(yearly / 12).toLocaleString()} kWh a month</strong>.</p>
        </>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------------

// The two ways a battery's power reaches the home. Never both at once.
const CONNECTIONS = [
  {
    id: "outlet", title: "Runs what's plugged into it",
    how: "Appliances plug into the battery, and the battery plugs into the wall.",
    why: [
      "Any portable unit can do this today, with no electrician and nothing to ask the utility.",
      "It can't export: its power only goes to the devices plugged into it.",
      "It saves only while those devices are running. Central AC, built-in lights, and anything else hardwired don't count, so a big battery can easily go half used.",
    ],
  },
  {
    id: "home", title: "Feeds the home's wiring",
    how: "The battery pushes power into your home's circuits, and it offsets whatever is running anywhere in the house.",
    why: [
      "Every appliance counts, hardwired ones included, so a larger battery has more use to cover.",
      "It could export if nothing held it back. It needs a sensor at the meter that keeps its output below what the home is using.",
      "It takes a unit designed and certified to connect to house wiring, and often utility approval. Many portable power stations aren't, so check before counting on this number.",
    ],
    warn: "Never connect an ordinary power station's output to a wall outlet. It can electrocute someone or start a fire.",
  },
];

function RunSection({ m }) {
  const { sys, setSys, savingsByReach } = m;
  const set = (k, v) => setSys((p) => ({ ...p, [k]: v }));
  const whole = sys.reach === "home";
  const gap = savingsByReach.home - savingsByReach.outlet;
  return (
    <Section title="How it runs">
      <fieldset className="space-y-2">
        <legend className="text-[13px] text-zinc-500 leading-relaxed mb-2">
          Without exporting, a battery only earns by replacing power you're using. How it connects decides how much of that use it can reach.
        </legend>
        {CONNECTIONS.map((c) => {
          const on = sys.reach === c.id;
          return (
            <div key={c.id} className={`rounded-lg border ${on ? "border-blue-600 ring-1 ring-blue-600 bg-blue-50/50" : "border-zinc-300 hover:border-zinc-500"}`}>
              <label className="flex items-start gap-2.5 p-3 cursor-pointer">
                <input type="radio" name="reach" checked={on} onChange={() => set("reach", c.id)} className="w-4 h-4 mt-0.5 accent-blue-600 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-3 text-sm font-medium text-zinc-900">
                    {c.title}<span className="tabular-nums whitespace-nowrap">{fm(savingsByReach[c.id])}/yr</span>
                  </span>
                  <span className="block text-[13px] text-zinc-600 leading-relaxed mt-0.5">{c.how}</span>
                </span>
              </label>
              {on && (
                <div className="px-3 pb-3 text-[13px] text-zinc-600 leading-relaxed">
                  <p className="font-medium text-zinc-900 mb-1">Why it matters</p>
                  <ul className="list-disc pl-4 space-y-1.5">{c.why.map((t) => <li key={t}>{t}</li>)}</ul>
                  {c.warn && <p className="mt-2.5 text-red-800">{c.warn}</p>}
                </div>
              )}
            </div>
          );
        })}
      </fieldset>
      <p className="text-[13px] text-zinc-600 leading-relaxed">
        {Math.abs(gap) < 1
          ? "In this setup both come out the same: the battery runs out before reach becomes the limit, or the rate leaves nothing to save."
          : gap > 0
            ? <>Reaching the whole home is worth <strong className="font-semibold text-zinc-900">{fm(gap)} a year</strong> more with this battery.</>
            : <>Plugging in is worth {fm(-gap)} a year more here, because the zero-export margin holds back some output.</>}
      </p>
      {!whole && (
        <Slider stack label="Always-on use plugged into it" value={Math.round(sys.baseReach * 100)} onChange={(v) => set("baseReach", v / 100)} min={0} max={100} step={5} fmt={(v) => v + "%"}
          hint="The fridge, router, and electronics can be; built-in lights can't. 50% is a starting guess. Every plug-in appliance you list is also assumed to run from the battery." />
      )}
      <More label="Advanced assumptions">
        {whole && (
          <Slider stack label="Zero-export margin" value={Math.round(sys.bufferKw * 1000)} onChange={(v) => set("bufferKw", v / 1000)} min={0} max={300} step={10} fmt={(v) => v + " W"}
            hint="Grid power the battery always leaves running, so nothing spills out when a load switches off." />
        )}
        <Slider stack label="Kept for outages" value={Math.round(sys.reserve * 100)} onChange={(v) => set("reserve", v / 100)} min={0} max={80} step={5} fmt={(v) => v + "%"}
          hint="Charge held back as backup. It never earns anything." />
        <Slider stack label="Round-trip efficiency" value={Math.round(sys.rte * 100)} onChange={(v) => set("rte", v / 100)} min={60} max={98} fmt={(v) => v + "%"}
          hint="Share of the power you put in that comes back out." />
        <Slider stack label="Electricity price growth" value={m.rateGrowth} onChange={m.setRateGrowth} min={0} max={10} step={0.5} fmt={(v) => v + "%/yr"}
          hint="Rising rates widen the gap you save on. 0% is the cautious case." />
        <button type="button" onClick={() => { setSys((p) => ({ ...DEFAULT_SYS, reach: p.reach })); m.setRateGrowth(0); }} className="text-[13px] text-blue-700 underline underline-offset-2">Restore defaults</button>
      </More>
    </Section>
  );
}

export default function SetupPanel({ m, onCompare }) {
  return (
    <div className="panel">
      <RateSection m={m} />
      <BatterySection m={m} onCompare={onCompare} />
      <HomeSection m={m} />
      <RunSection m={m} />
    </div>
  );
}
