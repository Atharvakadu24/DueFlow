import Link from "next/link";
import { signUpAction } from "@/app/actions/auth";
import { AuthForm } from "@/components/auth/auth-form";
import { Logo } from "@/components/brand/logo";

export default function SignUpPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F4F3EF] px-4 py-12 dark:bg-[#121110]">
      <Link
        href="/"
        aria-label="Dueflow home"
        className="mb-6 inline-flex items-center text-[#171614] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:text-[#EDEBE6] dark:focus-visible:outline-[#EDEBE6]"
      >
        <Logo variant="full" size={26} wordmarkClassName="text-xl" />
      </Link>
      <AuthForm mode="signup" action={signUpAction} />
    </main>
  );
}
