import type { BehaviourProfile, CustomerBehaviourKind, SynthConfig } from "./types.js";

export const BEHAVIOUR_PROFILES: Readonly<Record<CustomerBehaviourKind, BehaviourProfile>> = {
  reliable: {
    kind: "reliable",
    label: "Reliable",
    delayMeanDays: -1,
    delayStdDays: 3,
    lateTailProbability: 0.03,
    lateTailExtraDays: 10,
    partialPaymentProbability: 0.05,
    nonPaymentProbability: 0.01,
    unallocatedReceiptProbability: 0.03,
  },
  frequently_delayed: {
    kind: "frequently_delayed",
    label: "Frequently Delayed",
    delayMeanDays: 22,
    delayStdDays: 10,
    lateTailProbability: 0.2,
    lateTailExtraDays: 25,
    partialPaymentProbability: 0.35,
    nonPaymentProbability: 0.08,
    unallocatedReceiptProbability: 0.05,
  },
  highly_variable: {
    kind: "highly_variable",
    label: "Highly Variable",
    delayMeanDays: 10,
    delayStdDays: 22,
    lateTailProbability: 0.3,
    lateTailExtraDays: 35,
    partialPaymentProbability: 0.4,
    nonPaymentProbability: 0.1,
    unallocatedReceiptProbability: 0.08,
  },
  low_history: {
    kind: "low_history",
    label: "Low History",
    delayMeanDays: 8,
    delayStdDays: 8,
    lateTailProbability: 0.15,
    lateTailExtraDays: 18,
    partialPaymentProbability: 0.2,
    nonPaymentProbability: 0.05,
    unallocatedReceiptProbability: 0.02,
    maxInvoices: 3,
    recentWindowDays: 45,
  },
};

export const BEHAVIOUR_KINDS: readonly CustomerBehaviourKind[] = [
  "reliable",
  "frequently_delayed",
  "highly_variable",
  "low_history",
];

export interface ScenarioPreset {
  readonly name: string;
  readonly description: string;
  readonly config: Omit<SynthConfig, "seed" | "startDate" | "observationDate">;
}

export const DEFAULT_SCENARIO_PRESETS: Readonly<Record<string, ScenarioPreset>> = {
  balanced_sme: {
    name: "Balanced SME",
    description: "Mixed B2B manufacturing/distribution customer base.",
    config: {
      customers: {
        mode: "weighted",
        totalCustomers: 24,
        weights: {
          reliable: 0.45,
          frequently_delayed: 0.25,
          highly_variable: 0.15,
          low_history: 0.15,
        },
      },
      invoiceAmountRangePaise: { min: 150_000, max: 4_500_000 },
      invoiceCountRange: { min: 4, max: 14 },
      creditTermsDays: [15, 30, 45],
    },
  },
  delayed_collections: {
    name: "Delayed Collections",
    description: "Higher share of slow-paying and variable accounts.",
    config: {
      customers: {
        mode: "weighted",
        totalCustomers: 20,
        weights: {
          reliable: 0.2,
          frequently_delayed: 0.45,
          highly_variable: 0.25,
          low_history: 0.1,
        },
      },
      invoiceAmountRangePaise: { min: 250_000, max: 6_000_000 },
      invoiceCountRange: { min: 5, max: 16 },
      creditTermsDays: [30, 45, 60],
    },
  },
};
