# Dueflow — Production Deployment Guide

This guide covers deploying Dueflow (`apps/web`) to **Vercel** and provisioning a dedicated **Supabase** production project. It distinguishes automated repository checks from manual dashboard configuration.

> [!IMPORTANT]
> **Unverified Dashboard Settings**: Production Vercel and Supabase projects have not been provisioned or verified yet. Treat every dashboard setting below as **requiring manual confirmation** before go-live.

---

## 1. Environment Separation (Dev vs. Production)

- **Development (`Dueflow-Dev`)**: Used for local development and CI pgTAP tests (`supabase-db-tests.yml`).
- **Production**: Must use a **completely separate Supabase project** and separate Vercel **Production** environment variables.
- Never point `.env.local` or Preview deployments at the production database.
- Never run `supabase-db-tests.yml` (pgTAP) against production.

---

## 2. Supabase Production Setup (Manual Dashboard + Migration CLI)

### 2.1 Project Creation & Region Selection

1. Create a new Supabase project dedicated to production in the Supabase Dashboard.
2. **Region selection**: Choose a region close to your primary users and Vercel serverless region (for example, **Mumbai `ap-south-1`** for Indian SMBs, or match your Vercel function region to minimize database round-trip latency).

### 2.2 Database Migrations & Ordering

Migrations in `supabase/migrations/` are strictly forward-only and must be applied in timestamp order (`202612250001_core_schema.sql` through `202612290004_scenarios.sql`):

1. **Automated (GitHub Actions)**: Create a protected `production` GitHub Environment (with required reviewers) and configure production secrets (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_DB_URL`, and `SUPABASE_PROJECT_REF` variable) before running a production migration workflow.
2. **Manual verification after applying**:
   - Confirm every file in `supabase/migrations/*.sql` has its version prefix recorded in `supabase_migrations.schema_migrations`.
   - Confirm RLS is enabled on all `public` business tables and `anon` has no table grants.

### 2.3 Private Storage Bucket

Migration `202612260001_import_commit.sql` and `202612260002_import_hardening.sql` create and configure the `imports` bucket:

- **Verify in Supabase Dashboard → Storage**:
  - Bucket `imports` exists and is **Private** (`public = false`).
  - File size limit is `5242880` bytes (5 MB).
  - Allowed MIME types include `text/csv`, `application/csv`, `text/plain`, `application/vnd.ms-excel`, and `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.

### 2.4 Authentication & Email Configuration (Manual)

In **Supabase Dashboard → Authentication**:

1. **URL Configuration**:
   - **Site URL**: `https://<your-production-domain>`
   - **Redirect URLs**: Add `https://<your-production-domain>/auth/callback` (and Preview wildcard URLs only if using a non-production Supabase project for previews).
2. **Email & Sign-up**:
   - Enable **Confirm email** for production sign-ups.
   - Configure a **Custom SMTP** provider (e.g., Resend, Postmark, or SES) so auth emails do not hit Supabase's built-in rate limits.

---

## 3. Vercel Configuration (Manual Dashboard)

### 3.1 Project & Build Settings

- **Framework Preset**: Next.js
- **Root Directory**: `apps/web`
- **Node.js Version**: `24.x` (matches `.nvmrc` and `package.json` `engines`)
- **Install Command**: `pnpm install --frozen-lockfile` (run from monorepo root if Vercel detects workspace root automatically; verify in Vercel Build Logs)
- **Build Command**: `pnpm --filter @dueflow/web build` (or `pnpm build` from root)
- **Output Directory**: `.next` (Next.js default)

### 3.2 Environment Variables

Configure these in **Vercel Project → Settings → Environment Variables** (never commit `.env*` files):

| Variable                               | Scope                                   | Client-Exposed?      | Purpose                                                                        |
| -------------------------------------- | --------------------------------------- | -------------------- | ------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`             | Production (separate value for Preview) | Yes                  | Production Supabase project URL                                                |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production (separate value for Preview) | Yes                  | Production Supabase publishable/anon key                                       |
| `OPENAI_API_KEY`                       | Production (optional)                   | **No (Server-only)** | AI collection draft generation; falls back to deterministic templates if unset |
| `OPENAI_MODEL`                         | Production (optional)                   | **No (Server-only)** | Defaults to `gpt-4o-mini` when `OPENAI_API_KEY` is set                         |

> [!CAUTION]
> Never prefix `SUPABASE_SECRET_KEY` or `OPENAI_API_KEY` with `NEXT_PUBLIC_`. Dueflow's Next.js app does not require `SUPABASE_SECRET_KEY` at runtime.

### 3.3 Preview vs. Production Separation

- Assign **Production** environment variables strictly to the `Production` target (`main` branch).
- Assign **Preview** environment variables to `Dueflow-Dev` (or a dedicated staging project) so PR previews never read or mutate production data.

### 3.4 Domain & HTTPS

1. Add your custom domain in **Vercel → Settings → Domains**.
2. Verify DNS records (`A` / `CNAME`) and confirm Vercel provisions TLS/HTTPS automatically.
3. Confirm HTTP requests redirect to HTTPS and that `Strict-Transport-Security` and `Content-Security-Policy` headers from `apps/web/next.config.ts` are present in production responses.
