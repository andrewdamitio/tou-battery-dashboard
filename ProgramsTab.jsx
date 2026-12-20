// Reference only: what becomes available to a battery that CAN export. Nothing
// here feeds the model.

import { HARDWIRED_ONLY } from "./tariffs.js";
import { Note } from "./ui.jsx";

export default function ProgramsTab() {
  return (
    <div>
      <h1 className="text-[26px] leading-tight font-semibold tracking-tight mb-1.5">What you give up by not exporting</h1>
      <p className="text-[15px] text-zinc-600 mb-4 leading-relaxed">
        These utility programs pay for power a battery sends to the grid. The battery in this model never does, so none of
        this money is counted anywhere else. It's a reference list, not a model.
      </p>
      <div className="mb-5"><Note>
        Each one requires a wired-in, export-capable battery from an approved list. Getting there takes a subpanel or transfer
        switch ($1,500–4,000 installed), grid interconnection, and utility approval. The payoff can be real: a 5 kW system earns
        roughly $1,100–$1,650 a year on Massachusetts ConnectedSolutions alone. That's a different purchase from a plug-in
        unit, and for a company it's an installation business.
      </Note></div>

      <div className="p-4 panel text-sm space-y-3">
        {HARDWIRED_ONLY.map((h) => (
          <div key={h.n} className="grid md:grid-cols-[220px_1fr] gap-x-4">
            <span className="font-medium text-zinc-700">{h.n}</span>
            <span className="text-zinc-500">{h.v}</span>
          </div>
        ))}
        <p className="text-zinc-400 pt-2 border-t border-zinc-200">
          Every one requires grid interconnection, export capability, and approved hardware. Watch for a program that adds
          a load-reduction-only device class: that would let a plug-in unit qualify without the subpanel, and it's the
          reason to keep checking this list.
        </p>
      </div>
    </div>
  );
}
