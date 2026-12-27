import { describe, expect, it } from "vitest";
import { runSyntheticDemoScenario } from "@/lib/demo/synthetic-demo";

describe("synthetic demo engine integration", () => {
  it("generates deterministic baseline forecast and chase recommendations", () => {
    const a = runSyntheticDemoScenario({ simulations: 200 });
    const b = runSyntheticDemoScenario({ simulations: 200 });

    expect(a).toEqual(b);
    expect(a.weeklyForecast).toHaveLength(8);
    expect(a.heroSamplePaths.length).toBeGreaterThan(0);
    expect(a.ledgerStats.customerCount).toBe(15);
    expect(a.totalOpenReceivablesPaise).toBeGreaterThan(0);
  });

  it("recalculates forecast when biggest customer pays later", () => {
    const baseline = runSyntheticDemoScenario({
      simulations: 300,
      biggestCustomerExtraDelayDays: 0,
    });
    const delayed = runSyntheticDemoScenario({
      simulations: 300,
      biggestCustomerExtraDelayDays: 30,
    });

    expect(delayed.expectedShortfallPaise).toBeGreaterThanOrEqual(baseline.expectedShortfallPaise);
    expect(delayed.biggestCustomerExtraDelayDays).toBe(30);
  });
});
