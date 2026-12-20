import { useState, useMemo } from "react";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer,
  LineChart, Line, ReferenceLine, CartesianGrid, Cell,
} from "recharts";
import {
  MARKETS, CAP_CONSTRUCTS, annualLoadShape, supplierEconomics, supplierBusiness,
} from "./supply.js";
import {
  fm, Metric, Row, Slider, Note, SectionTitle, PhaseLabel, C, AXIS, GRID, TOOLTIP_STYLE, LEGEND, LEGEND_STYLE,
} from "./ui.jsx";

// Fixed order, checked for color-vision separation between stacked neighbors.
const COLORS = { capacity: "#257de0", transmission: "#f47230", scarcity: "#00b894", energy: "#f2a600", penalty: "#ec4647" };

export default function RetailChoiceTab({ counts, sq, bat, sys, applianceOverrides, monthlyActual }) {
  const [marketId, setMarketId] = useState("comed");
  const [plcMethod, setPlcMethod] = useState("interval");
  const [capPrice, setCapPrice] = useState(null);
  const [transRate, setTransRate] = useState(null);
  const [transBorne, setTransBorne] = useState(true);
  const [retailRate, setRetailRate] = useState(null);
  const [forecastHit, setForecastHit] = useState(80);
  const [availability, setAvailability] = useState(85);
  const [socReady, setSocReady] = useState(90);
  const [candidateDays, setCandidateDays] = useState(25);
  const [includeScarcity, setIncludeScarcity] = useState(true);
  const [scarcityHrs, setScarcityHrs] = useState(null);

  const [sharePct, setSharePct] = useState(50);
  const [cac, setCac] = useState(120);
  const [softwareMo, setSoftwareMo] = useState(1.5);
  const [churnPct, setChurnPct] = useState(25);
  const [termContract, setTermContract] = useState(false);
  const [accounts, setAccounts] = useState(25000);

  const market = useMemo(() => MARKETS.find((m) => m.id === marketId), [marketId]);
  const capP = capPrice ?? market.capPrice;
  const transR = transRate ?? market.transRate;
  const retailR = retailRate ?? market.retailRate;
  const scarcityH = scarcityHrs ?? market.scarcityHrs;
  const transSupplierBorne = transBorne && market.transAlloc !== "delivery";

  const loadShape = useMemo(
    () => annualLoadShape({ counts, sq, bat, applianceOverrides, monthlyActual, sys }),
    [counts, sq, bat, applianceOverrides, monthlyActual, sys]
  );

  const econArgs = {
    market, loadShape, bat, plcMethod, capPrice: capP, transRate: transR, transSupplierBorne,
    forecastHit, availability, socReady, candidateDays, retailRate: retailR,
    ancillaryAdder: 1.0, scarcityHrs: scarcityH, scarcityPrice: market.scarcityPrice, includeScarcity, sys,
  };
  const econ = useMemo(() => supplierEconomics(econArgs), [JSON.stringify({ marketId, plcMethod, capP, transR, transSupplierBorne, forecastHit, availability, socReady, retailR, scarcityH, includeScarcity }), loadShape, bat, sys]);

  const biz = useMemo(() => supplierBusiness({
    econ, sharePct, cac, softwareMo, churnPct, years: 10, discount: 12,
    lagYears: 1, termContract,
  }), [econ, sharePct, cac, softwareMo, churnPct, termContract]);


  const marketCompare = useMemo(() => MARKETS.map((m) => {
    const e = supplierEconomics({
      ...econArgs, market: m, capPrice: m.capPrice, transRate: m.transRate,
      transSupplierBorne: m.transAlloc !== "delivery", retailRate: m.retailRate,
      scarcityHrs: m.scarcityHrs, scarcityPrice: m.scarcityPrice, plcMethod: m.plcDefault,
    });
    return {
      n: m.n.split(" (")[0], id: m.id,
      capacity: Math.round(e.capacitySaving), transmission: Math.round(e.transSaving),
      scarcity: Math.round(e.scarcitySaving), energy: Math.round(e.energySaving), total: Math.round(e.total),
    };
  }), [loadShape, bat, sys, forecastHit, availability, socReady, includeScarcity]);

  const stack = econ.components.filter((c) => Math.abs(c.v) > 0.5);
  const gated = econ.profileGated;
  const construct = CAP_CONSTRUCTS[market.capConstruct];
  const cliff = market.capConstruct === "1CP" || market.capConstruct === "annualCP";
  const noCapMarket = market.capConstruct === "none";

  const marketTick = ({ x, y, payload }) => {
    const isSel = payload.value === market.n.split(" (")[0];
    return (
      <text x={x} y={y} dy={10} textAnchor="end" transform={`rotate(-30, ${x}, ${y})`}
        fontSize={10} fill={isSel ? "#14202b" : "#6a7780"} fontWeight={isSel ? 700 : 400}>
        {payload.value}
      </text>
    );
  };

  return (
    <div>
      <div className="mb-4"><Note tone="purple">
        <strong>The business:</strong> the firm becomes the household's electricity supplier. The customer already owns
        the battery (the home and battery from Calculator), so the firm buys no hardware; it just runs software on
        the customer's unit.
        <br /><br />
        <strong>How it earns:</strong> in retail-choice states, a regulated utility (the EDC) owns the wires and a separate{" "}
        <em>supplier</em> sells the electricity. Once a year the EDC measures each account's usage during a few of the
        grid's peak hours. That number, the account's <strong>PLC</strong> (peak load contribution), sets what the supplier
        pays for capacity the following year. A battery that discharges in those hours lowers the PLC, so the supplier pays
        less. The firm splits that saving with the customer as a bill credit (see Sharing and acquisition below). Only the
        supplier is billed on the PLC, which is why the firm has to <em>be</em> the supplier rather than sell software to one.
        <br /><br />
        The value has four parts: capacity (via PLC), transmission (the same mechanism on a separate tag, NSPL), energy
        arbitrage, and a scarcity hedge. Each is explained where it appears.
      </Note></div>

      {/* ---------------- market & methodology: chosen first, everything below reacts to it ---------------- */}
      <div className="mb-5">
        <SectionTitle>Market</SectionTitle>
        <select value={marketId} onChange={(e) => { setMarketId(e.target.value); setCapPrice(null); setTransRate(null); setTransBorne(true); setRetailRate(null); setScarcityHrs(null); setPlcMethod(MARKETS.find((m) => m.id === e.target.value).plcDefault); }}
          className="w-full field-select mb-2">
          {MARKETS.map((m) => <option key={m.id} value={m.id}>{m.n} — {CAP_CONSTRUCTS[m.capConstruct].n}</option>)}
        </select>
        <div className="p-3 panel text-sm">
          <Row label="Capacity construct" value={CAP_CONSTRUCTS[market.capConstruct].n} />
          <Row label="Transmission allocation" value={market.transAlloc === "delivery" ? "Regulated delivery — out of reach" : "Varies by state — verify"} />
          <Row label="Customer PLC (no battery)" value={`${econ.tag.plc.toFixed(2)} kW`} hint="Peak Load Contribution, grossed up" />
          <Row label="PLC reduction achieved" value={`${econ.dPlc.toFixed(2)} kW`} hint={sys.reach === "home" ? "capped to the home's use" : "capped to use plugged into the battery"} />
          <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
            {sys.reach === "home"
              ? "This battery feeds the home's wiring, so hardwired loads like central AC count toward the reduction, up to its output. It never discharges more than the home is using."
              : "This battery only offsets what's plugged into it. Hardwired loads like central AC or an electric water heater don't count toward the reduction, however much power it has spare."}{" "}
            Set under How it runs in Calculator.
          </p>
          <p className="text-xs text-zinc-400 mt-2 leading-relaxed">{market.note}</p>
        </div>
      </div>

      <div className="mb-5">
        <SectionTitle>PLC methodology — the gate</SectionTitle>
        <p className="text-xs text-zinc-400 mb-2 leading-relaxed">
          How the EDC calculates PLC decides whether a battery can move it at all, before prices or battery size matter.
          Pick the method this market uses.
        </p>
        <div className="grid grid-cols-2 gap-2">
          {[["interval", "Interval-derived", "Tag comes from the account's actual hourly meter data. Battery discharge during CP hours is visible to the calculation and the tag falls."],
            ["profile", "Class load profile", "Tag comes from a class-average shape scaled by monthly kWh. The account's real peak-hour behavior never enters the formula. The battery is invisible."]].map(([id, t, d]) => (
            <button key={id} onClick={() => setPlcMethod(id)}
              className={`p-3 rounded-lg border text-xs leading-relaxed text-left transition-colors ${plcMethod === id ? (id === "profile" ? "border-red-300 bg-red-50" : "border-blue-300 bg-blue-50") : "border-zinc-200"}`}>
              <div className="font-medium text-sm text-zinc-900 mb-1">{t}</div>
              <p className="text-zinc-500">{d}</p>
            </button>
          ))}
        </div>
        <p className="text-xs text-zinc-400 mt-2">
          Confirm which applies in the EDC's enrollment documentation. Some EDCs use a hybrid: interval data where smart
          meters (AMI) are installed, profiles elsewhere. That's workable, since you can screen for smart meters at signup
          instead of writing off the whole state.
        </p>
      </div>

      {gated && (
        <div className="mb-4"><Note tone="red">
          <strong>The PLC gate is closed — this business doesn't work here.</strong> This EDC sets capacity tags from a
          class-average profile, not real meter data, so cutting usage in the actual peak hour never touches what the
          supplier is billed on.
          <br /><br />
          It's worse than zero: charging losses raise monthly kWh slightly, pushing a profile-based tag the{" "}
          <em>wrong</em> way (the negative line below). Verify this first in any target market; every other number on this
          tab depends on it.
        </Note></div>
      )}

      {market.capConstruct === "none" && (
        <div className="mb-4"><Note tone="amber">
          <strong>No tag to shave in ERCOT.</strong> Capacity and transmission are $0 for homes here. The only value is
          the <strong>scarcity hedge</strong>: discharging during price spikes ($5,000+/MWh) that a supplier would
          otherwise have to buy through.
        </Note></div>
      )}

      {/* ==================== PHASE 1: every slider that feeds the numbers below lives here ==================== */}
      <PhaseLabel sub="every input that feeds the results">Assumptions</PhaseLabel>

      <div className="mb-5">
        <SectionTitle>Prices and rates</SectionTitle>
        <p className="text-xs text-zinc-400 mb-2 leading-relaxed">
          These are what turn your PLC cut (in kW, from Market above) into the dollar lines in the results below. Capacity
          and transmission each multiply that same kW number by a different price; retail rate doesn't touch the battery
          savings at all — it only sets the supplier's baseline margin.
        </p>
        <div className="p-3 panel space-y-3">
          <Slider label="Capacity clearing price" value={capP} onChange={setCapPrice} min={0} max={600} step={5} fmt={(v) => "$" + v + "/MW-day"} disabled={market.capConstruct === "none"} hint="× your kW cut × 365 = capacity $" />
          <Slider label="Transmission rate (NSPL)" value={transR} onChange={setTransRate} min={0} max={100} fmt={(v) => "$" + v + "/kW-yr"} disabled={!transSupplierBorne} hint="× your kW cut = transmission $" />
          <label className="flex items-center gap-2 text-sm text-zinc-500">
            <input type="checkbox" checked={transBorne} onChange={(e) => setTransBorne(e.target.checked)} disabled={market.transAlloc === "delivery"} className="w-4 h-4" />
            Transmission is supplier-borne in this state
          </label>
          <Slider label="Retail rate charged" value={retailR} onChange={setRetailRate} min={5} max={25} step={0.5} fmt={(v) => v + "¢/kWh"} hint="sets baseline margin, not battery value" />
          <Slider label="Scarcity hours / yr" value={scarcityH} onChange={setScarcityHrs} min={0} max={40} fmt={(v) => v + " hrs"} hint={`at $${market.scarcityPrice}/MWh — more hours = bigger hedge`} disabled={!includeScarcity} />
          <label className="flex items-center gap-2 text-sm text-zinc-500">
            <input type="checkbox" checked={includeScarcity} onChange={(e) => setIncludeScarcity(e.target.checked)} className="w-4 h-4" />
            Include the scarcity hedge in the totals
          </label>
          <p className="text-xs text-zinc-400 -mt-2 leading-relaxed">
            Turn this off to see the deal without it. Capacity, transmission, and energy are steady savings; this one only
            pays out in rare price-spike years, more like insurance than income.
          </p>
          <Note tone="amber">
            <strong>None of these are sourced yet</strong> — replace them before anything relies on them. Capacity prices
            especially: they swung roughly 10× across recent PJM auctions, so pull the real BRA (auction) result for the
            target delivery year rather than trust this default.
          </Note>
        </div>
      </div>

      <div className="mb-5">
        <SectionTitle>Dispatch reliability</SectionTitle>
        <div className="p-3 panel space-y-3">
          <Slider label="CP forecast accuracy" value={forecastHit} onChange={setForecastHit} min={20} max={100} step={5} fmt={(v) => v + "%"} />
          <Slider label="Device online" value={availability} onChange={setAvailability} min={30} max={100} step={5} fmt={(v) => v + "%"} hint="you don't own it" />
          <Slider label="Charged when called" value={socReady} onChange={setSocReady} min={30} max={100} step={5} fmt={(v) => v + "%"} />
          <Slider label="Candidate days called" value={candidateDays} onChange={setCandidateDays} min={5} max={60} fmt={(v) => v + " days"} hint="planning estimate — not yet costed below" />
          <Note>
            The first three multiply together into "Effective capture," shown with the results below — that product is what
            actually shrinks your PLC. <strong>Device online</strong> is the hard one: failure modes — unit taken camping,
            unplugged, already drained running the AC — are <em>positively correlated</em> with the hot days that set peaks,
            so real availability on peak days likely runs below fleet-average uptime. No contract fixes that; you don't own
            the hardware, so there's no SLA to enforce.
          </Note>
        </div>
      </div>

      <div className="mb-5">
        <SectionTitle>Sharing and acquisition</SectionTitle>
        <p className="text-xs text-zinc-400 mb-2 leading-relaxed">
          These sliders set the business, not the battery physics — they decide how the total below gets split, and what it
          costs to build the customer base that earns it.
        </p>
        <div className="p-3 panel space-y-3">
          <Slider label="Shared with customer" value={sharePct} onChange={setSharePct} min={0} max={90} step={5} fmt={(v) => v + "%"} hint={`${fm(biz.shareCustomer)}/yr to them`} />
          <Slider label="Acquisition cost" value={cac} onChange={setCac} min={0} max={400} step={10} fmt={(v) => "$" + v} hint="switching a supplier" />
          <Slider label="Software + telemetry" value={softwareMo} onChange={setSoftwareMo} min={0} max={10} step={0.5} fmt={(v) => "$" + v + "/mo"} />
          <Slider label="Annual churn" value={churnPct} onChange={setChurnPct} min={5} max={60} step={5} fmt={(v) => v + "%"} hint="residential supplier churn is high" />
          <Slider label="Accounts enrolled" value={accounts} onChange={setAccounts} min={1000} max={200000} step={1000} fmt={(v) => (v / 1000) + "k"} hint="scales the fleet numbers below" />
          <label className="flex items-center gap-2 text-sm text-zinc-500">
            <input type="checkbox" checked={termContract} onChange={(e) => setTermContract(e.target.checked)} className="w-4 h-4" />
            Term contract through the delivery year
          </label>
          <p className="text-xs text-zinc-400 -mt-2 leading-relaxed">
            Holds the customer until the delayed capacity saving reaches a bill. Without it, a customer who switches first
            hands the saving to their next supplier.
          </p>
          <Note tone={biz.forfeited > 0.15 * Math.max(1, econ.capacitySaving + econ.transSaving) ? "amber" : "zinc"}>
            <strong>The payoff arrives a year late.</strong> You shave usage in summer 2026, but the lower tag only applies to
            the delivery year starting June 2027 — and PLC belongs to the account, not to you, so a customer who leaves before
            then hands your work to their next supplier for free.{" "}
            {termContract
              ? <>The term contract above covers that gap, so at {churnPct}% churn only {fm(biz.forfeited)}/customer is
                  still forfeited.</>
              : <>That's {fm(biz.forfeited)}/customer forfeited at {churnPct}% churn. Fix: pay on measured reduction at
                  verification instead of waiting for delivery-year settlement, or hold the account on term.</>}
          </Note>
        </div>
      </div>

      {/* ==================== PHASE 2: results, computed live from everything set above ==================== */}
      <PhaseLabel sub="calculated from the assumptions above">Results</PhaseLabel>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <Metric label="Margin uplift / customer" value={fm(econ.total)} sub="per year, before sharing" positive={econ.total > 60} />
        <Metric label="Firm keeps" value={fm(biz.keepFirm)} sub={`customer gets ${fm(biz.shareCustomer)}`} />
        <Metric label="CAC payback" value={biz.paybackMo !== null ? Math.round(biz.paybackMo) + " mo" : "Never"} positive={biz.paybackMo !== null && biz.paybackMo < 36} />
        <Metric label="LTV / CAC" value={biz.ltvCac === Infinity ? "∞" : biz.ltvCac.toFixed(1) + "×"} sub={`at ${churnPct}% churn`} positive={biz.ltvCac >= 3} />
      </div>
      <div className="mb-4"><Note tone="green">
        <strong>What the customer actually sees:</strong> {fm(biz.shareCustomer / 12)}/mo off their bill ({fm(biz.shareCustomer)}/yr)
        — their share of the total, set by "Shared with customer" above. Everything else on this tab is the firm's side of
        the deal.
      </Note></div>
      <div className="mb-4"><Note>
        <strong>CAC</strong> is what it costs to sign up one account (Acquisition cost slider, above). <strong>LTV</strong>{" "}
        is the cash one customer generates over their whole time as a customer, so LTV/CAC is "how many times over does a
        customer pay back what it cost to get them" — 3× or more is the usual bar. <strong>Churn</strong> (Annual churn
        slider, above) is what caps LTV even when yearly margin looks fine; residential supplier churn runs high.
      </Note></div>

      {/* ---------------- value decomposition ---------------- */}
      <div className="mb-6">
        <SectionTitle>Where the value comes from, per customer per year</SectionTitle>
        <ResponsiveContainer width="100%" height={130}>
          <BarChart data={[{ n: "per customer/yr", ...Object.fromEntries(stack.map((c) => [c.k, Math.round(c.v)])) }]} layout="vertical" margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
            <XAxis type="number" {...AXIS} tickFormatter={(v) => "$" + v} />
            <YAxis type="category" dataKey="n" hide />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fm(v)} />
            <Legend wrapperStyle={LEGEND_STYLE} {...LEGEND} />
            <ReferenceLine x={0} stroke={C.zero} />
            {stack.map((c) => <Bar isAnimationActive={false} key={c.k} barSize={24} stroke="#fff" strokeWidth={1} dataKey={c.k} stackId="a" fill={COLORS[c.k]} name={c.n} />)}
          </BarChart>
        </ResponsiveContainer>
        <div className="p-3 panel text-sm mt-1">
          {stack.map((c) => (
            <Row key={c.k} label={c.n} value={fm(c.v)} hint={econ.total !== 0 ? `${Math.round(100 * c.v / econ.total)}%` : ""} />
          ))}
          <div className="border-t border-zinc-200 mt-1 pt-1">
            <Row label="Total" value={fm(econ.total)} hint="100%" />
          </div>
          <div className="border-t border-zinc-200 mt-1 pt-1">
            <Row label="Energy delivered to earn it" value={`${Math.round(econ.shiftedKwh)} kWh/yr shifted`} />
            <Row label="Implied value per kWh" value={econ.shiftedKwh > 0 ? `$${(econ.total / econ.shiftedKwh).toFixed(2)}/kWh` : "—"} hint="vs ~$0.04 wholesale spread" />
          </div>
        </div>
        <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
          <strong>Capacity</strong> and <strong>transmission</strong> pay for kW at a moment, not kWh over time — the PLC/NSPL
          mechanism explained above — which is why the implied value per kWh runs so far above any wholesale spread.{" "}
          <strong>Energy arbitrage</strong> is the ordinary "buy low, sell high" idea, but against the supplier's own hourly
          wholesale price instead of a retail rate. <strong>Scarcity hedge</strong> is insurance, not a saving: a supplier
          selling at a fixed rate is short the wholesale market, and a fleet that can discharge during a genuine price spike
          (Winter Storm Uri territory) protects against a loss that could otherwise erase years of margin in one week — which
          is why it's sized off rare-event hours per year, not a normal load shape.
        </p>
      </div>

      {/* ---------------- capture, as live numbers off the Dispatch reliability sliders above ---------------- */}
      <div className="mb-6">
        <SectionTitle>
          Value against coincident-peak capture
        </SectionTitle>
        <div className="max-w-[200px] mb-2">
          <Metric label="Effective capture" value={(econ.cap.p * 100).toFixed(0) + "%"}
            sub={`${forecastHit}% × ${availability}% × ${socReady}%, from Dispatch reliability above`} positive={econ.cap.p >= 0.5} />
        </div>
        <div className="p-3 panel text-sm mt-1">
          <Row label="Capacity + transmission value at this capture" value={fm(econ.capacitySaving + econ.transSaving)} />
          <Row label="P10 / P90 capture" value={`${(econ.cap.p10 * 100).toFixed(0)}% / ${(econ.cap.p90 * 100).toFixed(0)}%`} hint={noCapMarket ? "no capacity tag here" : cliff ? "wide — single-hour cliff" : `narrows across ${construct.hours} hours`} />
        </div>
        <div className="mt-1"><Note tone={cliff ? "amber" : "zinc"}>
          <strong>{construct.n}.</strong> {construct.desc}
          <br /><br />
          {noCapMarket
            ? `No capacity tag here, so this P10/P90 band doesn't apply to capacity or transmission (both $0). It still matters for the scarcity hedge above, which runs off the same forecast/availability/charged chain.`
            : cliff
              ? `The tag rests on a single hour, so the P10/P90 spread above is wide — a coin-flip bet, not a sure thing, even when the expected value looks the same as a smoother market.`
              : `Averaging across ${construct.hours} hours narrows the P10/P90 spread above — the main reason to prefer this construct.`}
          {!noCapMarket && (
            <>
              {" "}You dispatch on forecast, not schedule, so catching {construct.hours} real CP{construct.hours > 1 ? "s" : ""} means
              calling more days than that — most forecast-flagged days are false alarms. The {candidateDays}-day figure set
              above is a planning estimate of that; the extra wear it implies isn't costed into the totals here yet.
            </>
          )}
        </Note></div>
      </div>

      {/* ---------------- market comparison: reference, ignores the Prices/Sharing inputs above ---------------- */}
      <div className="mb-6">
        <SectionTitle>Yearly value per customer in every retail-choice market, this household</SectionTitle>
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={marketCompare} margin={{ top: 25, right: 5, left: 0, bottom: 10 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="n" tick={marketTick} interval={0} height={60} />
            <YAxis {...AXIS} tickFormatter={(v) => "$" + v} />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fm(v)} />
            <Legend wrapperStyle={LEGEND_STYLE} {...LEGEND} />
            <Bar isAnimationActive={false} dataKey="capacity" maxBarSize={24} stroke="#fff" strokeWidth={1} stackId="s" fill={COLORS.capacity} name="Capacity">
              {marketCompare.map((d) => <Cell key={d.id} fillOpacity={d.id === marketId ? 1 : 0.35} />)}
            </Bar>
            <Bar isAnimationActive={false} dataKey="transmission" maxBarSize={24} stroke="#fff" strokeWidth={1} stackId="s" fill={COLORS.transmission} name="Transmission">
              {marketCompare.map((d) => <Cell key={d.id} fillOpacity={d.id === marketId ? 1 : 0.35} />)}
            </Bar>
            <Bar isAnimationActive={false} dataKey="scarcity" maxBarSize={24} stroke="#fff" strokeWidth={1} stackId="s" fill={COLORS.scarcity} name="Scarcity">
              {marketCompare.map((d) => <Cell key={d.id} fillOpacity={d.id === marketId ? 1 : 0.35} />)}
            </Bar>
            <Bar isAnimationActive={false} dataKey="energy" maxBarSize={24} stroke="#fff" strokeWidth={1} stackId="s" fill={COLORS.energy} name="Energy">
              {marketCompare.map((d) => <Cell key={d.id} fillOpacity={d.id === marketId ? 1 : 0.35} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
        <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
          Your current pick (<strong>{market.n.split(" (")[0]}</strong>) is the solid bar; the rest are faded for reference.
          Each market uses its own default prices and methodology here, not whatever you've dialed in above, so this is a
          fair side-by-side. California, Arizona, and Florida, whose rates do best in Calculator, don't appear: they
          don't have residential retail choice, so this business can't operate there.
        </p>
      </div>

      <div className="mb-5">
        <SectionTitle>Cumulative cash per customer</SectionTitle>
        <ResponsiveContainer width="100%" height={210}>
          <LineChart data={biz.flows.map((v, i) => ({ y: "Y" + i, Cash: Math.round(biz.flows.slice(0, i + 1).reduce((a, b) => a + b, 0)) }))} margin={{ top: 5, right: 5, left: 0, bottom: 5 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="y" {...AXIS} />
            <YAxis {...AXIS} tickFormatter={(v) => fm(v)} />
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => fm(v)} />
            <ReferenceLine y={0} stroke={C.zero} strokeWidth={1.5} strokeDasharray="6 4" />
            <Line isAnimationActive={false} type="linear" dataKey="Cash" stroke={COLORS.capacity} strokeWidth={2} dot={{ r: 4, fill: COLORS.capacity, stroke: "#fff", strokeWidth: 2 }} />
          </LineChart>
        </ResponsiveContainer>
        <div className="p-3 panel text-sm mt-1">
          <Row label="Supplier margin without battery" value={fm(econ.marginBase)} hint="per customer/yr" />
          <Row label="With battery" value={fm(econ.marginWith)} />
          <Row label="Portfolio uplift" value={fm(biz.keepFirm * accounts)} hint={`${accounts.toLocaleString()} accounts, set above`} />
          <Row label="Fleet capacity reduction" value={`${(econ.dPlc * accounts / 1000).toFixed(1)} MW`} hint="at coincident peak" />
        </div>
        <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
          This is how one account's PLC cut becomes a real cost saving: the supplier's total capacity bill is just the sum of
          every customer's PLC, priced out. Shave each account a little and the fleet total — what the supplier actually has
          to buy — shrinks by that many MW.
        </p>
      </div>

      <div className="mb-5"><Note tone="amber">
        <strong>What this tab does not model.</strong> Being a retail supplier at all — state licensing, ISO membership,
        collateral posting, wholesale procurement, hedging, billing, regulated marketing compliance. That's the hard part,
        and it's not software: it's an energy company with a software layer, funded by credit-sensitive collateral rather
        than a SaaS round. Also unmodeled: whether an EDC's tariff even permits a battery-driven tag reduction, and the risk
        that a state changes its capacity market structure entirely, which would rewrite the mechanism underneath everything
        above — unhedgeable within one market, and an argument for spreading across several sooner than unit economics alone
        would suggest.
      </Note></div>
    </div>
  );
}
