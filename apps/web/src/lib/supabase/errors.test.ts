import { afterEach, describe, expect, it, vi } from "vitest";
import { mapDatabaseError } from "@/lib/supabase/errors";

describe("mapDatabaseError", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps known SQLSTATE codes to safe user-facing messages", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(
      mapDatabaseError({ code: "42501", message: "permission denied" }, "test.perm", "Fallback"),
    ).toBe("You do not have permission to perform this action.");
    expect(
      mapDatabaseError({ code: "23505", message: "duplicate key" }, "test.dup", "Fallback", {
        duplicateMessage: "Already imported.",
      }),
    ).toBe("Already imported.");
    expect(
      mapDatabaseError({ code: "23503", message: "fk violation" }, "test.fk", "Fallback"),
    ).toBe("A referenced record was not found in this organisation.");
    expect(
      mapDatabaseError({ code: "23514", message: "check failed" }, "test.chk", "Fallback"),
    ).toBe("The submitted data failed validation.");

    expect(spy).toHaveBeenCalledTimes(4);
    for (const call of spy.mock.calls) {
      expect(call[0]).toBe("[dueflow:db]");
      expect(Object.keys(call[1] as Record<string, unknown>)).toEqual(["context", "code"]);
    }
  });

  it("preserves safe P0001 business exceptions and blocks SQL leaks", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(
      mapDatabaseError(
        { code: "P0001", message: "Daily AI drafting limit (50 per 24h) reached." },
        "chase.draft",
        "Fallback",
      ),
    ).toBe("Daily AI drafting limit (50 per 24h) reached.");

    expect(
      mapDatabaseError(
        { code: "P0001", message: 'relation "public.invoices" does not exist' },
        "chase.draft",
        "Generic error",
      ),
    ).toBe("Generic error");
  });

  it("returns fallback without exposing internal details for unexpected DB errors", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = mapDatabaseError(
      {
        code: "42703",
        message: 'column "secret_internal_col" of relation "invoices" does not exist',
      },
      "reconcile.confirm",
      "Failed to confirm bank reconciliation",
    );

    expect(result).toBe("Failed to confirm bank reconciliation");
    expect(result).not.toContain("secret_internal_col");
    expect(result).not.toContain("invoices");
    expect(spy).toHaveBeenCalledWith("[dueflow:db]", {
      context: "reconcile.confirm",
      code: "42703",
    });
  });
});
