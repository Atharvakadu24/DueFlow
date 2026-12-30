import { describe, expect, it, vi } from "vitest";
import {
  DEMO_DEBOUNCE_MS,
  DEMO_DEFAULT_CONTROLS,
  createDebouncedDispatcher,
  normalizeDemoInteger,
  parseDemoInrInputToPaise,
} from "@/lib/demo/controls";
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

  it("exposes biggestCustomer metadata for delay slider context", () => {
    const baseline = runSyntheticDemoScenario({ simulations: 200 });
    expect(baseline.biggestCustomer.customerName.length).toBeGreaterThan(0);
    expect(baseline.biggestCustomer.totalOutstandingPaise).toBeGreaterThan(0);
  });
});

describe("demo control helpers", () => {
  it("parses INR strings without coercing empty input to zero", () => {
    expect(parseDemoInrInputToPaise("")).toBeNull();
    expect(parseDemoInrInputToPaise("   ")).toBeNull();
    expect(parseDemoInrInputToPaise("-500")).toBeNull();
    expect(parseDemoInrInputToPaise("abc")).toBeNull();
    expect(parseDemoInrInputToPaise("0")).toBe(0);
    expect(parseDemoInrInputToPaise("1,85,000")).toBe(18_500_000);
    expect(parseDemoInrInputToPaise("2500.5")).toBe(250_050);
  });

  it("normalizes integer slider bounds safely", () => {
    expect(normalizeDemoInteger(Number.NaN, 0, 45)).toBe(0);
    expect(normalizeDemoInteger(-10, 0, 45)).toBe(0);
    expect(normalizeDemoInteger(60, 0, 45)).toBe(45);
    expect(normalizeDemoInteger(14.6, 0, 45)).toBe(15);
  });

  it("debounces rapid updates and cancels pending work on reset", () => {
    vi.useFakeTimers();
    try {
      const dispatcher = createDebouncedDispatcher<number>(DEMO_DEBOUNCE_MS);
      const calls: number[] = [];

      dispatcher.schedule(1, (v) => calls.push(v));
      dispatcher.schedule(2, (v) => calls.push(v));
      dispatcher.schedule(3, (v) => calls.push(v));
      expect(dispatcher.hasPending()).toBe(true);
      expect(calls).toEqual([]);

      vi.advanceTimersByTime(DEMO_DEBOUNCE_MS - 1);
      expect(calls).toEqual([]);

      vi.advanceTimersByTime(1);
      expect(dispatcher.hasPending()).toBe(false);
      expect(calls).toEqual([3]);

      dispatcher.schedule(4, (v) => calls.push(v));
      dispatcher.cancel();
      vi.advanceTimersByTime(DEMO_DEBOUNCE_MS);
      expect(calls).toEqual([3]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("restores identical baseline output from DEMO_DEFAULT_CONTROLS", () => {
    const baseline = runSyntheticDemoScenario();
    const reset = runSyntheticDemoScenario(DEMO_DEFAULT_CONTROLS.params);
    expect(reset).toEqual(baseline);
  });
});
