import { signInAction } from "@/app/actions/auth";
import { AuthForm } from "@/components/auth/auth-form";
import { normalizeSafeRedirectPath } from "@/lib/auth/schemas";

interface LoginPageProps {
  readonly searchParams: Promise<{ readonly redirectTo?: string; readonly error?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const redirectTo = normalizeSafeRedirectPath(params.redirectTo, "/dashboard");

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-neutral-50 px-4 py-12">
      {params.error === "auth_callback_failed" ? (
        <p
          role="alert"
          className="mb-4 max-w-md rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700"
        >
          Authentication link could not be verified. Please sign in again.
        </p>
      ) : null}
      <AuthForm mode="signin" action={signInAction} redirectTo={redirectTo} />
    </main>
  );
}
