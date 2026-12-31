# Dueflow — Production Deployment Guide

This guide covers deploying Dueflow (`apps/web`) to **Vercel**, configuring **Dueflow-Production** on **Supabase**, and running controlled database migrations via **GitHub Actions**.

> [!IMPORTANT]
> **Status**: Repository workflows and documentation are prepared, but **Vercel is not yet connected/deployed**, **production secrets/variables are not yet configured**, and **production migrations have not yet been applied**. Treat every manual step below as pending until verified in the respective dashboards.

---

## 1. Architecture & Environment Separation

- **Application Hosting**: Next.js App Router (`apps/web`) hosted on **Vercel**.
- **Database, Auth & Storage**: **Supabase** (PostgreSQL with RLS, Supabase Auth, and private `imports` Storage bucket).
- **Controlled Migrations**: **GitHub Actions** (`workflow_dispatch` only — never automatic on push).

| Environment     | Supabase Project     | Project Ref            | Migration Workflow                                                                                       | DB Tests Workflow                                                                                     |
| --------------- | -------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Development** | `Dueflow-Dev`        | `yceddvravxaehewvcxft` | [`.github/workflows/supabase-migrations.yml`](../../.github/workflows/supabase-migrations.yml)           | [`.github/workflows/supabase-db-tests.yml`](../../.github/workflows/supabase-db-tests.yml) (dev-only) |
| **Production**  | `Dueflow-Production` | `tulyzrxxxmwwdcsbleer` | [`.github/workflows/supabase-migrations-prod.yml`](../../.github/workflows/supabase-migrations-prod.yml) | None (never run pgTAP against production)                                                             |

> [!CAUTION]
> **Never replace repository-level development secrets** (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_DB_URL`) with production credentials. Production credentials belong exclusively in the GitHub `production` Environment under `SUPABASE_PROD_*` names.

---

## 2. GitHub `production` Environment & Migration Workflow (Manual Setup)

### 2.1 Configure the `production` Environment

In **GitHub → Repository Settings → Environments**:

1. Create an environment named **`production`**.
2. Enable **Required reviewers** (and optionally restrict deployment branches to `main`).
3. Add **Environment secrets** (scoped strictly to `production`):
   - `SUPABASE_PROD_ACCESS_TOKEN`: Supabase personal/CI access token for `supabase link`.
   - `SUPABASE_PROD_DB_PASSWORD`: Database password for `Dueflow-Production`.
   - `SUPABASE_PROD_DB_URL`: Session Pooler URI (IPv4, port `5432`) for `tulyzrxxxmwwdcsbleer`, using username `postgres.tulyzrxxxmwwdcsbleer`, `.pooler.supabase.com:5432/postgres`, and URL-encoded password characters (encode `@` as `%40`).
4. Optional **Environment variable**:
   - `SUPABASE_PROD_PROJECT_REF`: `tulyzrxxxmwwdcsbleer` (the workflow also hardcodes and verifies `tulyzrxxxmwwdcsbleer` directly).

### 2.2 Run Production Migrations

Use **Actions → Supabase Production Migrations** ([`.github/workflows/supabase-migrations-prod.yml`](../../.github/workflows/supabase-migrations-prod.yml)):

1. **Run `dry-run` first** (`operation = dry-run`, default): Links `tulyzrxxxmwwdcsbleer`, lists remote migration status, and executes `supabase db push --dry-run` without modifying the database.
2. **Review the migration plan** in the workflow output (`202612250001` through `202612290004`).
3. **Run `apply`** (`operation = apply`, `confirm_apply = APPLY`, branch `main`) only after explicit reviewer approval in the `production` Environment.
4. **Verify remote history**: Confirm the post-apply `Verify applied production migrations` step passes (every `supabase/migrations/*.sql` version recorded in `supabase_migrations.schema_migrations`).

---

## 3. Supabase Production Dashboard Setup (Manual)

For **`Dueflow-Production` (`tulyzrxxxmwwdcsbleer`)**:

- **Region**: Confirm the project region matches or sits close to your Vercel serverless region and primary users (for example, `ap-south-1` Mumbai).
- **Private Storage Bucket**: After applying migrations, verify in **Storage** that bucket `imports` is **Private** (`public = false`) with a `5242880`-byte (5 MB) limit and CSV/XLSX MIME allowlist.
- **Authentication → URL Configuration**:
  - Set **Site URL** to `https://<your-production-domain>`.
  - Add `https://<your-production-domain>/auth/callback` to **Redirect URLs**.
- **Authentication → Email & SMTP**:
  - Enable **Confirm email** for production sign-ups.
  - Configure a **Custom SMTP** provider so auth emails do not hit built-in rate limits.
- **Database → Backups**: Confirm daily backups and/or Point-in-Time Recovery (PITR) per [`docs/operations/backup-and-recovery.md`](../operations/backup-and-recovery.md).

---

## 4. Vercel Production Configuration (Manual)

In **Vercel → Project Settings**:

- **Framework Preset**: Next.js
- **Root Directory**: `apps/web`
- **Node.js Version**: `24.x` (matches `.nvmrc` and `package.json` `engines`)
- **Install Command**: `pnpm install --frozen-lockfile`
- **Build Command**: `pnpm --filter @dueflow/web build`
- **Output Directory**: `.next`

### Required & Optional Environment Variables

| Variable                               | Scope                                     | Client-Exposed?      | Purpose                                                                        |
| -------------------------------------- | ----------------------------------------- | -------------------- | ------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`             | Production (separate dev URL for Preview) | Yes                  | `Dueflow-Production` project URL                                               |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production (separate dev key for Preview) | Yes                  | `Dueflow-Production` publishable/anon key                                      |
| `OPENAI_API_KEY`                       | Production (optional)                     | **No (Server-only)** | AI collection draft generation; falls back to deterministic templates if unset |
| `OPENAI_MODEL`                         | Production (optional)                     | **No (Server-only)** | Defaults to `gpt-4o-mini` when `OPENAI_API_KEY` is set                         |

> [!CAUTION]
> **Never expose privileged credentials with `NEXT_PUBLIC_*`**: Database passwords, `SUPABASE_SECRET_KEY`, service-role keys, `SUPABASE_PROD_DB_URL`, and `OPENAI_API_KEY` must never be placed in `NEXT_PUBLIC_*` variables or committed to Git.

- **Preview vs. Production**: Point **Preview** deployments to `Dueflow-Dev` (`yceddvravxaehewvcxft`), never to `Dueflow-Production`.
- **Domain & HTTPS**: Bind your custom domain in **Vercel → Domains** and verify automatic TLS/HTTPS.

---

## 5. Deployment Verification & Forward-Only Rollback Guidance

### Post-Deploy Verification

1. Confirm `https://<your-production-domain>/` and `/demo` load over HTTPS with `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff`.
2. Confirm `/login`, `/signup`, `/onboarding`, and `/dashboard` authenticate against `Dueflow-Production` (`tulyzrxxxmwwdcsbleer`) and isolate tenant data via RLS.

### Rollback Guidance

- **Application**: Roll back bad UI/server releases instantly via **Vercel → Deployments → Instant Rollback**.
- **Database**: Dueflow migrations are **strictly forward-only**. Do **not** manually drop tables, edit already-applied migration files, or restore production data in-place without a recovery plan. Fix schema/function defects with a new forward-only migration tested on `Dueflow-Dev` first, or follow the isolated recovery procedure in [`docs/operations/backup-and-recovery.md`](../operations/backup-and-recovery.md).
