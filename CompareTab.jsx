// The owner's home held fixed while the battery, then the rate, is swapped.

import { useMemo, useState } from "react";
import { PLANS, PLANS_BY_STATE } from "./tariffs.js";
import { comparePlans } from "./model.js";
import { LIFE } from "./useDashboard.js";
import { fm, fp, payback as paybackText, BIND_TEXT, C, SectionTitle, Segmented } from "./ui.jsx";

const TH = ({ children, left }) => <th className={`py-2 px-3 font-medium whitespace-nowrap ${left ? "text-left" : "text-right"}`}>{children}</th>;
const TD = ({ children, left, className = "" }) => <td className={`py-2 px-3 ${left ? "text-left" : "text-right whitespace-nowrap"} ${className}`}>{children}</td>;

function Bar({ v, max }) {
  return (
    <div className="h-2 w-full min-w-[80px] rounded-full bg-zinc-100">
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, (100 * v) / Math.max(1, max))}%`, background: C.battery }} />
    </div>
  );
}
const netClass = (v) => (v > 0 ? "text-green-700 font-medium" : "text-red-600 font-medium");
const rowClass = (on) => `border-t border-zinc-100 ${on ? "bg-blue-50" : "hover:bg-zinc-50"}`;

function Pick({ on, onClick, children }) {
  return (
    <button type="button" onClick={onClick} className="text-left font-medium text-zinc-900 hover:text-blue-700 hover:underline underline-offset-2">
      {children}{on && <span className="ml-2 text-xs font-normal text-blue-700">selected</span>}
    </button>
  );
}

export default function CompareTab({ m, onPick }) {
  const { rankForOwner, rateGrowth, plan, bat, price, sys, counts, sq, applianceOverrides, monthlyTotals, custCppOn, onPlan } = m;

  const units = useMemo(rankForOwner, [rankForOwner]);

  const rates = useMemo(() => comparePlans({
    plans: PLANS.filter((p) => !p.custom), bat, counts, sq, applianceOverrides, years: LIFE,
    price, rateGrowth: rateGrowth / 100, cppOn: custCppOn, currentPlanId: onPlan ? plan.id : null, monthlyActual: monthlyTotals, sys,
  }), [bat, counts, sq, applianceOverrides, price, rateGrowth, custCppOn, onPlan, plan.id, monthlyTotals, sys]);

  // By state: one section per state, A-Z, best rate first inside each.
  const [byState, setByState] = useState(true);
  const groups = byState
    ? PLANS_BY_STATE.map((s) => ({ key: s.st, title: s.n, rows: rates.filter((r) => r.plan.st === s.st) }))
    : [{ key: "all", rows: rates }];

  const top = units[0];
  const winners = units.filter((u) => u.npv > 0).length;
  const maxUnit = Math.max(...units.map((u) => u.yr1));
  const maxRate = Math.max(...rates.map((r) => r.saved));
  const paying = rates.filter((r) => r.net > 0).length;

  return (
    <div>
      <section className="mb-12">
        <h1 className="text-[26px] leading-tight font-semibold tracking-tight mb-1.5">
          {top.npv > 0 ? <>{top.bat.n} earns the most in your home: {fm(top.npv)} over {LIFE} years</> : "No battery here earns back its price in your home"}
        </h1>
        <p className="text-[15px] text-zinc-600 leading-relaxed max-w-[720px] mb-4">
          Every battery, in your home on {plan.n}, ranked by what you'd have after {LIFE} years once its price is paid.{" "}
          Assumes each one {sys.reach === "home" ? "feeds your home's wiring, which not all of them can do" : "runs only what's plugged into it"}. {winners} of {units.length} come out ahead. Bigger isn't better unless your peak-hour use is big enough to empty it.
        </p>
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-[13px] text-zinc-500"><tr>
              <TH left>Battery</TH><TH>Size</TH><TH>Price</TH><TH left>Saves in year 1</TH><TH /><TH>Payback</TH><TH>After {LIFE} years</TH><TH left>Held back by</TH>
            </tr></thead>
            <tbody>
              {units.map((u) => (
                <tr key={u.bat.id} className={rowClass(u.bat.id === bat.id)}>
                  <TD left><Pick on={u.bat.id === bat.id} onClick={() => { m.setBatId(u.bat.id); onPick(); }}>{u.bat.n}</Pick>
                    {u.eolYear && <span className="block text-xs text-red-600">replaced in year {u.eolYear}</span>}</TD>
                  <TD>{u.bat.kw} kWh</TD>
                  <TD>{fm(u.cost)}</TD>
                  <TD left className="w-[18%]"><Bar v={u.yr1} max={maxUnit} /></TD>
                  <TD>{fm(u.yr1)}</TD>
                  <TD>{paybackText(u.payback, LIFE, u.yr1)}</TD>
                  <TD className={netClass(u.npv)}>{fp(u.npv)}</TD>
                  <TD left className="text-zinc-500">{BIND_TEXT[u.binding][0]}</TD>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <SectionTitle aside={
          <Segmented label="Order rates" value={byState} onChange={setByState} options={[[true, "By state"], [false, "By savings"]]} />
        }>The same battery on other rates</SectionTitle>
        <p className="text-[15px] text-zinc-600 leading-relaxed max-w-[720px] mb-4">
          {bat.n} at {fm(price)} in this home, on each rate in the library. It pays for itself on {paying} of {rates.length}. What
          matters is the gap between peak and cheap hours, not how expensive power is overall.
        </p>
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-[13px] text-zinc-500"><tr>
              <TH left>Rate</TH>{!byState && <TH>State</TH>}<TH>Summer gap</TH><TH left>Saves in year 1</TH><TH /><TH>Payback</TH><TH>After {LIFE} years</TH>
            </tr></thead>
            {groups.map((g) => (
              <tbody key={g.key}>
                {g.title && (
                  <tr className="border-t border-zinc-300 bg-zinc-100">
                    <th scope="rowgroup" colSpan={6} className="px-3 py-2 text-left text-[13px] font-semibold text-zinc-900">{g.title}</th>
                  </tr>
                )}
                {g.rows.map(({ plan: p, saved, payback, net }) => (
                  <tr key={p.id} className={rowClass(p.id === plan.id)}>
                    <TD left><Pick on={p.id === plan.id} onClick={() => { if (p.id !== plan.id) m.choosePlan(p.id); onPick(); }}>{p.n}</Pick>
                      {p.ev && <span className="block text-xs text-amber-800">EV required</span>}</TD>
                    {!byState && <TD>{p.st}</TD>}
                    <TD>{Math.round(p.s.rPeak - (p.s.superOff ? p.s.rSuperOff : p.s.rOff))}¢</TD>
                    <TD left className="w-[22%]"><Bar v={saved} max={maxRate} /></TD>
                    <TD>{fm(saved)}</TD>
                    <TD>{paybackText(payback, LIFE, saved)}</TD>
                    <TD className={netClass(net)}>{fp(net)}</TD>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        <p className="text-xs text-zinc-500 mt-3 leading-relaxed max-w-[720px]">
          You can only choose rates your own utility offers; the rest show where a battery like this makes sense. Plan fees
          are subtracted{onPlan ? ", except on the plan you're already on" : ""}. Critical peak pricing is {custCppOn ? "included where offered, at each plan's usual number of events" : "left out"}.
          Switching rates also changes what the rest of your use costs, which isn't counted here.
        </p>
      </section>
    </div>
  );
}
