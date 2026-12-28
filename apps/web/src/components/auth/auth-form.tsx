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
    <div className="mx-auto w-full max-w-md rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-8 dark:border-[#362F26] dark:bg-[#1E1A15]">
      <div className="mb-6 border-b border-[#DDD3BF] pb-4 dark:border-[#362F26]">
        <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
          Dueflow Ledger
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#1E1A16] dark:text-[#F1E9D8]">
          {isSignIn ? "Sign in to Dueflow" : "Create your Dueflow account"}
        </h1>
        <p className="mt-1 text-sm text-[#6B6155] dark:text-[#A89E8C]">
          {isSignIn
            ? "Access your organisation's cash-flow forecast."
            : "Start managing receivables and cash-flow risk."}
        </p>
      </div>

      <form action={formAction} className="space-y-4">
        {redirectTo ? <input type="hidden" name="redirectTo" value={redirectTo} /> : null}

        <div>
          <label
            htmlFor="email"
            className="block text-sm font-medium text-[#1E1A16] dark:text-[#F1E9D8]"
          >
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className="mt-1 block w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-3 py-2 text-sm text-[#1E1A16] placeholder:text-[#6B6155]/70 focus:border-[#8A5A00] focus:outline-none dark:border-[#362F26] dark:bg-[#14110E] dark:text-[#F1E9D8] dark:placeholder:text-[#A89E8C]/60 dark:focus:border-[#E8A317]"
            placeholder="you@company.com"
          />
        </div>

        <div>
          <label
            htmlFor="password"
            className="block text-sm font-medium text-[#1E1A16] dark:text-[#F1E9D8]"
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
            className="mt-1 block w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-3 py-2 text-sm text-[#1E1A16] placeholder:text-[#6B6155]/70 focus:border-[#8A5A00] focus:outline-none dark:border-[#362F26] dark:bg-[#14110E] dark:text-[#F1E9D8] dark:placeholder:text-[#A89E8C]/60 dark:focus:border-[#E8A317]"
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
          className="w-full rounded-[4px] bg-[#8A5A00] px-4 py-2.5 text-sm font-semibold text-[#FFFCF5] transition hover:bg-[#734B00] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A5A00] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#E8A317] dark:text-[#14110E] dark:hover:bg-[#D19212] dark:focus-visible:outline-[#E8A317]"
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

      <p className="mt-6 text-center text-sm text-[#6B6155] dark:text-[#A89E8C]">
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
