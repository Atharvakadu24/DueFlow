# Architecture Overview

Dueflow is a TypeScript monorepo structured around strict separation between domain computation and application orchestration.

## Workspace Packages

- `apps/web` (`@dueflow/web`): Next.js App Router UI and server-side orchestration. Must not implement financial modelling or forecasting math directly.
- `packages/engine` (`@dueflow/engine`): Pure TypeScript domain engine with zero runtime dependencies.
  - **Survival Estimation** (`survival.ts`, `blend.ts`): Recency-weighted Kaplan–Meier payment survival curves and customer/business shrinkage blending.
  - **Cash-Flow Forecasting** (`forecast.ts`, `random.ts`): Deterministic, correlated Monte Carlo daily cash-flow simulation (up to 84-day horizon).
  - **Chase Prioritisation** (`prioritise.ts`): Greedy invoice ranking by marginal expected-shortfall reduction, reusing saved simulation paths.
- `packages/synth` (`@dueflow/synth`): Pure TypeScript deterministic synthetic financial ledger generator for development and evaluation. Must remain independent of `@dueflow/engine`.

## Core Conventions

- **Monetary precision**: All financial amounts are represented as integer paise (`100` paise = ₹1) with safe-integer overflow checks.
- **Calendar dates**: Strict `YYYY-MM-DD` strings with UTC integer-day arithmetic (`dates.ts`) to prevent timezone drift.
- **Determinism**: Engine and synthetic RNGs use pure TypeScript seeded Mulberry32 streams with no `Math.random()` or `Date.now()` calls.
