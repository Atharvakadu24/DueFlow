const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_SLASH_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const DMY_DASH_RE = /^(\d{1,2})-(\d{1,2})-(\d{4})$/;

function formatValidatedUtcDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  const yyyy = String(year).padStart(4, "0");
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Parses YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or Date objects into strict YYYY-MM-DD.
 */
export function parseImportDate(raw: unknown): string | null {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return null;
    }
    return formatValidatedUtcDate(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate());
  }

  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const iso = ISO_DATE_RE.exec(trimmed);
  if (iso) {
    return formatValidatedUtcDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  const dmySlash = DMY_SLASH_RE.exec(trimmed);
  if (dmySlash) {
    return formatValidatedUtcDate(Number(dmySlash[3]), Number(dmySlash[2]), Number(dmySlash[1]));
  }

  const dmyDash = DMY_DASH_RE.exec(trimmed);
  if (dmyDash) {
    return formatValidatedUtcDate(Number(dmyDash[3]), Number(dmyDash[2]), Number(dmyDash[1]));
  }

  return null;
}

/**
 * Parses Indian/standard currency strings (e.g. "₹1,25,000.50", "Rs. 500", 1250.5)
 * into positive integer paise. Returns null for negative, zero, or malformed values.
 */
export function parsePaiseAmount(raw: unknown): number | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) {
      return null;
    }
    const scaled = Math.round(raw * 100);
    if (Math.abs(raw * 100 - scaled) > 1e-6) {
      return null;
    }
    return Number.isSafeInteger(scaled) && scaled > 0 ? scaled : null;
  }

  if (typeof raw !== "string") {
    return null;
  }

  let cleaned = raw.trim();
  if (cleaned.length === 0) {
    return null;
  }

  // Reject negative signs or accounting parentheses
  if (cleaned.startsWith("-") || (cleaned.startsWith("(") && cleaned.endsWith(")"))) {
    return null;
  }

  cleaned = cleaned.replace(/^(₹|rs\.?|inr)\s*/i, "");
  cleaned = cleaned.replace(/,/g, "").trim();

  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }

  const [wholePart = "0", fracPart = ""] = cleaned.split(".");
  const whole = Number(wholePart);
  const paise = Number(fracPart.padEnd(2, "0"));
  const total = whole * 100 + paise;

  if (!Number.isSafeInteger(total) || total <= 0) {
    return null;
  }
  return total;
}

export function parseNonNegativeInt(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
