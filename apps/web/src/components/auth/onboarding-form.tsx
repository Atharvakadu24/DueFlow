"use client";

import { useActionState, useState } from "react";
import type { AuthActionState } from "@/app/actions/auth";

interface OnboardingFormProps {
  readonly action: (prevState: AuthActionState, formData: FormData) => Promise<AuthActionState>;
}

const INITIAL_STATE: AuthActionState = {
  error: null,
  message: null,
};

function toSlugSuggestion(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function OnboardingForm({ action }: OnboardingFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_STATE);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);

  return (
    <div className="mx-auto w-full max-w-md rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-8 dark:border-[#362F26] dark:bg-[#1E1A15]">
      <div className="mb-6 border-b border-[#DDD3BF] pb-4 dark:border-[#362F26]">
        <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
          Workspace Setup
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#1E1A16] dark:text-[#F1E9D8]">
          Create your organisation
        </h1>
        <p className="mt-1 text-sm text-[#6B6155] dark:text-[#A89E8C]">
          Set up your workspace to manage invoices, receipts, and cash-flow forecasts.
        </p>
      </div>

      <form action={formAction} className="space-y-4">
        <div>
          <label
            htmlFor="name"
            className="block text-sm font-medium text-[#1E1A16] dark:text-[#F1E9D8]"
          >
            Organisation name
          </label>
          <input
            id="name"
            name="name"
            type="text"
            required
            maxLength={100}
            value={name}
            onChange={(event) => {
              const nextName = event.target.value;
              setName(nextName);
              if (!slugEdited) {
                setSlug(toSlugSuggestion(nextName));
              }
            }}
            className="mt-1 block w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-3 py-2 text-sm text-[#1E1A16] placeholder:text-[#6B6155]/70 focus:border-[#8A5A00] focus:outline-none dark:border-[#362F26] dark:bg-[#14110E] dark:text-[#F1E9D8] dark:placeholder:text-[#A89E8C]/60 dark:focus:border-[#E8A317]"
            placeholder="Apex Components Pvt Ltd"
          />
        </div>

        <div>
          <label
            htmlFor="slug"
            className="block text-sm font-medium text-[#1E1A16] dark:text-[#F1E9D8]"
          >
            Workspace slug
          </label>
          <input
            id="slug"
            name="slug"
            type="text"
            required
            minLength={3}
            maxLength={64}
            pattern="^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$"
            value={slug}
            onChange={(event) => {
              setSlugEdited(true);
              setSlug(event.target.value.toLowerCase());
            }}
            className="mt-1 block w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-3 py-2 font-mono text-sm text-[#1E1A16] placeholder:text-[#6B6155]/70 focus:border-[#8A5A00] focus:outline-none dark:border-[#362F26] dark:bg-[#14110E] dark:text-[#F1E9D8] dark:placeholder:text-[#A89E8C]/60 dark:focus:border-[#E8A317]"
            placeholder="apex-components"
          />
          <p className="mt-1 text-xs text-[#6B6155] dark:text-[#A89E8C]">
            3–64 lowercase letters, numbers, or hyphens.
          </p>
        </div>

        {state.error ? (
          <p
            role="alert"
            className="rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 px-3 py-2 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]"
          >
            {state.error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={isPending}
          className="w-full rounded-[4px] bg-[#8A5A00] px-4 py-2.5 text-sm font-semibold text-[#FFFCF5] transition hover:bg-[#734B00] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A5A00] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#E8A317] dark:text-[#14110E] dark:hover:bg-[#D19212] dark:focus-visible:outline-[#E8A317]"
        >
          {isPending ? "Creating organisation..." : "Create organisation"}
        </button>
      </form>
    </div>
  );
}
