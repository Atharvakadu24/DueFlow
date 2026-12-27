import Link from "next/link";
import { ChaseQueueClient } from "@/components/chase/chase-queue";
import { hasMinimumRole, requireOrgContext } from "@/lib/auth/org-context";
import { loadOrgChaseQueueWithClient } from "@/lib/chase/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ChaseQueuePage() {
  const { activeOrg } = await requireOrgContext();
  const canWriteAccounting = hasMinimumRole(activeOrg.role, "accounts");

  const supabase = await createSupabaseServerClient();
  const outcome = await loadOrgChaseQueueWithClient({
    supabase,
    orgId: activeOrg.orgId,
    cashBufferPaise: activeOrg.cashBufferPaise,
  });

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 pb-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Collection Prioritisation
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900">
            Invoice Chase Queue · {activeOrg.name}
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
            Active role: <span className="font-medium capitalize">{activeOrg.role}</span>
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
          >
            Back to Runway
          </Link>
        </div>
      </header>

      <div className="mt-8">
        <ChaseQueueClient initialOutcome={outcome} canWriteAccounting={canWriteAccounting} />
      </div>
    </main>
  );
}
