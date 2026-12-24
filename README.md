# Dueflow

Probabilistic cash-flow forecasting, payment behaviour modelling, and invoice chase prioritisation for small manufacturers and distributors.

## Implemented Capabilities

- **Monorepo Foundation**: pnpm workspaces, Node.js 24, strict TypeScript, ESLint, Prettier, and GitHub Actions CI.
- **Web Application (`apps/web`)**: Next.js App Router baseline with Tailwind CSS and shadcn/ui configuration.
- **Synthetic Ledger Generator (`packages/synth`)**: Deterministic, right-censored B2B customer, invoice, receipt, and allocation generator with invariant validation.
- **Financial Engine (`packages/engine`)**:
  - Recency-weighted Kaplan–Meier payment survival estimator and customer/business shrinkage blending.
  - Correlated Monte Carlo daily cash-flow forecasting (P10/P50/P90, buffer breach probability, expected shortfall).
  - Greedy invoice chase prioritisation by marginal expected-shortfall reduction.

## Repository Structure

```text
apps/web/          Next.js App Router application (@dueflow/web)
packages/engine/   Pure TypeScript forecasting & prioritisation engine (@dueflow/engine)
packages/synth/    Deterministic synthetic financial ledger generator (@dueflow/synth)
docs/              Technical documentation
supabase/          Reserved for database schema and migrations (later phase)
e2e/               Reserved for end-to-end tests (later phase)
```

See [Architecture Overview](docs/architecture/overview.md) and [AGENTS.md](AGENTS.md) for package boundaries and engineering rules.

## Tech Stack

- **Framework**: Next.js (App Router), React
- **Language**: TypeScript (strict mode)
- **Styling**: Tailwind CSS, shadcn/ui
- **Testing**: Vitest
- **Tooling**: pnpm workspaces, ESLint, Prettier, GitHub Actions
- **Database**: Supabase (planned for a later phase)

## Prerequisites

- Node.js 24 (`.nvmrc`)
- pnpm 10 (`packageManager` in `package.json`)

## Setup

```bash
pnpm install
cp .env.example .env.local
```

## Commands

```bash
pnpm lint          # Lint all workspaces
pnpm format:check  # Check formatting with Prettier
pnpm typecheck     # Typecheck all workspaces
pnpm test          # Run unit tests
pnpm build         # Build all workspaces
```

On Windows PowerShell, if script execution is restricted, use `pnpm.cmd` or enable user scripts with `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
