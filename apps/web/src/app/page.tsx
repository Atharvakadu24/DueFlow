import Link from "next/link";
import { getEngineStatus } from "@dueflow/engine";

export default function HomePage() {
  const engine = getEngineStatus();

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6 py-16">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-neutral-900">Dueflow</h1>
        <p className="mt-2 text-neutral-600">
          Financial intelligence for small manufacturers and distributors.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <Link
          href="/login"
          className="rounded-lg bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-neutral-800"
        >
          Sign in
        </Link>
        <Link
          href="/signup"
          className="rounded-lg border border-neutral-300 px-4 py-2.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
        >
          Create account
        </Link>
        <Link
          href="/dashboard"
          className="rounded-lg border border-neutral-300 px-4 py-2.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
        >
          Dashboard
        </Link>
      </div>

      <p className="text-sm text-neutral-500">
        Engine: {engine.name} ({engine.version})
      </p>
    </main>
  );
}
