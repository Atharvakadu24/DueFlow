"use server";

import { OrgAuthorizationError, hasMinimumRole, requireOrgContext } from "@/lib/auth/org-context";
import {
  createScenarioSchema,
  deleteScenarioSchema,
  runScenarioSchema,
  updateScenarioSchema,
  type ScenarioAssumption,
} from "@/lib/scenarios/schemas";
import {
  evaluateOrgScenario,
  mapScenarioRow,
  type ScenarioRecord,
  type StoredScenarioResult,
} from "@/lib/scenarios/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { mapDatabaseError } from "@/lib/supabase/errors";
import type { ActionResult } from "./imports";

function formatActionError(error: unknown, context: string, fallback: string): string {
  if (error instanceof OrgAuthorizationError) {
    return error.message;
  }
  return mapDatabaseError(error, context, fallback);
}

async function verifyOrgReferences(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  orgId: string,
  assumptions: readonly ScenarioAssumption[],
): Promise<string | null> {
  const customerIds = Array.from(
    new Set(
      assumptions
        .filter(
          (a): a is Extract<ScenarioAssumption, { type: "customer_delay" }> =>
            a.type === "customer_delay",
        )
        .map((a) => a.customerId),
    ),
  );
  const invoiceIds = Array.from(
    new Set(
      assumptions
        .filter(
          (a): a is Extract<ScenarioAssumption, { type: "invoice_timing_shift" }> =>
            a.type === "invoice_timing_shift",
        )
        .map((a) => a.invoiceId),
    ),
  );

  if (customerIds.length > 0) {
    const { data, error } = await supabase
      .from("customers")
      .select("id")
      .eq("org_id", orgId)
      .in("id", customerIds);
    if (error || (data?.length ?? 0) !== customerIds.length) {
      return "One or more selected customers do not belong to this organisation.";
    }
  }

  if (invoiceIds.length > 0) {
    const { data, error } = await supabase
      .from("invoices")
      .select("id")
      .eq("org_id", orgId)
      .in("id", invoiceIds);
    if (error || (data?.length ?? 0) !== invoiceIds.length) {
      return "One or more selected invoices do not belong to this organisation.";
    }
  }

  return null;
}

export async function createScenarioAction(input: {
  name: string;
  description?: string;
  assumptions: readonly ScenarioAssumption[];
}): Promise<ActionResult<ScenarioRecord>> {
  try {
    const orgContext = await requireOrgContext({ allowedRoles: ["owner", "accounts"] });
    const parsed = createScenarioSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid scenario details",
      };
    }

    const supabase = await createSupabaseServerClient();
    const refError = await verifyOrgReferences(
      supabase,
      orgContext.activeOrg.orgId,
      parsed.data.assumptions,
    );
    if (refError) {
      return { ok: false, error: refError };
    }

    const { data, error } = await supabase
      .from("scenarios")
      .insert({
        org_id: orgContext.activeOrg.orgId,
        name: parsed.data.name,
        description: parsed.data.description || null,
        assumptions_json: parsed.data.assumptions,
        created_by: orgContext.user.id,
      })
      .select(
        "id, org_id, name, description, assumptions_json, last_result_json, created_by, version, created_at, updated_at",
      )
      .single();

    if (error || !data) {
      return {
        ok: false,
        error: mapDatabaseError(error, "scenarios.create", "Failed to create scenario"),
      };
    }

    return { ok: true, data: mapScenarioRow(data as Record<string, unknown>) };
  } catch (error) {
    return {
      ok: false,
      error: formatActionError(error, "scenarios.create", "Unable to create scenario"),
    };
  }
}

