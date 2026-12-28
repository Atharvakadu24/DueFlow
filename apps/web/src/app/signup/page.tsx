import { signUpAction } from "@/app/actions/auth";
import { AuthForm } from "@/components/auth/auth-form";

export default function SignUpPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F7F2E7] px-4 py-12 dark:bg-[#14110E]">
      <AuthForm mode="signup" action={signUpAction} />
    </main>
  );
}
