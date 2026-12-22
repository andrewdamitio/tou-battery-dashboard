// A company sells the battery; the owner keeps every dollar it saves.

import { useCallback } from "react";
import { LIFE } from "./useDashboard.js";
import ScenarioBar from "./ScenarioBar.jsx";
import { sellEconomics } from "./model.js";
import { useDealScan, DealTable } from "./DealScan.jsx";
import {
  fm, fp, payback as paybackText, Metric, Slider, Note, NumberField, SectionTitle, InputGroup, InputsAndResults, PageAnswer, C,
} from "./ui.jsx";

const tone = (v) => (v > 0 ? "text-green-700 font-medium" : "text-red-600 font-medium");

function Inputs({ m }) {
  const { bizBat: bat, sale } = m;
  return (
    <>
      <InputGroup title="The sale">
        <NumberField label="Your price" value={m.salePrice} onChange={m.setSalePrice} step={50} unit={`list ${fm(bat.c)}`} />
        <Slider stack label="Payback buyers will accept" value={m.targetYears} onChange={m.setTargetYears} min={2} max={LIFE} fmt={(v) => v + " yrs"}
          hint={`${LIFE} years is the most generous case. Many buyers want their money back sooner, which lowers what you can charge.`} />
      </InputGroup>
      <InputGroup title="Cost of each sale">
        <Slider stack label="Hardware cost" value={m.hwPct} onChange={m.setHwPct} min={30} max={100} step={5} fmt={(v) => `${v}% of list, ${fm(sale.hw)}`} hint="Shared with Unit economics." />
        <NumberField label="Winning the customer" value={m.saleCac} onChange={m.setSaleCac} step={25} unit="$" />
        <NumberField label="Shipping, card fees" value={m.shipping} onChange={m.setShipping} step={10} unit="$" />
        <Slider stack label="Returns and warranty" value={m.returnsPct} onChange={m.setReturnsPct} min={0} max={25} fmt={(v) => v + "% of price"} />
      </InputGroup>
      <InputGroup title="Optional software">
        <Slider stack label="Monthly fee" value={m.softFee} onChange={m.setSoftFee} min={0} max={15} fmt={(v) => (v ? `$${v}/mo` : "None")}
          hint="Schedules charging around the owner's rate and event days. The savings here already assume good scheduling, so a fee adds income but no extra savings. A built-in timer does much of this for free." />
        {m.softFee > 0 && (
          <>
            <NumberField label="Cost to serve" value={m.softCost} onChange={m.setSoftCost} step={0.5} unit="$/mo" />
            <Slider stack label="Cancel each year" value={m.softChurn} onChange={m.setSoftChurn} min={0} max={60} step={5} fmt={(v) => v + "%"} />
          </>
        )}
        <Slider stack label="Discount rate" value={m.discount} onChange={m.setDiscount} min={4} max={25} fmt={(v) => v + "%"} disabled={m.softFee === 0}
          hint={m.softFee === 0 ? "Your cost of money. Not used until there's a software fee." : "Your cost of money, for valuing the fees over time."} />
      </InputGroup>
      <div className="p-4"><Note tone="amber">These costs are placeholders, not quotes. Replace them with real supplier, shipping, and returns figures before relying on the result.</Note></div>
    </>
  );
}

