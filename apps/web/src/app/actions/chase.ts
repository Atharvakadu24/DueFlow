"use server";

import { diffCalendarDays } from "@dueflow/engine";
import { z } from "zod";
import { OrgAuthorizationError, requireOrgContext } from "@/lib/auth/org-context";
import {
  MAX_DAILY_AI_DRAFTS_PER_ORG,
  formatInrExact,
  generateCollectionDraft,
  type DraftChannel,
  type DraftTone,
  type GeneratedCollectionDraft,
} from "@/lib/chase/drafting";
import {
  evaluateChaseWhatIfWithClient,
  loadOrgChaseQueueWithClient,
  type ChaseWhatIfResult,
  type LoadChaseQueueOutcome,
} from "@/lib/chase/service";
import { getKolkataTodayIsoDate } from "@/lib/forecast/input-builder";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_LIKE_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const refreshChaseQueueSchema = z.object({
  chaseSuccessProbability: z.number().min(0).max(1),
  chasePaymentDays: z.number().int().min(1).max(84),
});

const whatIfSchema = z.object({
  invoiceId: z.string().trim().regex(UUID_LIKE_REGEX, "Invalid invoice identifier."),
  chaseSuccessProbability: z.number().min(0).max(1),
  chasePaymentDays: z.number().int().min(1).max(84),
});

const recordFollowUpSchema = z
  .object({
    invoiceId: z.string().trim().regex(UUID_LIKE_REGEX, "Invalid invoice identifier."),
    channel: z.enum(["email", "phone", "whatsapp", "other"]),
    outcome: z.enum(["sent", "reached", "no_response", "disputed", "promised"]),
    notes: z.string().trim().max(1000, "Notes must be 1,000 characters or fewer.").optional(),
    promisedDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Promised date must be YYYY-MM-DD.")
      .optional(),
    promisedAmountInr: z
      .string()
      .trim()
      .regex(/^\d+(?:\.\d{1,2})?$/, "Promised amount must be a valid INR value.")
      .optional(),
  })
  .refine(
    (val) => {
      if (val.outcome !== "promised") {
        return true;
      }
      return Boolean(val.promisedDate && val.promisedAmountInr);
    },
    {
      message: "Promised date and promised amount are required when outcome is 'promised'.",
    },
  );

export async function refreshChaseQueueAction(input: {
  readonly chaseSuccessProbability: number;
  readonly chasePaymentDays: number;
}): Promise<LoadChaseQueueOutcome> {
  const parsed = refreshChaseQueueSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Invalid chase parameters.",
    };
  }

  let orgContext;
  try {
    orgContext = await requireOrgContext();
  } catch {
    return { status: "error", message: "Authentication required." };
  }

  const supabase = await createSupabaseServerClient();
  return loadOrgChaseQueueWithClient({
    supabase,
    orgId: orgContext.activeOrg.orgId,
    cashBufferPaise: orgContext.activeOrg.cashBufferPaise,
    chaseSuccessProbability: parsed.data.chaseSuccessProbability,
    chasePaymentDays: parsed.data.chasePaymentDays,
  });
}

export async function runChaseWhatIfAction(input: {
  readonly invoiceId: string;
  readonly chaseSuccessProbability: number;
  readonly chasePaymentDays: number;
}): Promise<
  | { readonly ok: true; readonly result: ChaseWhatIfResult }
  | { readonly ok: false; readonly error: string }
> {
  const parsed = whatIfSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid what-if parameters." };
  }

  let orgContext;
  try {
    orgContext = await requireOrgContext();
  } catch {
    return { ok: false, error: "Authentication required." };
  }

  const supabase = await createSupabaseServerClient();
  return evaluateChaseWhatIfWithClient({
    supabase,
    orgId: orgContext.activeOrg.orgId,
    cashBufferPaise: orgContext.activeOrg.cashBufferPaise,
    invoiceId: parsed.data.invoiceId,
    chaseSuccessProbability: parsed.data.chaseSuccessProbability,
    chasePaymentDays: parsed.data.chasePaymentDays,
  });
}

