import Link from "next/link";
import { signInAction } from "@/app/actions/auth";
import { AuthForm } from "@/components/auth/auth-form";
import { Logo } from "@/components/brand/logo";
import { normalizeSafeRedirectPath } from "@/lib/auth/schemas";

interface LoginPageProps {
  readonly searchParams: Promise<{ readonly redirectTo?: string; readonly error?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const redirectTo = normalizeSafeRedirectPath(params.redirectTo, "/dashboard");

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F4F3EF] px-4 py-12 dark:bg-[#121110]">
      <Link
        href="/"
        aria-label="Dueflow home"
        className="mb-6 inline-flex items-center text-[#171614] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:text-[#EDEBE6] dark:focus-visible:outline-[#EDEBE6]"
      >
        <Logo variant="full" size={26} wordmarkClassName="text-xl" />
      </Link>
      {params.error === "auth_callback_failed" ? (
        <p
          role="alert"
          className="mb-4 max-w-md rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 px-4 py-2 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]"
        >
          Authentication link could not be verified. Please sign in again.
        </p>
      ) : null}
      <AuthForm mode="signin" action={signInAction} redirectTo={redirectTo} />
    </main>
  );
}
