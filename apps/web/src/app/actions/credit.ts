"use server";

import { OrgAuthorizationError, requireOrgContext } from "@/lib/auth/org-context";
import type { CreditEvaluationResult } from "@/lib/credit/engine";
import { evaluateCreditSchema } from "@/lib/credit/schemas";
import { evaluateOrgCreditDecision } from "@/lib/credit/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { mapDatabaseError } from "@/lib/supabase/errors";
import type { ActionResult } from "./imports";

export interface EvaluateCreditResponse {
  readonly dataVersion: number;
  readonly evaluation: CreditEvaluationResult;
}

export async function evaluateCreditAction(input: {
  customerId: string;
  proposedAmountPaise: number;
  proposedIssueDate: string;
  proposedDueDate: string;
}): Promise<ActionResult<EvaluateCreditResponse>> {
  try {
    const orgContext = await requireOrgContext();
    const parsed = evaluateCreditSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid credit evaluation input",
      };
    }

    const supabase = await createSupabaseServerClient();
    const outcome = await evaluateOrgCreditDecision({
      supabase,
      orgId: orgContext.activeOrg.orgId,
      cashBufferPaise: orgContext.activeOrg.cashBufferPaise,
      input: parsed.data,
    });

    if (outcome.status !== "ready") {
      return { ok: false, error: outcome.message };
    }

    return {
      ok: true,
      data: {
        dataVersion: outcome.dataVersion,
        evaluation: outcome.evaluation,
      },
    };
  } catch (error) {
    if (error instanceof OrgAuthorizationError) {
      return { ok: false, error: error.message };
    }
    return {
      ok: false,
      error: mapDatabaseError(error, "credit.evaluate", "Unable to evaluate credit decision"),
    };
  }
}