export async function recordFollowUpAction(input: {
  readonly invoiceId: string;
  readonly channel: "email" | "phone" | "whatsapp" | "other";
  readonly outcome: "sent" | "reached" | "no_response" | "disputed" | "promised";
  readonly notes?: string;
  readonly promisedDate?: string;
  readonly promisedAmountInr?: string;
}): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }> {
  const parsed = recordFollowUpSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid follow-up details." };
  }

  let orgContext;
  try {
    orgContext = await requireOrgContext({ allowedRoles: ["owner", "accounts"] });
  } catch (err) {
    if (err instanceof OrgAuthorizationError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "Not authorized to record follow-ups." };
  }

  let promisedAmountPaise: number | null = null;
  if (parsed.data.outcome === "promised" && parsed.data.promisedAmountInr) {
    const [wholePart = "0", fracPart = ""] = parsed.data.promisedAmountInr.split(".");
    promisedAmountPaise = Number(wholePart) * 100 + Number(fracPart.padEnd(2, "0"));
    if (!Number.isSafeInteger(promisedAmountPaise) || promisedAmountPaise <= 0) {
      return { ok: false, error: "Promised amount must be greater than zero." };
    }
  }

  const supabase = await createSupabaseServerClient();

  const { data: invoice, error: invError } = await supabase
    .from("invoices")
    .select("id, voided_at")
    .eq("org_id", orgContext.activeOrg.orgId)
    .eq("id", parsed.data.invoiceId)
    .maybeSingle();

  if (invError || !invoice || invoice.voided_at !== null) {
    return { ok: false, error: "Invoice not found or is voided in active organisation." };
  }

  const cleanNotes = parsed.data.notes?.trim() ? parsed.data.notes.trim() : null;

  const { error: followError } = await supabase.from("follow_ups").insert({
    org_id: orgContext.activeOrg.orgId,
    invoice_id: parsed.data.invoiceId,
    channel: parsed.data.channel,
    outcome: parsed.data.outcome,
    notes: cleanNotes,
    created_by: orgContext.user.id,
  });

  if (followError) {
    return { ok: false, error: "Could not record follow-up." };
  }

  const hasPromise =
    parsed.data.outcome === "promised" &&
    parsed.data.promisedDate !== undefined &&
    promisedAmountPaise !== null;

  if (hasPromise) {
    const { error: promiseError } = await supabase.from("promises").insert({
      org_id: orgContext.activeOrg.orgId,
      invoice_id: parsed.data.invoiceId,
      promised_date: parsed.data.promisedDate,
      promised_amount_paise: promisedAmountPaise,
      status: "pending",
      notes: cleanNotes,
      created_by: orgContext.user.id,
    });

    if (promiseError) {
      return { ok: false, error: "Follow-up saved, but payment promise could not be recorded." };
    }
  }

  await supabase.from("audit_log").insert({
    org_id: orgContext.activeOrg.orgId,
    actor_user_id: orgContext.user.id,
    action: "chase.follow_up_recorded",
    entity_type: "invoice",
    entity_id: parsed.data.invoiceId,
    metadata: {
      channel: parsed.data.channel,
      outcome: parsed.data.outcome,
      has_promise: hasPromise,
    },
  });

  return { ok: true };
}

const generateDraftSchema = z.object({
  invoiceId: z.string().trim().regex(UUID_LIKE_REGEX, "Invalid invoice identifier."),
  channel: z.enum(["email", "whatsapp", "phone"]),
  tone: z.enum(["professional", "friendly", "firm"]),
});

export async function generateChaseDraftAction(input: {
  readonly invoiceId: string;
  readonly channel: DraftChannel;
  readonly tone: DraftTone;
}): Promise<
  | { readonly ok: true; readonly draft: GeneratedCollectionDraft }
  | { readonly ok: false; readonly error: string }
