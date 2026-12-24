import { EngineValidationError, type IsoDateString } from "./types";

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/**
 * Parses a strict YYYY-MM-DD calendar date into an integer UTC day number.
 * Throws EngineValidationError if the format or calendar date is invalid.
 */
export function parseIsoDateToDayNumber(date: string, fieldName = "date"): number {
  const match = ISO_DATE_PATTERN.exec(date);
  if (!match) {
    throw new EngineValidationError(`${fieldName} must be a valid YYYY-MM-DD date, got "${date}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new EngineValidationError(`${fieldName} is not a valid calendar date: "${date}"`);
  }

  return Math.floor(utcMs / MS_PER_DAY);
}

/** Formats an integer UTC day number back to YYYY-MM-DD. */
export function dayNumberToIsoDate(dayNumber: number): IsoDateString {
  if (!Number.isSafeInteger(dayNumber)) {
    throw new EngineValidationError(`dayNumber must be a safe integer, got ${dayNumber}`);
  }
  const d = new Date(dayNumber * MS_PER_DAY);
  const year = String(d.getUTCFullYear()).padStart(4, "0");
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Returns (laterDate - earlierDate) in whole UTC calendar days. */
export function diffCalendarDays(laterDate: IsoDateString, earlierDate: IsoDateString): number {
  return (
    parseIsoDateToDayNumber(laterDate, "laterDate") -
    parseIsoDateToDayNumber(earlierDate, "earlierDate")
  );
}

/** Adds whole calendar days to a YYYY-MM-DD date. */
export function addCalendarDays(date: IsoDateString, days: number): IsoDateString {
  if (!Number.isSafeInteger(days)) {
    throw new EngineValidationError(`days must be a safe integer, got ${days}`);
  }
  return dayNumberToIsoDate(parseIsoDateToDayNumber(date, "date") + days);
}
