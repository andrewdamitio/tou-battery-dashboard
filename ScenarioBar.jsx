// The distributor's customer, set once for every business view: their rate,
// the battery, their home, and how it connects.

import { Fragment } from "react";
import { PLANS, PLANS_BY_STATE, BATTERIES, BAT_CLASSES, HOME_PRESETS } from "./tariffs.js";
import { fm } from "./ui.jsx";

const CUSTOM_ID = PLANS.find((p) => p.custom).id;

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="text-xs font-medium text-zinc-500">{label}</span>
      {children}
    </label>
  );
}

export default function ScenarioBar({ m, showRate = true }) {
  const { bizPlan, bizHome } = m;
  return (
    <section aria-label="The customer" className="panel p-3 mb-6">
      <div className={`grid gap-3 sm:grid-cols-2 ${showRate ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        {showRate && (
          <Field label="Their rate">
            <select value={m.bizPlanId} onChange={(e) => m.chooseBiz(e.target.value)} className="field-select w-full">
              <option value={CUSTOM_ID}>The custom rate from Check one battery</option>
              {PLANS_BY_STATE.map((s) => (
                <Fragment key={s.st}>
                  <hr />
                  <optgroup label={s.n}>{s.plans.map((p) => <option key={p.id} value={p.id}>{p.n}{p.ev ? " – EV required" : ""}</option>)}</optgroup>
                </Fragment>
              ))}
            </select>
          </Field>
        )}
        <Field label="The battery">
          <select value={m.bizBatId} onChange={(e) => m.setBizBatId(e.target.value)} className="field-select w-full">
            {m.bizBatId === m.customBat.id && <option value={m.customBat.id}>Custom battery</option>}
            {BAT_CLASSES.map((c) => (
              <optgroup key={c.id} label={c.n}>
                {BATTERIES.filter((b) => b.ct === c.id).map((b) => <option key={b.id} value={b.id}>{b.n} – {b.kw} kWh, {fm(b.c)}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field label="Their home">
          <select value={m.bizHomeId} onChange={(e) => m.setBizHomeId(e.target.value)} className="field-select w-full">
            {HOME_PRESETS.map((h) => <option key={h.id} value={h.id}>{h.n}</option>)}
            <option value="mine">The home set up in the homeowner tools</option>
          </select>
        </Field>
        <Field label="How it connects">
          <select value={m.bizReach} onChange={(e) => m.setBizReach(e.target.value)} className="field-select w-full">
            <option value="outlet">Plugged in: runs what's plugged into it</option>
            <option value="home">Wired in: feeds the home's circuits</option>
          </select>
        </Field>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 mt-2.5 text-[13px] text-zinc-600">
        <span>{bizHome.desc ?? "Rate, appliances and bills as entered in the homeowner tools."}</span>
        {m.bizReach === "home" && (
          <label className="inline-flex items-center gap-2">
            Wiring it in costs
            <input type="number" min={0} step={100} value={m.bizInstall} onChange={(e) => m.setBizInstall(Math.max(0, +e.target.value || 0))} className="field w-24 py-1 tabular-nums" />
            <span className="text-zinc-500">paid by whoever owns it</span>
          </label>
        )}
        {showRate && bizPlan.fixed > 0 && (
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={m.bizOnPlan} onChange={(e) => m.setBizOnPlan(e.target.checked)} className="w-4 h-4 accent-blue-600" />
            Already on {bizPlan.n}, so its {fm(bizPlan.fixed)}/mo fee isn't the battery's cost
          </label>
        )}
        {showRate && bizPlan.ev && m.bizEvLoad === 0 && <span className="text-amber-800">{bizPlan.n} is for EV owners, and this home has no EV.</span>}
      </div>
    </section>
  );
}
