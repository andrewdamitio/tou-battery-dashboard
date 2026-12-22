import { useState, useEffect } from "react";
import { useDashboard, resetSetup } from "./useDashboard.js";
import SizeTab from "./SizeTab.jsx";
import CalculatorTab from "./CalculatorTab.jsx";
import CompareTab from "./CompareTab.jsx";
import PathwaysTab from "./PathwaysTab.jsx";
import SellTab from "./SellTab.jsx";
import OperatorTab from "./OperatorTab.jsx";
import FleetTab from "./FleetTab.jsx";
import RetailChoiceTab from "./RetailChoiceTab.jsx";
import ProgramsTab from "./ProgramsTab.jsx";

// Two tools for two audiences. Homeowners find the battery for their home;
// distributors find the markets where selling or running batteries pays.
// Distributor pages are grouped by business model: who owns the battery.
const SECTIONS = [
  {
    id: "home", label: "For homeowners", icon: "ti-home-bolt",
    views: [
      { id: "size", label: "Right-size a battery" },
      { id: "model", label: "Check one battery" },
      { id: "compare", label: "Compare" },
    ],
  },
  {
    id: "biz", label: "For distributors", icon: "ti-building-store",
    views: [
      { id: "markets", label: "Market pathways", group: "Overview" },
      { id: "sell", label: "Sell to owners", group: "Customer owns it" },
      { id: "operator", label: "Unit economics", group: "You own it" },
      { id: "fleet", label: "Fleet and funding", group: "You own it" },
      { id: "retail", label: "Retail choice", group: "You supply power" },
      { id: "programs", label: "Export programs", group: "Reference" },
    ],
  },
];
const ALL_VIEWS = SECTIONS.flatMap((s) => s.views.map((v) => v.id));

/** Views in order, gathered under their group label (one unlabeled group if none). */
const groupsOf = (views) => views.reduce((gs, v) => {
  const last = gs.at(-1);
  if (last && last.label === v.group) last.views.push(v);
  else gs.push({ label: v.group, views: [v] });
  return gs;
}, []);

// The open view lives in the URL hash, so any of them can be linked to.
const viewFromHash = () => {
  const h = window.location.hash.slice(1);
  return ALL_VIEWS.includes(h) ? h : "size";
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
  const checkBattery = (b, reach) => { m.setBatId(b.id); m.setSys((p) => ({ ...p, reach })); setView("model"); };

  return (
    <div className="min-h-screen">
      <header className="bg-white border-b border-zinc-200">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 flex items-end justify-between gap-x-8 flex-wrap">
          <button onClick={() => setView("size")} className="py-3.5 flex items-center gap-2.5 text-[17px] font-semibold tracking-tight">
            <i className="ti ti-battery-3 text-[24px] text-[#00946f]" aria-hidden="true" />TOU Battery Modeler
          </button>
          <nav aria-label="Main" className="flex gap-1 -mb-px overflow-x-auto">
            {SECTIONS.map((s) => (
              <button key={s.id} onClick={() => setView(s.views[0].id)} aria-current={s.id === section.id ? "page" : undefined}
                className={`px-3 py-4 text-sm font-medium border-b-2 whitespace-nowrap transition-colors inline-flex items-center gap-1.5 ${s.id === section.id ? "border-zinc-900 text-zinc-900" : "border-transparent text-zinc-500 hover:text-zinc-900"}`}>
                <i className={`ti ${s.icon} text-[17px]`} aria-hidden="true" />{s.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className={`mx-auto px-4 sm:px-6 pt-6 pb-16 ${view === "programs" ? "max-w-[1000px]" : "max-w-[1240px]"}`}>
        <nav aria-label={section.label} className="flex flex-wrap items-end gap-x-3 gap-y-2.5 mb-5">
          {groupsOf(section.views).map((g) => (
            <div key={g.label ?? "all"} role={g.label ? "group" : undefined} aria-label={g.label} className="max-w-full">
              {g.label && <div className="text-xs font-medium text-zinc-500 mb-1 px-1">{g.label}</div>}
              <div className="flex p-1 rounded-lg bg-zinc-200/70 gap-1 overflow-x-auto w-fit max-w-full">
                {g.views.map((v) => (
                  <button key={v.id} onClick={() => setView(v.id)} aria-current={view === v.id ? "page" : undefined}
                    className={`px-3.5 py-1.5 text-sm font-medium rounded-md whitespace-nowrap transition-colors ${view === v.id ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-900"}`}>
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {view === "size" && <SizeTab m={m} onCheck={checkBattery} />}
        {view === "model" && <CalculatorTab m={m} onCompare={() => setView("compare")} />}
        {view === "compare" && <CompareTab m={m} onPick={() => setView("model")} />}
        {view === "markets" && <PathwaysTab m={m} onOpen={setView} />}
        {view === "sell" && <SellTab m={m} />}
        {view === "operator" && <OperatorTab m={m} />}
        {view === "fleet" && <FleetTab m={m} />}
        {view === "retail" && <RetailChoiceTab m={m} />}
        {view === "programs" && <ProgramsTab />}
      </main>

      <footer className="border-t border-zinc-200 bg-white">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-6 text-xs text-zinc-500 leading-relaxed flex justify-between gap-x-8 gap-y-3 flex-wrap">
          <p className="max-w-[640px]">
            Rates, battery specs, and market prices were entered by hand in mid-2026 and don't update themselves. Check them
            against your own bill and the seller's spec sheet before you buy. Your setup is saved only in this browser.
          </p>
          <button onClick={() => { if (window.confirm("Clear every setting on every page and start over?")) resetSetup(); }}
            className="text-zinc-500 underline underline-offset-2 hover:text-zinc-900 self-start">Reset everything</button>
        </div>
      </footer>
    </div>
  );
}
