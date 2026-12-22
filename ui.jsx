// Shared presentational components and formatters, used by every tab so the
// whole app reads as one visual system.

export const fm = (v) => (Math.round(v) < 0 ? "−" : "") + "$" + Math.abs(Math.round(v)).toLocaleString();
export const fp = (v) => (Math.round(v) < 0 ? "−" : "+") + "$" + Math.abs(Math.round(v)).toLocaleString();
export const pct = (v) => (v == null ? "n/a" : (v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(1) + "%");
/** Payback as seen from a finite horizon: not reached isn't the same as never. */
export const payback = (v, horizon, yearly) => (v !== Infinity ? v.toFixed(1) + " yrs" : yearly > 0 ? `Over ${horizon} yrs` : "Never");

/** Round axis ticks from 0 to just past max. */
export function niceTicks(max, count = 4) {
  const raw = Math.max(max, 1e-6) / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw - 1e-9);
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => +(i * step).toFixed(6));
}

const hour12 = (h) => ((h + 11) % 12) + 1;
const half = (h) => (h % 24 < 12 ? "AM" : "PM");
export const fmtHour = (h) => `${hour12(h)} ${half(h)}`;
/** [16,17,18] -> "4–7 PM"; runs may wrap midnight; several runs join with "and". */
export function fmtHours(hours) {
  if (!hours.length) return "";
  if (hours.length === 24) return "all day";
  const set = new Set(hours);
  const runs = hours.filter((h) => !set.has((h + 23) % 24)).map((a) => {
    let b = a;
    while (set.has(b % 24)) b++;
    return half(a) === half(b) ? `${hour12(a)}–${hour12(b)} ${half(b)}` : `${fmtHour(a)}–${fmtHour(b)}`;
  });
  return runs.length < 2 ? runs[0] : runs.slice(0, -1).join(", ") + " and " + runs.at(-1);
}

// What the binding constraint means, in an owner's terms.
export const BIND_TEXT = {
  energy: ["Storage", "The battery runs empty before peak prices end. More kWh would help; more output power wouldn't."],
  power: ["Output power", "Your home draws more at peak than the battery can put out, so some use stays on the meter with charge to spare. More kW would help; more kWh wouldn't."],
  charge: ["Charging speed", "Cheap hours end before the battery is full. A faster-charging unit would help."],
  load: ["Your peak-hour use", "Without exporting, a battery can only replace power your home is using. This one already covers all the peak-hour use it can reach, with charge left over, so a bigger one would earn nothing more."],
  none: ["The rate itself", "The gap between cheap and expensive hours is too thin to cover charging losses, so the battery stays idle."],
};

export function SectionTitle({ children, aside }) {
  return (
    <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2.5">
      <h2 className="text-base font-semibold text-zinc-900">{children}</h2>
      {aside}
    </div>
  );
}

export function PhaseLabel({ children, sub }) {
  return (
    <div className="mt-9 mb-4 pb-2 flex items-baseline justify-between gap-3 border-b border-zinc-300">
      <span className="text-lg font-semibold text-zinc-900">{children}</span>
      {sub && <span className="text-xs text-zinc-500">{sub}</span>}
    </div>
  );
}

export function Metric({ label, value, sub, positive }) {
  const color = positive === true ? "text-green-700" : positive === false ? "text-red-600" : "text-zinc-900";
  return (
    <div className="panel p-4">
      <div className="text-[13px] text-zinc-500 mb-1">{label}</div>
      <div className={`text-2xl leading-tight font-semibold ${color}`}>{value}</div>
      {sub && <div className="text-xs text-zinc-500 mt-1 leading-snug">{sub}</div>}
    </div>
  );
}

export function Row({ label, value, hint }) {
  return (
    <div className="flex justify-between py-1.5 text-sm gap-4 border-b border-zinc-100 last:border-0">
      <span className="text-zinc-500">{label}{hint && <span className="text-zinc-400 text-xs ml-1.5">{hint}</span>}</span>
      <span className="font-medium tabular-nums text-zinc-900 text-right">{value}</span>
    </div>
  );
}

