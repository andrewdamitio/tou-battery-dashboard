// For a battery distributor: which markets have a way to make money, by which
// business model, with which customers and products, and what it would take
// where none works yet.

import { Fragment, useMemo, useState } from "react";
import { PLANS, BATTERIES, HOME_PRESETS } from "./tariffs.js";
import { MARKET_STATES, judgeMarket, getRows, judgeSell, judgeOperate } from "./pathways.js";
import { CAP_CONSTRUCTS } from "./supply.js";
import { LIFE } from "./useDashboard.js";
import { useScan } from "./useScan.js";
import {
  fm, fp, Slider, Note, NumberField, Check, SectionTitle, InputGroup, InputsAndResults, PageAnswer, Metric,
  Chip, Progress, CsvButton, downloadCsv, Segmented,
} from "./ui.jsx";

const LIBRARY_PLANS = PLANS.filter((p) => !p.custom);
// Hardware below a tenth of list price isn't a plan; call that out of reach.
const MIN_HW = 10;
const PATHS = { sell: "Sell to owners", operate: "Operate and share savings", supply: "Become their supplier" };

// ---------------------------------------------------------------------------
// Inputs

function Inputs({ m }) {
  const toggle = (id, on) => m.setSegments((s) => (on ? [...new Set([...s, id])] : s.filter((x) => x !== id)));
  return (
    <>
      <InputGroup title="Customers you'd go after">
        {[...HOME_PRESETS, { id: "mine", n: "The home set up in the homeowner tools", desc: "Its appliances and bills, as entered" }].map((h) => (
          <Check key={h.id} checked={m.segments.includes(h.id)} onChange={(v) => toggle(h.id, v)}>
            {h.n}<span className="block text-xs text-zinc-500">{h.desc}</span>
          </Check>
        ))}
        {!m.segments.length && <Note tone="amber">Pick at least one kind of customer.</Note>}
      </InputGroup>
      <InputGroup title="How units connect">
        <Segmented label="How units connect" value={m.bizReach} onChange={m.setBizReach} options={[["outlet", "Plugged in"], ["home", "Wired in"]]} />
        {m.bizReach === "home" && <NumberField label="Wiring each one in" value={m.bizInstall} onChange={m.setBizInstall} step={100} unit="$" />}
        <p className="text-xs text-zinc-500 leading-relaxed">
          {m.bizReach === "home"
            ? "Reaches hardwired loads such as central AC, but needs an installer and units certified for house wiring. The buyer pays the install when you sell; you pay it when you operate."
            : "Any portable unit, no installer. It only offsets what's plugged into it."}
        </p>
      </InputGroup>
      <InputGroup title="Your costs">
        <Slider stack label="Hardware cost" value={m.hwPct} onChange={m.setHwPct} min={30} max={100} step={5} fmt={(v) => `${v}% of list`} hint="What you pay the manufacturer or wholesaler." />
        <Slider stack label="Discount rate" value={m.discount} onChange={m.setDiscount} min={4} max={25} fmt={(v) => v + "%"} hint="Your cost of money. Operating has to beat it." />
      </InputGroup>
      <InputGroup title="Selling">
        <NumberField label="Winning each customer" value={m.saleCac} onChange={m.setSaleCac} step={25} unit="$" />
        <NumberField label="Shipping, card fees" value={m.shipping} onChange={m.setShipping} step={10} unit="$" />
        <Slider stack label="Returns and warranty" value={m.returnsPct} onChange={m.setReturnsPct} min={0} max={25} fmt={(v) => v + "% of price"} />
        <Slider stack label="Payback buyers will accept" value={m.targetYears} onChange={m.setTargetYears} min={2} max={LIFE} fmt={(v) => v + " yrs"} />
      </InputGroup>
      <InputGroup title="Operating">
        <Segmented label="Offer" value={m.bizModel} onChange={m.setBizModel} options={[["split", "Share of savings"], ["sub", "Monthly fee"]]} />
        {m.bizModel === "sub"
          ? <Slider stack label="Monthly fee" value={m.subFee} onChange={m.setSubFee} min={0} max={50} fmt={(v) => "$" + v} />
          : <Slider stack label="Your share" value={m.splitPct} onChange={m.setSplitPct} min={30} max={90} step={5} fmt={(v) => v + "%"} />}
        <NumberField label="Sign-up and delivery" value={m.cac} onChange={m.setCac} step={25} unit="$/unit" />
        <NumberField label="Service and software" value={m.svcMo} onChange={m.setSvcMo} step={1} unit="$/mo" />
        <Slider stack label="Customers leaving each year" value={m.churn} onChange={m.setChurn} min={0} max={30} fmt={(v) => v + "%"} />
      </InputGroup>
      <InputGroup title="Programs">
        <Check checked={!!m.drEnabled.cpp} onChange={(v) => m.setDrEnabled((d) => ({ ...d, cpp: v }))}>
          Customers enroll in critical peak pricing where it's offered
        </Check>
        <Slider stack label="Events the fleet delivers" value={m.dispatchSuccess} onChange={m.setDispatchSuccess} min={40} max={100} step={5} fmt={(v) => v + "%"}
          hint="Operating only. An owner who bought the unit runs their own." />
      </InputGroup>
      <div className="p-4 text-[13px] text-zinc-500 leading-relaxed">
        Becoming their supplier uses the starting assumptions on Retail choice. Every cost here is a placeholder to replace
        with quotes.
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Cells

function SellCell({ r, m }) {
  const x = r.sell;
  if (!x) return <Chip kind="na">No rate listed</Chip>;
  if (x.working) return <><Chip kind="yes">Works</Chip><span className="block text-xs text-zinc-500 mt-1">{x.working} of {x.combos}, up to {fp(x.top.room)} of room</span></>;
  const hw = x.hwNeeded >= MIN_HW ? x.hwNeeded : null;
  return (
    <>{hw || x.paybackNeeded ? <Chip kind="near">Needs a change</Chip> : <Chip kind="no">No</Chip>}
      <span className="block text-xs text-zinc-500 mt-1">
        {hw ? `if hardware costs ${Math.floor(hw)}% of list or less` : x.paybackNeeded ? `if buyers accept ${x.paybackNeeded} years` : `not even with nearly free hardware`}
        {hw && x.paybackNeeded && x.paybackNeeded > m.targetYears ? `, or buyers accept ${x.paybackNeeded} years` : ""}
      </span>
    </>
  );
}

function OperateCell({ r }) {
  const x = r.operate;
  if (!x) return <Chip kind="na">No rate listed</Chip>;
  if (x.working) return <><Chip kind="yes">Works</Chip><span className="block text-xs text-zinc-500 mt-1">{x.working} of {x.combos}, up to {fp(x.top.opNPV)} a unit</span></>;
  const hw = x.targets?.find((t) => t.id === "hw");
  if (x.top.hoYr1 <= 0) return <><Chip kind="no">No</Chip><span className="block text-xs text-zinc-500 mt-1">the household loses money</span></>;
  return (
    <>{hw?.at != null ? <Chip kind="near">Needs a change</Chip> : <Chip kind="no">No</Chip>}
      <span className="block text-xs text-zinc-500 mt-1">{hw?.at != null ? `if hardware costs ${fm(hw.at)} or less` : "not even with free hardware"}</span>
    </>
  );
}

function SupplyCell({ r }) {
  const x = r.supply;
  if (!x) return <Chip kind="na">No retail choice</Chip>;
  const t = x.top;
  return (
    <>{x.working ? <Chip kind="yes">Works</Chip> : <Chip kind="no">No</Chip>}
      <span className="block text-xs text-zinc-500 mt-1">
        customers return {t.biz.ltvCac.toFixed(2)}× their sign-up cost{t.gated ? "; the peak charge comes from a class profile, so only energy and price-spike value count" : ""}
      </span>
    </>
  );
}

function opening(r) {
  const who = (x) => x.home.pl;
  if (r.sell?.working) { const t = r.sell.top; return `Sell the ${t.bat.n} to ${who(t)} on ${t.plan.n}`; }
  if (r.operate?.working) { const t = r.operate.top; return `Operate the ${t.bat.n} in ${who(t)} on ${t.plan.n}`; }
  if (r.supply?.working) { const t = r.supply.top; return `Supply ${who(t)} that have a ${t.bat.n}`; }
  if (r.sell && r.sell.hwNeeded >= MIN_HW) return `Closest: selling on ${r.sell.top.plan.n}`;
  return "No pathway on these assumptions";
}

// ---------------------------------------------------------------------------
// One market in detail

const LEVERS = {
  hw: ["Hardware cost per unit", fm], cac: ["Sign-up and delivery", fm], svc: ["Service and software", (v) => `$${v.toFixed(2)}/mo`],
  churn: ["Customers leaving each year", (v) => v.toFixed(1) + "%"], split: ["Your share of savings", (v) => v.toFixed(0) + "%"],
  fee: ["Monthly fee", (v) => `$${v.toFixed(2)}`], savings: ["What a unit saves in year 1", fm],
};

function Detail({ r, m, pairs, onOpen }) {
  const [path, setPath] = useState(r.sell?.working || !r.operate?.working ? "sell" : "operate");
  const homes = m.segmentHomes;
  const { market } = r;
  const grid = useMemo(() => {
    if (!market.plans.length || !pairs) return [];
    return market.plans.map((plan) => ({
      plan,
      cells: homes.map((home) => {
        const premiumYr = plan.fixed * 12;
        let top = null;
        for (const bat of BATTERIES) {
          const rows = getRows(pairs, plan, home, bat);
          if (!rows) continue;
          const j = path === "sell" ? judgeSell(rows, bat, plan, m.saleTerms, premiumYr) : judgeOperate(rows, bat, plan, m.offerTerms, premiumYr, m.drSettings);
          if (!top || (j.works && !top.works) || (j.works === top.works && j.score > top.score)) top = { ...j, bat };
        }
        return top;
      }),
    }));
  }, [market, pairs, homes, path, m.saleTerms, m.offerTerms, m.drSettings]);

  const open = (view, t) => { m.chooseBiz(t.plan.id, t.bat.id); m.setBizHomeId(t.home.id); onOpen(view); };
  return (
    <section id="market-detail" className="panel p-4 mb-9 scroll-mt-4" aria-label={`${market.n} in detail`}>
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-3">
        <h2 className="text-lg font-semibold text-zinc-900">{market.n}</h2>
        <div className="flex gap-3 flex-wrap text-[13px] font-medium">
          {r.sell && <button type="button" onClick={() => open("sell", r.sell.top)} className="text-blue-700 hover:text-blue-900">Open the best sale →</button>}
          {r.operate && <button type="button" onClick={() => open("operator", r.operate.top)} className="text-blue-700 hover:text-blue-900">Open the best operated unit →</button>}
          {r.supply && <button type="button" onClick={() => { m.setRetailMarketId(market.supplier.id); m.setBizHomeId(r.supply.top.home.id); m.setBizBatId(r.supply.top.bat.id); onOpen("retail"); }} className="text-blue-700 hover:text-blue-900">Open the supplier case →</button>}
        </div>
      </div>

      {grid.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
            <p className="text-sm text-zinc-600">The best battery for each rate and kind of customer.</p>
            <div className="w-full sm:w-72"><Segmented label="Business model" value={path} onChange={setPath} options={[["sell", "Sell"], ["operate", "Operate"]]} /></div>
          </div>
          <div className="overflow-x-auto mb-5 border border-zinc-200 rounded-lg">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-[13px] text-zinc-500 bg-zinc-50"><tr>
                <th className="py-2 px-3 text-left font-medium">Rate</th>
                {homes.map((h) => <th key={h.id} className="py-2 px-3 text-left font-medium min-w-[150px]">{h.n}</th>)}
              </tr></thead>
              <tbody>{grid.map(({ plan, cells }) => (
                <tr key={plan.id} className="border-t border-zinc-100 align-top">
                  <th scope="row" className="py-2 px-3 text-left font-medium text-zinc-900 min-w-[140px]">{plan.n}{plan.ev && <span className="block text-xs font-normal text-amber-800">EV owners only</span>}</th>
                  {cells.map((c, i) => (
                    <td key={homes[i].id} className="py-2 px-3">
                      {c && <>
                        <span className={`font-medium ${c.works ? "text-green-700" : "text-red-600"}`}>
                          {path === "sell" ? `${fp(c.room)} room` : `${fp(c.opNPV)} a unit`}
                        </span>
                        <span className="block text-xs text-zinc-500">{c.bat.n}</span>
                      </>}
                    </td>
                  ))}
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="text-xs text-zinc-500 -mt-3 mb-5">
            {path === "sell"
              ? `Room is the buyer's highest price minus your lowest, at a ${m.targetYears}-year payback. Above zero, a price exists that works for both.`
              : `Value per unit to you at ${m.discount}%, with the household still ahead in year 1. Plan fees are charged to the household.`}
          </p>
        </>
      )}

      <div className="grid md:grid-cols-2 gap-5 text-[13px] text-zinc-600 leading-relaxed">
        {(r.sell && !r.sell.working) || (r.operate && !r.operate.working) ? (
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 mb-1.5">What it would take</h3>
            {r.sell && !r.sell.working && (
              <p className="mb-2"><strong className="font-medium text-zinc-900">Selling</strong> ({r.sell.top.bat.n}, {r.sell.top.home.pl}, {r.sell.top.plan.n}):{" "}
                {r.sell.hwNeeded >= MIN_HW ? `hardware at ${Math.floor(r.sell.hwNeeded)}% of list or less (now ${m.hwPct}%)` : "no realistic hardware price is low enough"}
                {r.sell.paybackNeeded ? `, or buyers accepting a ${r.sell.paybackNeeded}-year payback (now ${m.targetYears})` : `; buyers would need more than ${LIFE} years to break even`}.</p>
            )}
            {r.operate && !r.operate.working && (
              r.operate.top.hoYr1 <= 0
                ? <p><strong className="font-medium text-zinc-900">Operating:</strong> the household pays more than the battery saves them, so lower your share or fee first.</p>
                : <><p className="mb-1"><strong className="font-medium text-zinc-900">Operating</strong> ({r.operate.top.bat.n}, {r.operate.top.home.pl}, {r.operate.top.plan.n}), each change on its own:</p>
                  <ul className="list-disc pl-4 space-y-0.5">{r.operate.targets.map((t) => {
                    const [n, f] = LEVERS[t.id];
                    return <li key={t.id}>{n}: {t.at == null ? "not enough alone" : `${f(t.at)} or ${t.better === "lower" ? "less" : "more"}`} <span className="text-zinc-500">(now {f(t.now)})</span></li>;
                  })}</ul></>
            )}
          </div>
        ) : null}
        <div>
          <h3 className="text-sm font-semibold text-zinc-900 mb-1.5">What else is here</h3>
          {market.supplier
            ? <p className="mb-2"><strong className="font-medium text-zinc-900">Retail choice:</strong> {market.supplier.n}, {CAP_CONSTRUCTS[market.supplier.capConstruct].n}. {market.supplier.note}</p>
            : <p className="mb-2">No residential retail choice, so supplying isn't open.</p>}
          {market.plans.some((p) => p.cpp) && <p className="mb-2"><strong className="font-medium text-zinc-900">Critical peak pricing</strong> on {market.plans.filter((p) => p.cpp).map((p) => p.n).join(", ")}.</p>}
          {market.programs.map((p) => <p key={p.id} className="mb-2"><strong className="font-medium text-zinc-900">{p.n}.</strong> {p.note}</p>)}
          {market.wiredPrograms.map((p) => <p key={p.n} className="mb-2"><strong className="font-medium text-zinc-900">{p.n}:</strong> {p.v} For wired, utility-approved batteries only; not counted.</p>)}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------

export default function PathwaysTab({ m, onOpen }) {
  const homes = m.segmentHomes;
  const scanKey = JSON.stringify([homes.map((h) => [h.id, h.counts, h.sq, h.overrides, h.monthly]), m.bizSys, !!m.drEnabled.cpp]);
  const scan = useScan("pairs", scanKey, () => ({ plans: LIBRARY_PLANS, batteries: BATTERIES, homes, sys: m.bizSys, cppOn: !!m.drEnabled.cpp }), homes.length > 0);
  // Supplier results depend only on the homes and connection; keep them.
  const supplyCache = useMemo(() => new Map(), [scanKey]);

  const results = useMemo(() => {
    if (!scan.result || !homes.length) return null;
    return MARKET_STATES.map((market) => judgeMarket({
      market, pairs: scan.result, homes, batteries: BATTERIES, sellTerms: m.saleTerms, opTerms: m.offerTerms,
      dr: m.drSettings, sys: m.bizSys, supplyCache,
    }));
  }, [scan.result, homes, m.saleTerms, m.offerTerms, m.drSettings, m.bizSys, supplyCache]);

  const [selected, setSelected] = useState(null);
  const sel = results?.find((r) => r.market.st === selected);
  const choose = (st) => {
    setSelected(st);
    if (st) requestAnimationFrame(() => document.getElementById("market-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  if (!homes.length) return <InputsAndResults inputs={<Inputs m={m} />}><PageAnswer title="Pick the customers you'd go after">Choose at least one kind of home on the left.</PageAnswer></InputsAndResults>;

  const count = (k) => results?.filter((r) => r[k]?.working > 0) ?? [];
  const withPath = results?.filter((r) => r.works.length) ?? [];
  const top = (k, f) => count(k).reduce((a, b) => (!a || f(b) > f(a) ? b : a), null);
  const bestSell = top("sell", (r) => r.sell.top.room), bestOp = top("operate", (r) => r.operate.top.opNPV), bestSupply = top("supply", (r) => r.supply.top.biz.ltvCac);

  const csv = () => downloadCsv("market-pathways.csv",
    ["State", "Sell works", "Sell: best rate", "Sell: best customer", "Sell: best battery", "Sell: room $", "Sell: hardware % of list needed",
      "Operate works", "Operate: best rate", "Operate: value per unit $", "Supply works", "Supply: LTV/CAC"],
    results.map((r) => [
      r.market.n, r.sell ? `${r.sell.working}/${r.sell.combos}` : "", r.sell?.top.plan.n ?? "", r.sell?.top.home.n ?? "", r.sell?.top.bat.n ?? "",
      r.sell ? Math.round(r.sell.top.room) : "", r.sell?.hwNeeded != null ? Math.floor(r.sell.hwNeeded) : "",
      r.operate ? `${r.operate.working}/${r.operate.combos}` : "", r.operate?.top.plan.n ?? "", r.operate ? Math.round(r.operate.top.opNPV) : "",
      r.supply ? `${r.supply.working}/${r.supply.combos}` : "", r.supply ? r.supply.top.biz.ltvCac.toFixed(2) : "",
    ]));

  return (
    <InputsAndResults inputs={<Inputs m={m} />}>
      {!results ? (
        <div className="mb-6">
          <h1 className="text-[26px] sm:text-[30px] leading-[1.18] font-semibold tracking-tight text-zinc-900 mb-3">Checking every market…</h1>
          <Progress value={scan.progress}>{Math.round(scan.progress * LIBRARY_PLANS.length)} of {LIBRARY_PLANS.length} rates, each with {BATTERIES.length} batteries and {homes.length} kinds of home</Progress>
        </div>
      ) : (
        <>
          <PageAnswer title={withPath.length ? `A way to make money in ${withPath.length} of ${results.length} markets` : "No market works on these assumptions"}>
            Selling works in {count("sell").length}, operating in {count("operate").length}, and supplying in {count("supply").length}.{" "}
            Each market is a state. Every time-of-use rate listed there is tested with all {BATTERIES.length} batteries, for each kind of
            customer you've picked, {m.bizReach === "home" ? "wired in" : "plugged in"}.
          </PageAnswer>

          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-8">
            <Metric label="Markets with a pathway" value={`${withPath.length} of ${results.length}`} positive={withPath.length > 0} />
            <Metric label="Best for selling" value={bestSell ? bestSell.market.n : "None"} sub={bestSell ? `${fp(bestSell.sell.top.room)} of room, ${bestSell.sell.top.plan.n}` : "no price works for both sides"} />
            <Metric label="Best for operating" value={bestOp ? bestOp.market.n : "None"} sub={bestOp ? `${fp(bestOp.operate.top.opNPV)} a unit at ${m.discount}%` : `nothing clears ${m.discount}%`} />
            <Metric label="Best for supplying" value={bestSupply ? bestSupply.market.n : "None"} sub={bestSupply ? `${bestSupply.supply.top.biz.ltvCac.toFixed(2)}× sign-up cost` : "no customer pays back"} />
          </div>

          <section className="mb-6">
            <SectionTitle aside={<CsvButton onClick={csv} />}>Every market</SectionTitle>
            <p className="text-sm text-zinc-600 mb-3 leading-relaxed max-w-[720px]">
              Counts are rate-and-customer combinations where the best battery works. Choose a market for the detail, and to
              open its best case in the pages for each business model.
            </p>
            <ul className="sm:hidden space-y-2.5">{results.map((r) => {
              const on = r.market.st === selected;
              return (
                <li key={r.market.st} className={`panel p-3 ${on ? "ring-2 ring-blue-200" : ""}`}>
                  <button type="button" aria-expanded={on} onClick={() => choose(on ? null : r.market.st)} className="w-full text-left text-sm font-medium text-zinc-900 inline-flex items-start gap-1.5 mb-2">
                    <i className={`ti ti-chevron-right text-[14px] mt-0.5 text-zinc-400 transition-transform ${on ? "rotate-90" : ""}`} aria-hidden="true" />
                    <span>{r.market.n}<span className="block text-xs font-normal text-zinc-500">{r.market.plans.length ? `${r.market.plans.length} rate${r.market.plans.length > 1 ? "s" : ""} listed` : "no TOU rate listed"}</span></span>
                  </button>
                  <dl className="grid grid-cols-[60px_1fr] gap-x-2 gap-y-2 text-sm">
                    <dt className="text-xs text-zinc-500 pt-0.5">Sell</dt><dd><SellCell r={r} m={m} /></dd>
                    <dt className="text-xs text-zinc-500 pt-0.5">Operate</dt><dd><OperateCell r={r} /></dd>
                    <dt className="text-xs text-zinc-500 pt-0.5">Supply</dt><dd><SupplyCell r={r} /></dd>
                  </dl>
                  <p className="text-[13px] text-zinc-700 mt-2 pt-2 border-t border-zinc-100">{opening(r)}</p>
                </li>
              );
            })}</ul>
            <div className="panel overflow-x-auto hidden sm:block">
              <table className="w-full text-sm">
                <thead className="text-[13px] text-zinc-500"><tr>
                  <th className="py-2 px-3 text-left font-medium">Market</th>
                  {Object.values(PATHS).map((p) => <th key={p} className="py-2 px-3 text-left font-medium min-w-[150px]">{p}</th>)}
                  <th className="py-2 px-3 text-left font-medium min-w-[200px]">Best opening</th>
                </tr></thead>
                <tbody>{results.map((r) => {
                  const on = r.market.st === selected;
                  return (
                    <Fragment key={r.market.st}>
                      <tr className={`border-t border-zinc-100 align-top ${on ? "bg-blue-50" : "hover:bg-zinc-50"}`}>
                        <th scope="row" className="py-2.5 px-3 text-left font-medium">
                          <button type="button" aria-expanded={on} onClick={() => choose(on ? null : r.market.st)} className="text-left text-zinc-900 hover:text-blue-700 inline-flex items-start gap-1.5">
                            <i className={`ti ti-chevron-right text-[14px] mt-0.5 text-zinc-400 transition-transform ${on ? "rotate-90" : ""}`} aria-hidden="true" />
                            <span>{r.market.n}<span className="block text-xs font-normal text-zinc-500">{r.market.plans.length ? `${r.market.plans.length} rate${r.market.plans.length > 1 ? "s" : ""} listed` : "no TOU rate listed"}</span></span>
                          </button>
                        </th>
                        <td className="py-2.5 px-3"><SellCell r={r} m={m} /></td>
                        <td className="py-2.5 px-3"><OperateCell r={r} /></td>
                        <td className="py-2.5 px-3"><SupplyCell r={r} /></td>
                        <td className="py-2.5 px-3 text-[13px] text-zinc-700">{opening(r)}</td>
                      </tr>
                    </Fragment>
                  );
                })}</tbody>
              </table>
            </div>
          </section>

          {sel && <Detail key={sel.market.st} r={sel} m={m} pairs={scan.result} onOpen={onOpen} />}

          <p className="text-xs text-zinc-500 leading-relaxed max-w-[720px]">
            Not modeled: how many households are on each rate, competition, licensing and sales costs beyond those entered, and
            rates changing. A market with no rate listed may still have one; this library covers {LIBRARY_PLANS.length} rates
            entered by hand in mid-2026. Electricity prices stay flat.
          </p>
        </>
      )}
    </InputsAndResults>
  );
}

