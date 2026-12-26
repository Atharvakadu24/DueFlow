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
    <div className="mx-auto w-full max-w-md rounded-xl border border-neutral-200 bg-white p-8 shadow-sm">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
          Create your organisation
        </h1>
        <p className="mt-1 text-sm text-neutral-600">
          Set up your workspace to manage invoices, receipts, and cash-flow forecasts.
        </p>
      </div>

      <form action={formAction} className="space-y-4">
        <div>
          <label htmlFor="name" className="block text-sm font-medium text-neutral-800">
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
            className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
            placeholder="Apex Components Pvt Ltd"
          />
        </div>

        <div>
          <label htmlFor="slug" className="block text-sm font-medium text-neutral-800">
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
            className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
            placeholder="apex-components"
          />
          <p className="mt-1 text-xs text-neutral-500">
            3–64 lowercase letters, numbers, or hyphens.
          </p>
        </div>

        {state.error ? (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {state.error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={isPending}
          className="w-full rounded-lg bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "Creating organisation..." : "Create organisation"}
        </button>
      </form>
    </div>
  );
}