/** Where the firm's floor, the owner's ceiling, and the asking price sit. */
function PriceRange({ m }) {
  const { sale, salePrice, bizBat: bat, targetYears } = m;
  const { floor, ceiling, works } = sale;
  const max = Math.max(floor, ceiling, salePrice, bat.c) * 1.12 || 1;
  const x = (v) => `${(100 * v) / max}%`;
  const [lo, hi] = [Math.min(floor, ceiling), Math.max(floor, ceiling)];
  const row = (swatch, label, v) => (
    <div className="flex justify-between gap-4 py-1.5 border-t border-zinc-100 first:border-0 text-sm">
      <span className="text-zinc-600 inline-flex items-center gap-2">{swatch}{label}</span><span className="font-medium tabular-nums">{fm(v)}</span>
    </div>
  );
  const tick = (cls) => <span className={`inline-block w-[3px] h-3.5 rounded-sm ${cls}`} />;
  return (
    <section className="panel p-4 mb-9">
      <SectionTitle>{works ? "Prices that work for both sides" : "The gap between the two sides"}</SectionTitle>
      <div className="relative h-10 my-4" role="img"
        aria-label={`Your break-even price is ${fm(floor)}; the owner's is ${fm(ceiling)}; your price is ${fm(salePrice)}.`}>
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-3 rounded-full bg-zinc-100" />
        <div className="absolute top-1/2 -translate-y-1/2 h-3 rounded-[4px]" style={{ left: x(lo), width: x(hi - lo), background: works ? C.battery : "#ec4647", opacity: works ? 1 : 0.35 }} />
        <div className="absolute top-1/2 -translate-y-1/2 h-6 w-[3px] -ml-[1.5px] rounded-sm bg-blue-600" style={{ left: x(floor) }} />
        <div className="absolute top-1/2 -translate-y-1/2 h-6 w-[3px] -ml-[1.5px] rounded-sm bg-amber-500" style={{ left: x(ceiling) }} />
        <div className="absolute top-0 h-10 w-[3px] -ml-[1.5px] rounded-sm bg-zinc-900" style={{ left: x(salePrice) }} />
      </div>
      {row(tick("bg-blue-600"), "Lowest price that covers your costs", floor)}
      {row(tick("bg-amber-500"), `Highest price that pays the owner back in ${targetYears} years`, ceiling)}
      {row(tick("bg-zinc-900"), "Your price", salePrice)}
    </section>
  );
}

function PerSale({ m }) {
  const { sale, salePrice, saleCac, shipping, softFee } = m;
  const line = (label, v, strong) => (
    <tr className={strong ? "border-t-2 border-zinc-900 font-semibold" : "border-t border-zinc-100 first:border-0"}>
      <td className={`py-2 pr-3 ${strong ? "" : "text-zinc-700"}`}>{label}</td><td className="py-2 text-right">{strong ? fm(v) : fp(v)}</td>
    </tr>
  );
  return (
    <section className="panel p-4">
      <SectionTitle>What you make on each sale</SectionTitle>
      <table className="w-full text-sm tabular-nums"><tbody>
        {line("Sale price", salePrice)}
        {line("Hardware", -sale.hw)}
        {line("Winning the customer", -saleCac)}
        {line("Shipping, card fees", -shipping)}
        {line("Returns and warranty", -sale.returns)}
        {line("Profit on the day", sale.margin, true)}
        {softFee > 0 && line(`Software over ${LIFE} years, in today's money`, sale.softNPV)}
        {softFee > 0 && line("Total value of the customer", sale.firmNPV, true)}
      </tbody></table>
    </section>
  );
}

function VersusOperating({ m }) {
  const { sale, op, discount } = m;
  const rows = [
    ["Your cash out per unit", fm(Math.max(0, sale.hw + m.saleCac + m.shipping)) + ", back at sale", fm(Math.max(0, -op.opFlows[0])) + ", back over years"],
    [`Your value per unit at ${discount}%`, <span className={tone(sale.firmNPV)}>{fp(sale.firmNPV)}</span>, <span className={tone(op.opNPV)}>{fp(op.opNPV)}</span>],
    [`Owner's net after ${LIFE} years`, <span className={tone(sale.owner.net)}>{fp(sale.owner.net)}</span>, <span className={tone(op.hoLifetime)}>{fp(op.hoLifetime)}</span>],
    ["Who loses if savings fall short", "The owner", "You"],
  ];
  return (
    <section className="panel p-4">
      <SectionTitle>Against owning it yourself</SectionTitle>
      <table className="w-full text-sm tabular-nums">
        <thead className="text-[13px] text-zinc-500"><tr><th /><th className="pb-2 pl-3 text-right font-medium">Sell it</th><th className="pb-2 pl-3 text-right font-medium">Operate it</th></tr></thead>
        <tbody>{rows.map(([l, a, b]) => (
          <tr key={l} className="border-t border-zinc-100 align-top"><td className="py-2 text-zinc-700">{l}</td><td className="py-2 pl-3 text-right">{a}</td><td className="py-2 pl-3 text-right">{b}</td></tr>
        ))}</tbody>
      </table>
      <p className="text-xs text-zinc-500 mt-2">"Operate it" is the offer set on Unit economics, for the same customer.{m.installCost > 0 ? ` The owner's net includes paying ${fm(m.installCost)} to wire it in.` : ""}</p>
    </section>
  );
}

