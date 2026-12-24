# AGENTS.md

## Repository Architecture

Dueflow is a pnpm workspaces monorepo running on Node.js 24 and TypeScript (strict mode).

- `apps/web`: Next.js App Router web application (`@dueflow/web`). Handles UI, routing, and server-side orchestration.
- `packages/engine`: Pure TypeScript domain package (`@dueflow/engine`). Owns forecasting, payment behaviour modelling, and invoice prioritisation logic. Must remain independent of Next.js, React, and database clients.
- `packages/synth`: Pure TypeScript synthetic financial ledger generator (`@dueflow/synth`). Produces deterministic test and evaluation ledgers and must remain independent of `@dueflow/engine`.
- `supabase/`: Reserved for database schema, migrations, and policies in a later phase.
- `docs/`: Technical documentation.
- `e2e/`: End-to-end tests.

## Engineering Rules

- **Strict TypeScript**: `strict: true` and `noUncheckedIndexedAccess: true` are enabled. Do not use `any`.
- **Architecture boundaries**: Keep all forecasting and financial modelling calculations in `packages/engine`, outside `apps/web`. Keep `packages/synth` independent of `@dueflow/engine`.
- **Stack discipline**: Use TypeScript, Node.js 24, Next.js, Tailwind CSS, shadcn/ui, Vitest, and Supabase (later phase). Do not introduce a separate backend, Python, Redis, Docker, Kubernetes, or microservices.
- **Security**: Never expose Supabase service-role or secret keys to client code. Never commit `.env` files, credentials, or real financial data.
- **Cross-platform**: Keep scripts compatible with both Windows and Linux CI.

## Development Commands

Run from the repository root:

- `pnpm install` — Install workspace dependencies
- `pnpm lint` — Run ESLint across all workspaces
- `pnpm format:check` — Check Prettier formatting
- `pnpm typecheck` — Run `tsc --noEmit` across all workspaces
- `pnpm test` — Run unit tests (Vitest)
- `pnpm build` — Build all workspaces
