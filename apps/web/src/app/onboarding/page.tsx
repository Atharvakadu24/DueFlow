import { redirect } from "next/navigation";
import { createOrganisationAction, signOutAction } from "@/app/actions/auth";
import { OnboardingForm } from "@/components/auth/onboarding-form";
import { getServerOrgContext } from "@/lib/auth/org-context";

export const dynamic = "force-dynamic";

interface OnboardingPageProps {
  readonly searchParams: Promise<{ readonly new?: string }>;
}

export default async function OnboardingPage({ searchParams }: OnboardingPageProps) {
  const ctx = await getServerOrgContext();

  if (ctx.status === "unauthenticated") {
    redirect("/login");
  }

  const params = await searchParams;
  if (ctx.status === "authenticated" && params.new !== "1") {
    redirect("/dashboard");
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F7F2E7] px-4 py-12 dark:bg-[#14110E]">
      <OnboardingForm action={createOrganisationAction} />
      <form action={signOutAction} className="mt-6">
        <button
          type="submit"
          className="text-sm text-[#6B6155] underline hover:text-[#1E1A16] dark:text-[#A89E8C] dark:hover:text-[#F1E9D8]"
        >
          Sign out ({ctx.user.email ?? "account"})
        </button>
      </form>
    </main>
  );
}