> {
  const parsed = generateDraftSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid draft request." };
  }

  let orgContext;
  try {
    orgContext = await requireOrgContext({ allowedRoles: ["owner", "accounts"] });
  } catch (err) {
    if (err instanceof OrgAuthorizationError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "Not authorized to generate collection drafts." };
  }

  const supabase = await createSupabaseServerClient();

  const { data: invoice, error: invError } = await supabase
    .from("invoice_balances")
    .select("invoice_id, customer_id, invoice_number, due_date, outstanding_paise, voided_at")
    .eq("org_id", orgContext.activeOrg.orgId)
    .eq("invoice_id", parsed.data.invoiceId)
    .maybeSingle();

  if (
    invError ||
    !invoice ||
    invoice.voided_at !== null ||
    Number(invoice.outstanding_paise) <= 0
  ) {
    return { ok: false, error: "Open invoice not found in active organisation." };
  }

  // Strictly select only non-PII structured fields (never phone, email, or free-text notes).
  const [custRes, followRes, promiseRes] = await Promise.all([
    supabase
      .from("customers")
      .select("name")
      .eq("org_id", orgContext.activeOrg.orgId)
      .eq("id", String(invoice.customer_id))
      .maybeSingle(),
    supabase
      .from("follow_ups")
      .select("outcome, contacted_at")
      .eq("org_id", orgContext.activeOrg.orgId)
      .eq("invoice_id", parsed.data.invoiceId)
      .order("contacted_at", { ascending: false }),
    supabase
      .from("promises")
      .select("promised_date, promised_amount_paise, status")
      .eq("org_id", orgContext.activeOrg.orgId)
      .eq("invoice_id", parsed.data.invoiceId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (custRes.error || !custRes.data || followRes.error || promiseRes.error) {
    return { ok: false, error: "Could not load invoice context for drafting." };
  }

  // Atomically reserve 1 slot in the 24h per-org quota before calling any external AI provider.
  const { data: usageId, error: reserveError } = await supabase.rpc("reserve_ai_draft_quota", {
    p_org_id: orgContext.activeOrg.orgId,
    p_feature: "chase_message_draft",
    p_daily_limit: MAX_DAILY_AI_DRAFTS_PER_ORG,
  });

  if (reserveError || typeof usageId !== "string" || usageId.length === 0) {
    const msg = reserveError?.message ?? "";
    if (/daily ai drafting limit/i.test(msg)) {
      return {
        ok: false,
        error: `Daily AI drafting limit (${MAX_DAILY_AI_DRAFTS_PER_ORG} per 24h) reached for this organisation.`,
      };
    }
    return { ok: false, error: "Could not reserve AI drafting quota." };
  }

  const todayIso = getKolkataTodayIsoDate();
  const dueDate = String(invoice.due_date);
  const daysOverdue = Math.max(0, diffCalendarDays(todayIso, dueDate));
  const outstandingPaise = Number(invoice.outstanding_paise);

  const followUps = followRes.data ?? [];
  const activePromise = promiseRes.data
    ? {
        promisedDate: String(promiseRes.data.promised_date),
        promisedAmountPaise: Number(promiseRes.data.promised_amount_paise),
        promisedAmountInrFormatted: formatInrExact(Number(promiseRes.data.promised_amount_paise)),
        status: String(promiseRes.data.status),
      }
    : null;

  const draft = await generateCollectionDraft({
    organisationName: orgContext.activeOrg.name,
    customerName: String(custRes.data.name),
    invoiceNumber: String(invoice.invoice_number),
    dueDate,
    daysOverdue,
    outstandingPaise,
    outstandingInrFormatted: formatInrExact(outstandingPaise),
    channel: parsed.data.channel,
    tone: parsed.data.tone,
    followUpCount: followUps.length,
    lastFollowUpOutcome: followUps[0]?.outcome ? String(followUps[0].outcome) : null,
    activePromise,
  });

  // Finalize AI usage telemetry (keeping fallback 0/0 distinct from external AI tokens) & audit log.
  // Fail closed if required telemetry/audit persistence fails so we never release unrecorded drafts.
  const [finalizeRes, auditRes] = await Promise.all([
    supabase.rpc("finalize_ai_draft_usage", {
      p_org_id: orgContext.activeOrg.orgId,
      p_usage_id: usageId,
      p_model: draft.model,
      p_input_tokens: draft.inputTokens,
      p_output_tokens: draft.outputTokens,
    }),
    supabase.from("audit_log").insert({
      org_id: orgContext.activeOrg.orgId,
      actor_user_id: orgContext.user.id,
      action: "chase.message_drafted",
      entity_type: "invoice",
      entity_id: parsed.data.invoiceId,
      metadata: {
        channel: draft.channel,
        tone: draft.tone,
        used_fallback: draft.usedFallback,
      },
    }),
  ]);

  if (finalizeRes.error || auditRes.error) {
    return {
      ok: false,
      error: "Could not record drafting telemetry; draft was not released.",
    };
  }

  return { ok: true, draft };
}
