"use server";

import { z } from "zod";
import { OrgAuthorizationError, requireOrgContext } from "@/lib/auth/org-context";
import { getKolkataTodayIsoDate } from "@/lib/forecast/input-builder";
import { loadAndRunOrgForecastWithClient, type LoadForecastOutcome } from "@/lib/forecast/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const recordCashBalanceSchema = z.object({
  asOfDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format."),
  balanceInr: z
    .string()
    .trim()
    .regex(/^\d+(?:\.\d{1,2})?$/, "Enter a non-negative INR amount (up to 2 decimals)."),
});

export type CashBalanceActionResult =
  | { readonly ok: true; readonly asOfDate: string; readonly balancePaise: number }
  | { readonly ok: false; readonly error: string };

export async function recordCashBalanceAction(input: {
  readonly asOfDate?: string;
  readonly balanceInr: string;
}): Promise<CashBalanceActionResult> {
  const parsed = recordCashBalanceSchema.safeParse({
    asOfDate: input.asOfDate ?? getKolkataTodayIsoDate(),
    balanceInr: input.balanceInr,
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid cash balance input.",
    };
  }

  const [wholePart = "0", fracPart = ""] = parsed.data.balanceInr.split(".");
  const balancePaise = Number(wholePart) * 100 + Number(fracPart.padEnd(2, "0"));
  if (!Number.isSafeInteger(balancePaise) || balancePaise < 0) {
    return { ok: false, error: "Cash balance amount is out of range." };
  }

  let orgContext;
  try {
    orgContext = await requireOrgContext({ allowedRoles: ["owner", "accounts"] });
  } catch (err) {
    if (err instanceof OrgAuthorizationError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "Not authorized to record cash balance." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("cash_balances").upsert(
    {
      org_id: orgContext.activeOrg.orgId,
      as_of_date: parsed.data.asOfDate,
      balance_paise: balancePaise,
      recorded_by: orgContext.user.id,
    },
    { onConflict: "org_id,as_of_date" },
  );

  if (error) {
    return { ok: false, error: "Could not save cash balance." };
  }

  return { ok: true, asOfDate: parsed.data.asOfDate, balancePaise };
}

export async function refreshForecastAction(): Promise<LoadForecastOutcome> {
  let orgContext;
  try {
    orgContext = await requireOrgContext();
  } catch {
    return { status: "error", message: "Authentication required to run forecast." };
  }

  const supabase = await createSupabaseServerClient();
  return loadAndRunOrgForecastWithClient({
    supabase,
    orgId: orgContext.activeOrg.orgId,
    userId: orgContext.user.id,
    role: orgContext.activeOrg.role,
    cashBufferPaise: orgContext.activeOrg.cashBufferPaise,
  });
}
