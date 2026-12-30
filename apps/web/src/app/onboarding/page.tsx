import Link from "next/link";
import { redirect } from "next/navigation";
import { createOrganisationAction, signOutAction } from "@/app/actions/auth";
import { OnboardingForm } from "@/components/auth/onboarding-form";
import { Logo } from "@/components/brand/logo";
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
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F4F3EF] px-4 py-12 dark:bg-[#121110]">
      <Link
        href="/"
        aria-label="Dueflow home"
        className="mb-6 inline-flex items-center text-[#171614] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:text-[#EDEBE6] dark:focus-visible:outline-[#EDEBE6]"
      >
        <Logo variant="full" size={26} wordmarkClassName="text-xl" />
      </Link>
      <OnboardingForm action={createOrganisationAction} />
      <form action={signOutAction} className="mt-6">
        <button
          type="submit"
          className="text-sm text-[#66625B] underline hover:text-[#171614] dark:text-[#9C9890] dark:hover:text-[#EDEBE6]"
        >
          Sign out ({ctx.user.email ?? "account"})
        </button>
      </form>
    </main>
  );
}
