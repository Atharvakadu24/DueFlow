import { getEngineStatus } from "@dueflow/engine";

export default function HomePage() {
  const engine = getEngineStatus();

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Dueflow</h1>
      <p className="text-neutral-600">
        Financial intelligence for small manufacturers and distributors.
      </p>
      <p className="text-sm text-neutral-500">
        Engine: {engine.name} ({engine.version})
      </p>
    </main>
  );
}
