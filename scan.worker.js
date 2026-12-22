// Runs the slow scans off the page's thread, reporting progress as it goes.
//   pairs  every plan × home × battery, ten years each (Market pathways)
//   sizes  every size on each of several plans (other rates in a state)

import { scanPairs } from "./pathways.js";
import { sizeSweep, recommendSize } from "./sizing.js";

self.onmessage = ({ data: { kind, payload } }) => {
  const progress = (done, total) => self.postMessage({ type: "progress", done, total });
  if (kind === "pairs") {
    const total = payload.plans.length;
    const result = scanPairs({ ...payload, onPlan: (done) => progress(done, total) });
    self.postMessage({ type: "done", result });
  } else if (kind === "sizes") {
    const { plans, args, reach, costs, premiums, target, cppWanted } = payload;
    const result = {};
    plans.forEach((plan, i) => {
      const rows = sizeSweep({ args: { ...args, plan, cppOn: cppWanted && !!plan.cpp }, reach, costs, premiumYr: premiums[plan.id] ?? 0 });
      result[plan.id] = { rows, ...recommendSize(rows, target) };
      progress(i + 1, plans.length);
    });
    self.postMessage({ type: "done", result });
  }
};
