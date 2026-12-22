// One background worker per kind of scan. A newer request for the same kind
// replaces an unfinished one, so dragging a slider never queues up stale work.
// Finished results are kept by key, so going back to a page is instant.

import { useEffect, useState } from "react";

const slots = {};
const cache = new Map();
const KEEP = 12;

function start(kind, payload, onMessage) {
  const old = slots[kind];
  if (old?.busy) { old.worker.terminate(); delete slots[kind]; }
  const slot = (slots[kind] ??= { worker: new Worker(new URL("./scan.worker.js", import.meta.url), { type: "module" }) });
  slot.busy = true;
  slot.worker.onmessage = ({ data }) => {
    if (data.type === "done") slot.busy = false;
    onMessage(data);
  };
  slot.worker.postMessage({ kind, payload });
  return () => {
    // Nobody wants this answer any more: stop computing it.
    if (slot.busy && slots[kind] === slot) { slot.worker.terminate(); delete slots[kind]; }
    else slot.worker.onmessage = null;
  };
}

/**
 * @param key    everything the result depends on, as a string
 * @param build  () => payload, only called when the result isn't cached
 * @returns { result, done, progress } — result is null until done
 */
export function useScan(kind, key, build, enabled = true) {
  const id = `${kind}:${key}`;
  const [state, setState] = useState({ id: null });
  useEffect(() => {
    if (!enabled) return;
    if (cache.has(id)) { setState({ id, result: cache.get(id), done: true, progress: 1 }); return; }
    setState({ id, result: null, done: false, progress: 0 });
    let stop = () => {};
    // A short wait first, so a burst of changes starts one scan, not many.
    const timer = setTimeout(() => {
      stop = start(kind, build(), (msg) => {
        if (msg.type === "progress") setState((s) => (s.id === id ? { ...s, progress: msg.done / msg.total } : s));
        else {
          cache.set(id, msg.result);
          if (cache.size > KEEP) cache.delete(cache.keys().next().value);
          setState({ id, result: msg.result, done: true, progress: 1 });
        }
      });
    }, 150);
    return () => { clearTimeout(timer); stop(); };
  }, [id, enabled]);
  if (cache.has(id)) return { result: cache.get(id), done: true, progress: 1 };
  return state.id === id ? state : { result: null, done: false, progress: 0 };
}