/** `stack` puts the track under its label, for narrow columns. */
export function Slider({ label, value, onChange, min, max, step = 1, fmt = (v) => v, hint, disabled = false, stack = false }) {
  const input = (cls) => (
    <input type="range" aria-label={label} aria-valuetext={String(fmt(value))} min={min} max={max} step={step} value={value} disabled={disabled}
      onChange={(e) => onChange(+e.target.value)} className={`accent-blue-600 ${cls}`} />
  );
  if (stack) {
    return (
      <div className={`text-sm ${disabled ? "opacity-50" : ""}`}>
        <div className="flex justify-between gap-3">
          <span className="text-zinc-600">{label}</span>
          <span className="font-medium tabular-nums text-zinc-900">{fmt(value)}</span>
        </div>
        {input("w-full my-1 block")}
        {hint && <p className="text-xs text-zinc-500 leading-snug">{hint}</p>}
      </div>
    );
  }
  return (
    <div className={`flex items-center gap-3 text-sm flex-wrap ${disabled ? "opacity-50" : ""}`}>
      <span className="text-zinc-600 min-w-[160px]">{label}</span>
      {input("flex-1 min-w-[120px] max-w-[220px]")}
      <span className="font-medium tabular-nums min-w-[76px] text-zinc-900">{fmt(value)}</span>
      {hint && <span className="text-xs text-zinc-500">{hint}</span>}
    </div>
  );
}

const NOTE_TONES = {
  zinc: "bg-zinc-100 text-zinc-600",
  amber: "bg-amber-50 text-amber-900",
  red: "bg-red-50 text-red-800",
  green: "bg-green-50 text-green-800",
  purple: "bg-purple-50 text-purple-900",
};
export function Note({ children, tone = "zinc" }) {
  return <div className={`rounded-lg px-3.5 py-3 text-[13px] leading-relaxed ${NOTE_TONES[tone]}`}>{children}</div>;
}

export function NumberField({ label, value, onChange, step = 1, unit }) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <span className="text-zinc-600 min-w-[160px]">{label}</span>
      <input type="number" min={0} step={step} value={value} onChange={(e) => onChange(Math.max(0, +e.target.value || 0))} className="field w-24 tabular-nums" />
      {unit && <span className="text-xs text-zinc-500">{unit}</span>}
    </label>
  );
}

