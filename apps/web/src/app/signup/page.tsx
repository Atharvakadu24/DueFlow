import { signUpAction } from "@/app/actions/auth";
import { AuthForm } from "@/components/auth/auth-form";

export default function SignUpPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F4F3EF] px-4 py-12 dark:bg-[#121110]">
      <AuthForm mode="signup" action={signUpAction} />
    </main>
  );
}
