import { signUpAction } from "@/app/actions/auth";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthShell } from "@/components/auth/auth-shell";

export default function SignUpPage() {
  return (
    <AuthShell mode="signup">
      <AuthForm mode="signup" action={signUpAction} />
    </AuthShell>
  );
}
