# Supabase Database Foundation

Forward-only PostgreSQL migrations and pgTAP tests for Dueflow's multi-tenant schema.

## Structure

- `config.toml`: Supabase CLI v3 project configuration (`project_id = "dueflow"`, PostgreSQL 17).
- `migrations/202612250001_core_schema.sql`: Core 18-table schema, integer-paise checks, composite FKs, indexes, and optimistic concurrency triggers.
- `migrations/202612250002_integrity_and_views.sql`: Over-allocation/adjustment triggers, last-owner protection, and `security_invoker` `invoice_balances` view.
- `migrations/202612250003_rls_policies.sql`: Role helpers (`current_user_org_role`, `is_org_member`) and RLS policies for all 18 tables.
- `migrations/202612250004_audit_hardening.sql`: Invoice/payment update integrity triggers, `FOR UPDATE` last-owner locking, atomic `create_organisation` RPC, invitation constraints, and restricted `audit_log` inserts.
- `migrations/202612250005_table_grants.sql`: Least-privilege SQL table and view grants for `authenticated` aligned with RLS policies.
- `migrations/202612260001_import_commit.sql`: Private `imports` Storage bucket and org-scoped policies, `organisations.data_version`, `payment_allocations.is_estimated`, `bills.external_ref`, `import_batches` extensions, and atomic `public.commit_import_batch` RPC.
- `migrations/202612260002_import_hardening.sql`: `import_batches.file_size_bytes`, `customers.import_batch_id` provenance, expanded CSV/XLSX Storage MIME types, atomic `public.stage_import_preview` RPC, and hardened `commit_import_batch` (explicit-invoice checks, payment ref deduplication, and strict idempotency).
- `tests/01_schema_and_rls.test.sql`: pgTAP tests for schema, composite FKs, allocations, updates, last-owner protection, onboarding RPC, and RLS.
- `tests/02_import_commit.test.sql`: pgTAP tests for `commit_import_batch` role checks, manual-edit protection, `data_version` increments, idempotency, estimated FIFO allocations, and atomic rollback.

## Onboarding RPC

Authenticated users create new organisations via `public.create_organisation(p_name text, p_slug text)`, which atomically inserts the `organisations` row and the caller's `'owner'` `memberships` row using `auth.uid()`.

## Supabase Cloud Migrations (GitHub Actions)

Migrations are applied to the development Supabase Cloud project (`yceddvravxaehewvcxft`) via the manual `.github/workflows/supabase-migrations.yml` workflow (`workflow_dispatch` only — never automatic on push):

- **Required GitHub Secrets**:
  - `SUPABASE_ACCESS_TOKEN`: Personal/CI access token for `supabase link`.
  - `SUPABASE_DB_PASSWORD`: Database password for `supabase link`.
  - `SUPABASE_DB_URL`: Supabase **Shared Pooler (Session mode, IPv4, port 5432)** PostgreSQL connection URI (`postgresql://postgres.yceddvravxaehewvcxft:<url-encoded-password>@<region>.pooler.supabase.com:5432/postgres`). Used because GitHub-hosted runners are IPv4-only while direct Supabase DB hosts default to IPv6.
- **Optional Repository Variable**:
  - `SUPABASE_PROJECT_REF`: Defaults to `yceddvravxaehewvcxft` and is verified against that exact project ref before any remote CLI command runs.
- **Operations**:
  - `dry-run` (default): Links the remote project, lists remote migration status (`supabase migration list --remote="$SUPABASE_DB_URL"`), and previews migrations (`supabase db push --dry-run --remote="$SUPABASE_DB_URL"`).
  - `apply`: Restricted to `main` with `confirm_apply = APPLY`; runs `supabase db push --yes --remote="$SUPABASE_DB_URL"`.

## Running pgTAP Database Tests

`tests/01_schema_and_rls.test.sql` runs inside a `begin; ... rollback;` transaction using synthetic test records only.

- **Via GitHub Actions (recommended on Windows without Docker)**:
  - Enable the `pgtap` extension in Supabase Dashboard → **Database → Extensions**.
  - Run the manual `.github/workflows/supabase-db-tests.yml` workflow (`workflow_dispatch` on `main`, `confirm_dev_test = RUN_DEV_TESTS`), which executes `psql` over `SUPABASE_DB_URL` (Session Pooler, IPv4, port 5432) with no database reset.

- **Via local Supabase CLI (requires Docker)**:

```bash
supabase start
supabase db reset
supabase test db
```
