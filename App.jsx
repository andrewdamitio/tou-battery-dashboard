import { useState, useEffect } from "react";
import { useDashboard, resetSetup } from "./useDashboard.js";
import CalculatorTab from "./CalculatorTab.jsx";
import CompareTab from "./CompareTab.jsx";
import SellTab from "./SellTab.jsx";
import OperatorTab from "./OperatorTab.jsx";
import FleetTab from "./FleetTab.jsx";
import RetailChoiceTab from "./RetailChoiceTab.jsx";
import ProgramsTab from "./ProgramsTab.jsx";

// The owner's model comes first. The business views ask what a company could
// build on the same battery in the same home.
const SECTIONS = [
  { id: "calc", label: "Calculator", views: [{ id: "model", label: "Calculator" }] },
  { id: "compare", label: "Compare", views: [{ id: "compare", label: "Compare" }] },
  {
    id: "business", label: "Business models",
    views: [
      { id: "sell", label: "Sell to owners" },
      { id: "operator", label: "Operator economics" },
      { id: "fleet", label: "Fleet and funding" },
      { id: "retail", label: "Retail choice" },
      { id: "programs", label: "Export programs" },
    ],
  },
];
const ALL_VIEWS = SECTIONS.flatMap((s) => s.views.map((v) => v.id));

// The open view lives in the URL hash, so any of them can be linked to.
const viewFromHash = () => {
  const h = window.location.hash.slice(1);
  return ALL_VIEWS.includes(h) ? h : "model";
};

export default function App() {
  const [view, setViewState] = useState(viewFromHash);
  const setView = (v) => {
    setViewState(v);
    window.history.pushState(null, "", "#" + v);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    const onNav = () => setViewState(viewFromHash());
    window.addEventListener("hashchange", onNav);
    window.addEventListener("popstate", onNav);
    return () => {
      window.removeEventListener("hashchange", onNav);
      window.removeEventListener("popstate", onNav);
    };
  }, []);

  const m = useDashboard();
  const section = SECTIONS.find((s) => s.views.some((v) => v.id === view));
  const business = section.id === "business";

  return (
    <div className="min-h-screen">
      <header className="bg-white border-b border-zinc-200">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 flex items-end justify-between gap-x-8 flex-wrap">
          <button onClick={() => setView("model")} className="py-3.5 flex items-center gap-2.5 text-[17px] font-semibold tracking-tight">
            <i className="ti ti-battery-3 text-[24px] text-[#00946f]" aria-hidden="true" />TOU Battery Modeler
          </button>
          <nav aria-label="Main" className="flex gap-1 -mb-px overflow-x-auto">
            {SECTIONS.map((s) => (
              <button key={s.id} onClick={() => setView(s.views[0].id)} aria-current={s.id === section.id ? "page" : undefined}
                className={`px-3 py-4 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${s.id === section.id ? "border-zinc-900 text-zinc-900" : "border-transparent text-zinc-500 hover:text-zinc-900"}`}>
                {s.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className={`mx-auto px-4 sm:px-6 pt-7 pb-16 ${view === "programs" ? "max-w-[1000px]" : "max-w-[1240px]"}`}>
        {business && (
          <>
            <nav aria-label="Business models" className="inline-flex p-1 mb-4 rounded-lg bg-zinc-200/70 gap-1 flex-wrap">
              {section.views.map((v) => (
                <button key={v.id} onClick={() => setView(v.id)} aria-current={view === v.id ? "page" : undefined}
                  className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors ${view === v.id ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-900"}`}>
                  {v.label}
                </button>
              ))}
            </nav>
            {view !== "programs" && (
              <p className="text-[13px] text-zinc-500 mb-5">
                Using {view !== "retail" && <><strong className="font-medium text-zinc-900">{m.plan.n}</strong>, </>}
                <strong className="font-medium text-zinc-900">{m.bat.n}</strong>, and your {m.sq.toLocaleString()} sq ft
                home, with the battery {m.sys.reach === "home" ? "feeding the home's wiring" : "running what's plugged into it"}.{" "}
                <button onClick={() => setView("model")} className="text-blue-700 underline underline-offset-2 hover:text-blue-900">Change in Calculator</button>
              </p>
            )}
          </>
        )}

        {view === "model" && <CalculatorTab m={m} onCompare={() => setView("compare")} />}
        {view === "compare" && <CompareTab m={m} onPick={() => setView("model")} />}
        {view === "sell" && <SellTab m={m} />}
        {view === "operator" && <OperatorTab m={m} />}
        {view === "fleet" && <FleetTab m={m} />}
        {view === "retail" && (
          <RetailChoiceTab counts={m.counts} sq={m.sq} bat={m.bat} sys={m.sys} applianceOverrides={m.applianceOverrides} monthlyActual={m.monthlyTotals} />
        )}
        {view === "programs" && <ProgramsTab />}
      </main>

      <footer className="border-t border-zinc-200 bg-white">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-6 text-xs text-zinc-500 leading-relaxed flex justify-between gap-x-8 gap-y-3 flex-wrap">
          <p className="max-w-[640px]">
            Rates, battery specs, and market prices were entered by hand in mid-2026 and don't update themselves. Check them
            against your own bill and the seller's spec sheet before you buy. Your setup is saved only in this browser.
          </p>
          <button onClick={() => { if (window.confirm("Clear your rate, battery, and home setup and start over?")) resetSetup(); }}
            className="text-zinc-500 underline underline-offset-2 hover:text-zinc-900 self-start">Reset my setup</button>
        </div>
      </footer>
    </div>
  );
}
