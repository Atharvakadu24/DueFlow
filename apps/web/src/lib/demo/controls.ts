import {
  DEMO_DEFAULT_BUFFER_PAISE,
  DEMO_DEFAULT_OPENING_CASH_PAISE,
  type DemoScenarioParams,
} from "./synthetic-demo";

export const DEMO_DEBOUNCE_MS = 140;

export type DemoControlScenarioParams = Required<Omit<DemoScenarioParams, "simulations">>;

export interface DemoControlDefaults {
  openingInrInput: string;
  bufferInrInput: string;
  extraDelayDays: number;
  chaseSuccessPct: number;
  chaseDays: number;
  whatIfId: string | null;
  params: DemoControlScenarioParams;
}

export const DEMO_DEFAULT_CONTROLS: DemoControlDefaults = {
  openingInrInput: String(Math.round(DEMO_DEFAULT_OPENING_CASH_PAISE / 100)),
  bufferInrInput: String(Math.round(DEMO_DEFAULT_BUFFER_PAISE / 100)),
  extraDelayDays: 0,
  chaseSuccessPct: 50,
  chaseDays: 7,
  whatIfId: null,
  params: {
    openingCashPaise: DEMO_DEFAULT_OPENING_CASH_PAISE,
    cashBufferPaise: DEMO_DEFAULT_BUFFER_PAISE,
    biggestCustomerExtraDelayDays: 0,
    chaseSuccessProbability: 0.5,
    chasePaymentDays: 7,
    whatIfInvoiceId: null,
  },
};

/**
 * Parses a user-entered INR amount string into integer paise.
 * Returns null for empty, whitespace-only, non-finite, or negative inputs
 * so temporarily cleared inputs are not coerced to zero mid-edit.
 */
export function parseDemoInrInputToPaise(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const normalized = trimmed.replaceAll(",", "");
  const numeric = Number(normalized);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return null;
  }
  return Math.round(numeric * 100);
}

/**
 * Clamps and normalizes a numeric slider/input value into a finite integer range.
 */
export function normalizeDemoInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  const rounded = Math.round(value);
  return Math.min(max, Math.max(min, rounded));
}

export interface DebouncedDispatcher<T> {
  schedule: (payload: T, callback: (latest: T) => void) => void;
  cancel: () => void;
  hasPending: () => boolean;
}

/**
 * Creates a debounced dispatcher that cancels any queued callback when a newer
 * payload arrives or when cancel() is called, ensuring only the latest input runs.
 */
export function createDebouncedDispatcher<T>(delayMs: number): DebouncedDispatcher<T> {
  let timerId: ReturnType<typeof setTimeout> | null = null;

  return {
    schedule(payload: T, callback: (latest: T) => void) {
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      timerId = setTimeout(() => {
        timerId = null;
        callback(payload);
      }, delayMs);
    },
    cancel() {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    },
    hasPending() {
      return timerId !== null;
    },
  };
}