/** A row of mutually exclusive choices. options: [[value, label], ...] */
export function Segmented({ options, value, onChange, label }) {
  return (
    <div role="group" aria-label={label} className="flex p-0.5 rounded-lg bg-zinc-200/70">
      {options.map(([id, text]) => (
        <button key={String(id)} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`flex-1 px-2.5 py-1.5 text-[13px] font-medium rounded-md whitespace-nowrap transition-colors ${value === id ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-900"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Check({ checked, onChange, children, disabled }) {
  return (
    <label className="flex items-start gap-2 text-sm text-zinc-700 cursor-pointer">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4 mt-0.5 accent-blue-600 shrink-0" />
      <span>{children}</span>
    </label>
  );
}

/** A chart's numbers, for anyone who'd rather read them. */
export function DataTable({ head, rows }) {
  return (
    <details className="mt-2 text-xs text-zinc-500">
      <summary className="cursor-pointer hover:text-zinc-900 w-fit">Show as a table</summary>
      <div className="overflow-x-auto mt-2">
        <table className="w-full tabular-nums">
          <thead><tr>{head.map((h, i) => <th key={h} className={`py-1 px-2 font-medium ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r[0]} className="border-t border-zinc-100">
              {r.map((c, i) => <td key={i} className={`py-1 px-2 ${i ? "text-right text-zinc-700" : "text-left"}`}>{c}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  );
}

/** One titled group inside an inputs panel. */
export function InputGroup({ title, children }) {
  return (
    <section className="p-4 border-b border-zinc-200 last:border-0">
      <h2 className="text-[15px] font-semibold text-zinc-900 mb-2.5">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/** Inputs beside live results; on a phone, results first. */
export function InputsAndResults({ id = "setup", inputs, children }) {
  return (
    <div className="grid lg:grid-cols-[360px_minmax(0,1fr)] gap-x-8 gap-y-8 items-start">
      <div id={id} className="min-w-0 order-2 lg:order-1 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto rounded-xl">
        <div className="panel">{inputs}</div>
      </div>
      <div className="order-1 lg:order-2 min-w-0">{children}</div>
    </div>
  );
}

/** Phone-only shortcut from the results down to the inputs. */
export function JumpToInputs({ children, id = "setup" }) {
  return (
    <button type="button" onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" })}
      className="lg:hidden mt-3 text-sm font-medium text-blue-700">{children}</button>
  );
}

/** The answer to the page, in one line, with the reasoning under it. */
export function PageAnswer({ title, children, jump = "Change the assumptions" }) {
  return (
    <div className="mb-6">
      <h1 className="text-[26px] sm:text-[30px] leading-[1.18] font-semibold tracking-tight text-zinc-900">{title}</h1>
      <p className="mt-2.5 text-[15px] text-zinc-600 leading-relaxed max-w-[700px]">{children}</p>
      <JumpToInputs>{jump}</JumpToInputs>
    </div>
  );
}

/** Saves a table as a CSV file. */
export function downloadCsv(filename, head, rows) {
  const cell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function CsvButton({ onClick }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-blue-700 hover:text-blue-900">
      <i className="ti ti-download text-[15px]" aria-hidden="true" />Download CSV
    </button>
  );
}

/** A scan that's still running. */
export function Progress({ value, children }) {
  return (
    <div role="status" className="flex items-center gap-3 text-[13px] text-zinc-600">
      <div className="h-1.5 w-40 rounded-full bg-zinc-200 overflow-hidden">
        <div className="h-full rounded-full bg-blue-600 transition-[width]" style={{ width: `${Math.round(value * 100)}%` }} />
      </div>
      {children}
    </div>
  );
}

const CHIP = {
  yes: ["ti-circle-check", "text-green-800 bg-green-50"],
  no: ["ti-circle-x", "text-red-800 bg-red-50"],
  near: ["ti-adjustments", "text-amber-900 bg-amber-50"],
  na: ["ti-minus", "text-zinc-500 bg-zinc-100"],
};
/** A verdict with an icon and a word, never color alone. */
export function Chip({ kind, children, wrap = false }) {
  const [icon, cls] = CHIP[kind];
  return (
    <span className={`inline-flex items-start gap-1 px-1.5 py-0.5 rounded text-xs font-medium ${wrap ? "" : "whitespace-nowrap"} ${cls}`}>
      <i className={`ti ${icon} text-[13px] leading-4`} aria-hidden="true" />{children}
    </span>
  );
}

// Shared chart styling so every chart uses the same type and tooltip.
export const C = { grid: "#a9b4bd", battery: "#00946f", charge: "#257de0", operator: "#257de0", rule: "#e3e8eb", zero: "#8a969f" };
export const AXIS_TICK = { fontSize: 11, fill: "#5b6771" };
export const AXIS = { tick: AXIS_TICK, axisLine: false, tickLine: false };
export const GRID = { stroke: C.rule, vertical: false };
export const TOOLTIP_STYLE = { fontSize: 12, borderRadius: 8, border: "1px solid #d5dce0", boxShadow: "0 4px 12px rgba(20,32,43,0.10)" };
// Legend names in ink, colored mark beside them, in stacking order.
export const LEGEND = { iconType: "circle", iconSize: 8, itemSorter: null, formatter: (v) => <span className="text-zinc-600">{v}</span> };
export const LEGEND_STYLE = { fontSize: 12, paddingTop: 6, color: "#55626c" };