export default function SellTab({ m }) {
  const { sale, salePrice, saleTerms, targetYears, bizBat: bat, buyerArgs, bizPremiumFor, installCost } = m;
  const scan = useDealScan({ m, args: buyerArgs, cppWanted: m.bizCpp });
  const judge = useCallback((p) => {
    const s = sellEconomics({ ...saleTerms, ...p, price: p.bat.c, premiumYr: bizPremiumFor(p.plan) });
    const room = s.ceiling - s.floor;
    return { works: s.works, score: room, cells: [fm(s.floor), fm(s.ceiling), <span className={tone(room)}>{fp(room)}</span>] };
  }, [saleTerms, bizPremiumFor]);

  const ownerOk = salePrice <= sale.ceiling + 0.5, firmOk = sale.firmNPV >= -0.5;
  const title = !sale.works ? "No price works for both you and the buyer"
    : ownerOk && firmOk ? `Works for both at ${fm(salePrice)}`
    : firmOk ? `${fm(salePrice)} is too much for the buyer`
    : `${fm(salePrice)} is too little for you`;
  return (
    <>
    <ScenarioBar m={m} />
    <InputsAndResults inputs={<Inputs m={m} />}>
      <PageAnswer title={title}>
        You sell the {bat.custom ? "battery" : bat.n} once and the owner keeps all the savings{installCost > 0 ? `, after paying ${fm(installCost)} to have it wired in` : ""}.{" "}
        {sale.works
          ? <>Any price from {fm(sale.floor)} to {fm(sale.ceiling)} covers your costs and pays the buyer back within {targetYears} years.</>
          : <>You need at least {fm(sale.floor)} to cover your costs, but it only saves the buyer enough to justify {fm(sale.ceiling)}. Look for a wider-gap rate, a cheaper unit, or a home with more peak-hour use.</>}
      </PageAnswer>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-8">
        <Metric label="Profit on the day" value={fp(sale.margin)} sub={salePrice > 0 ? `${Math.round((100 * sale.margin) / salePrice)}% of the price` : undefined} positive={sale.margin > 0} />
        <Metric label="Room between prices" value={fp(sale.ceiling - sale.floor)} sub="buyer's limit minus yours" positive={sale.works} />
        <Metric label="Buyer saves, year 1" value={fm(sale.owner.rows[1].saved)} sub={m.softFee > 0 ? "after the software fee" : "keeps all of it"} positive={sale.owner.rows[1].saved > 0 ? undefined : false} />
        <Metric label="Buyer's payback" value={paybackText(sale.owner.payback, LIFE, sale.owner.rows[1].saved)} sub={`you're assuming ${targetYears} or less`} positive={ownerOk} />
      </div>
      <PriceRange m={m} />
      <DealTable m={m} scan={scan} judge={judge} title="Where selling works" describe={`leave a price that works for both sides within ${targetYears} years`}
        head={["Your minimum", "Buyer's limit", "Room"]} />
      <div className="grid xl:grid-cols-2 gap-4 items-start mb-6">
        <PerSale m={m} />
        <VersusOperating m={m} />
      </div>
      <p className="text-xs text-zinc-500 leading-relaxed max-w-[720px]">
        Not modeled: fixed costs such as staff, inventory you haven't sold, competition from the manufacturer's own store, and
        sales lost to buyers who simply don't trust the savings. Electricity prices stay flat.
      </p>
    </InputsAndResults>
    </>
  );
}
