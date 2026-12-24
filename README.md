# Dueflow

Cash-flow forecasting, payment behaviour modelling, and invoice prioritisation for small manufacturers and distributors.

## Implemented Capabilities (Phase 1)

- pnpm workspace monorepo with Node.js 24 and strict TypeScript
- Next.js App Router web application (`apps/web`) with Tailwind CSS and shadcn/ui configuration
- Pure TypeScript engine package (`packages/engine`) with Vitest unit testing
- ESLint, Prettier, and GitHub Actions CI (`lint`, `format:check`, `typecheck`, `test`, `build`)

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
