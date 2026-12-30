export interface DbErrorLike {
  readonly code?: unknown;
  readonly message?: unknown;
}

export interface MapDatabaseErrorOptions {
  readonly duplicateMessage?: string;
}

const INTERNAL_SQL_LEAK_PATTERN =
  /\b(?:relation|column|constraint|syntax error|pg_catalog|supabase_migrations|select\s+|insert\s+into|update\s+public\.|delete\s+from)\b/i;

function isSafeBusinessExceptionMessage(message: unknown): message is string {
  if (typeof message !== "string") {
    return false;
  }
  const trimmed = message.trim();
  if (trimmed.length === 0 || trimmed.length > 240) {
    return false;
  }
  if (trimmed.includes("\n") || INTERNAL_SQL_LEAK_PATTERN.test(trimmed)) {
    return false;
  }
  return true;
}

/**
 * Maps Supabase/PostgreSQL errors to safe user-facing messages while logging
 * only non-PII diagnostic metadata (context + SQLSTATE code).
 */
export function mapDatabaseError(
  error: unknown,
  context: string,
  fallbackMessage: string,
  options?: MapDatabaseErrorOptions,
): string {
  const errObj = error !== null && typeof error === "object" ? (error as DbErrorLike) : undefined;
  const code = typeof errObj?.code === "string" ? errObj.code : "unknown";

  console.error("[dueflow:db]", { context, code });

  switch (code) {
    case "42501":
      return "You do not have permission to perform this action.";
    case "23505":
      return options?.duplicateMessage ?? "A duplicate record already exists.";
    case "23503":
      return "A referenced record was not found in this organisation.";
    case "23514":
    case "22023":
    case "22P02":
    case "23502":
      return "The submitted data failed validation.";
    case "P0001":
      if (isSafeBusinessExceptionMessage(errObj?.message)) {
        return errObj.message.trim();
      }
      return fallbackMessage;
    default:
      return fallbackMessage;
  }
}