export async function updateScenarioAction(input: {
  scenarioId: string;
  name: string;
  description?: string;
  assumptions: readonly ScenarioAssumption[];
}): Promise<ActionResult<ScenarioRecord>> {
  try {
    const orgContext = await requireOrgContext({ allowedRoles: ["owner", "accounts"] });
    const parsed = updateScenarioSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid scenario update",
      };
    }

    const supabase = await createSupabaseServerClient();
    const refError = await verifyOrgReferences(
      supabase,
      orgContext.activeOrg.orgId,
      parsed.data.assumptions,
    );
    if (refError) {
      return { ok: false, error: refError };
    }

    const { data, error } = await supabase
      .from("scenarios")
      .update({
        name: parsed.data.name,
        description: parsed.data.description || null,
        assumptions_json: parsed.data.assumptions,
        last_result_json: null,
      })
      .eq("org_id", orgContext.activeOrg.orgId)
      .eq("id", parsed.data.scenarioId)
      .select(
        "id, org_id, name, description, assumptions_json, last_result_json, created_by, version, created_at, updated_at",
      )
      .single();

    if (error || !data) {
      return {
        ok: false,
        error: mapDatabaseError(error, "scenarios.update", "Failed to update scenario"),
      };
    }

    return { ok: true, data: mapScenarioRow(data as Record<string, unknown>) };
  } catch (error) {
    return {
      ok: false,
      error: formatActionError(error, "scenarios.update", "Unable to update scenario"),
    };
  }
}

export async function deleteScenarioAction(input: {
  scenarioId: string;
}): Promise<ActionResult<{ readonly deletedId: string }>> {
  try {
    const orgContext = await requireOrgContext({ allowedRoles: ["owner", "accounts"] });
    const parsed = deleteScenarioSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid scenario ID",
      };
    }

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase
      .from("scenarios")
      .delete()
      .eq("org_id", orgContext.activeOrg.orgId)
      .eq("id", parsed.data.scenarioId);

    if (error) {
      return {
        ok: false,
        error: mapDatabaseError(error, "scenarios.delete", "Failed to delete scenario"),
      };
    }

    return { ok: true, data: { deletedId: parsed.data.scenarioId } };
  } catch (error) {
    return {
      ok: false,
      error: formatActionError(error, "scenarios.delete", "Unable to delete scenario"),
    };
  }
}

export async function runScenarioAction(input: {
  scenarioId?: string;
  assumptions?: readonly ScenarioAssumption[];
}): Promise<ActionResult<StoredScenarioResult>> {
  try {
    const orgContext = await requireOrgContext();
    const parsed = runScenarioSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid scenario run request",
      };
    }

    const supabase = await createSupabaseServerClient();
    let assumptions: readonly ScenarioAssumption[] | undefined = parsed.data.assumptions;

    if (parsed.data.scenarioId && !assumptions) {
      const { data: scenarioRow, error: loadErr } = await supabase
        .from("scenarios")
        .select("assumptions_json")
        .eq("org_id", orgContext.activeOrg.orgId)
        .eq("id", parsed.data.scenarioId)
        .maybeSingle();

      if (loadErr || !scenarioRow) {
        return { ok: false, error: "Scenario not found in active organisation." };
      }

      const mapped = mapScenarioRow({
        id: parsed.data.scenarioId,
        org_id: orgContext.activeOrg.orgId,
        name: "Saved",
        assumptions_json: scenarioRow.assumptions_json,
        created_by: orgContext.user.id,
        created_at: "",
        updated_at: "",
      });
      assumptions = mapped.assumptions;
    }

    if (!assumptions || assumptions.length === 0) {
      return { ok: false, error: "Add at least one assumption before running a scenario." };
    }

    const evaluation = await evaluateOrgScenario({
      supabase,
      orgId: orgContext.activeOrg.orgId,
      cashBufferPaise: orgContext.activeOrg.cashBufferPaise,
      assumptions,
    });

    if (evaluation.status !== "ready") {
      return { ok: false, error: evaluation.message };
    }

    const storedResult: StoredScenarioResult = {
      dataVersion: evaluation.dataVersion,
      engineVersion: evaluation.engineVersion,
      ranAt: evaluation.ranAt,
      comparison: evaluation.comparison,
    };

    if (parsed.data.scenarioId && hasMinimumRole(orgContext.activeOrg.role, "accounts")) {
      await supabase
        .from("scenarios")
        .update({ last_result_json: storedResult })
        .eq("org_id", orgContext.activeOrg.orgId)
        .eq("id", parsed.data.scenarioId);
    }

    return { ok: true, data: storedResult };
  } catch (error) {
    return {
      ok: false,
      error: formatActionError(error, "scenarios.run", "Unable to run scenario"),
    };
  }
}
