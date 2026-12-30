"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { AuthActionState } from "@/app/actions/auth";

interface AuthFormProps {
  readonly mode: "signin" | "signup";
  readonly action: (prevState: AuthActionState, formData: FormData) => Promise<AuthActionState>;
  readonly redirectTo?: string;
}

const INITIAL_STATE: AuthActionState = {
  error: null,
  message: null,
};

export function AuthForm({ mode, action, redirectTo }: AuthFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_STATE);
  const isSignIn = mode === "signin";

  return (
    <div className="w-full rounded-[4px] border border-[#DBD8D0] border-t-2 border-t-[#171614] bg-[#FCFBF8] p-7 shadow-[0_1px_3px_rgba(23,22,20,0.06),0_18px_40px_-18px_rgba(23,22,20,0.14)] sm:p-10 dark:border-[#2E2C29] dark:border-t-[#EDEBE6] dark:bg-[#1A1918] dark:shadow-none">
      <div className="mb-7 border-b border-[#DBD8D0] pb-5 dark:border-[#2E2C29]">
        <p className="font-mono text-xs font-medium uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
          Dueflow Ledger
        </p>
        <h2 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-[#171614] sm:text-3xl dark:text-[#EDEBE6]">
          {isSignIn ? "Sign in to Dueflow" : "Create your Dueflow account"}
        </h2>
        <p className="mt-1.5 text-sm text-[#66625B] sm:text-base dark:text-[#9C9890]">
          {isSignIn
            ? "Access your organisation's cash-flow forecast."
            : "Start managing receivables and cash-flow risk."}
        </p>
      </div>

      <form action={formAction} className="space-y-5">
        {redirectTo ? <input type="hidden" name="redirectTo" value={redirectTo} /> : null}

        <div>
          <label
            htmlFor="email"
            className="block text-sm font-medium text-[#171614] dark:text-[#EDEBE6]"
          >
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className="mt-1.5 block w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-3.5 py-2.5 text-base text-[#171614] transition-colors placeholder:text-[#66625B]/70 focus:border-[#8A5A00] focus:outline-none dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6] dark:placeholder:text-[#9C9890]/60 dark:focus:border-[#E8A317]"
            placeholder="you@company.com"
          />
        </div>

        <div>
          <label
            htmlFor="password"
            className="block text-sm font-medium text-[#171614] dark:text-[#EDEBE6]"
          >
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete={isSignIn ? "current-password" : "new-password"}
            className="mt-1.5 block w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-3.5 py-2.5 text-base text-[#171614] transition-colors placeholder:text-[#66625B]/70 focus:border-[#8A5A00] focus:outline-none dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6] dark:placeholder:text-[#9C9890]/60 dark:focus:border-[#E8A317]"
            placeholder="At least 8 characters"
          />
        </div>

        {state.error ? (
          <p
            role="alert"
            className="rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 px-3 py-2 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]"
          >
            {state.error}
          </p>
        ) : null}

        {state.message ? (
          <p
            role="status"
            className="rounded-[4px] border border-[#2F6B45]/40 bg-[#2F6B45]/10 px-3 py-2 text-sm text-[#2F6B45] dark:border-[#8DBB76]/40 dark:bg-[#8DBB76]/10 dark:text-[#8DBB76]"
          >
            {state.message}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={isPending}
          className="w-full rounded-[4px] bg-[#171614] px-4 py-3 text-base font-semibold text-[#FCFBF8] transition-all duration-150 hover:opacity-90 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#EDEBE6] dark:text-[#121110] dark:focus-visible:outline-[#EDEBE6]"
        >
          {isPending
            ? isSignIn
              ? "Signing in..."
              : "Creating account..."
            : isSignIn
              ? "Sign in"
              : "Create account"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-[#66625B] dark:text-[#9C9890]">
        {isSignIn ? (
          <>
            Need an account?{" "}
            <Link
              href="/signup"
              className="font-medium text-[#8A5A00] underline hover:text-[#734B00] dark:text-[#E8A317] dark:hover:text-[#D19212]"
            >
              Sign up
            </Link>
          </>
        ) : (
          <>
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-medium text-[#8A5A00] underline hover:text-[#734B00] dark:text-[#E8A317] dark:hover:text-[#D19212]"
            >
              Sign in
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
