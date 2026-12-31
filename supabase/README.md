# Supabase Database Foundation

Forward-only PostgreSQL migrations and pgTAP tests for Dueflow's multi-tenant schema.

## Environments & Workflows

| Project              | Ref                    | Purpose                | Migration Workflow                                                                                    | DB Test Workflow                                                                                   |
| -------------------- | ---------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `Dueflow-Dev`        | `yceddvravxaehewvcxft` | Development & pgTAP CI | [`.github/workflows/supabase-migrations.yml`](../.github/workflows/supabase-migrations.yml)           | [`.github/workflows/supabase-db-tests.yml`](../.github/workflows/supabase-db-tests.yml) (dev-only) |
| `Dueflow-Production` | `tulyzrxxxmwwdcsbleer` | Production             | [`.github/workflows/supabase-migrations-prod.yml`](../.github/workflows/supabase-migrations-prod.yml) | None (never run pgTAP on production)                                                               |

## Structure

- `config.toml`: Supabase CLI v3 project configuration (`project_id = "dueflow"`, PostgreSQL 17).
- `migrations/`: Forward-only timestamped SQL migrations (`YYYYMMDDHHMM_description.sql`), applied in strict filename order (`202612250001_core_schema.sql` through `202612290004_scenarios.sql`).
- `tests/`: Transactional pgTAP test suites (`01_schema_and_rls.test.sql` through `05_scenarios.test.sql`) for `Dueflow-Dev` and local Docker testing only.

## Onboarding RPC

Authenticated users create new organisations via `public.create_organisation(p_name text, p_slug text)`, which atomically inserts the `organisations` row and the caller's `'owner'` `memberships` row using `auth.uid()`.

## Development Cloud Migrations & Tests (`Dueflow-Dev`)

- **Migrations** ([`.github/workflows/supabase-migrations.yml`](../.github/workflows/supabase-migrations.yml), `workflow_dispatch` only):
  - Uses repository secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_DB_URL` (Session Pooler, IPv4, port `5432`) and optional repo variable `SUPABASE_PROJECT_REF` (`yceddvravxaehewvcxft`).
  - `dry-run` (default) previews changes; `apply` requires `main` and `confirm_apply = APPLY`, followed by `schema_migrations` verification.
- **pgTAP Database Tests** ([`.github/workflows/supabase-db-tests.yml`](../.github/workflows/supabase-db-tests.yml), **development-only**):
  - Requires `pgtap` enabled on `Dueflow-Dev` and `confirm_dev_test = RUN_DEV_TESTS` on `main`. Runs `01`–`05` inside rollback transactions.

## Production Cloud Migrations (`Dueflow-Production`)

- **Migrations** ([`.github/workflows/supabase-migrations-prod.yml`](../.github/workflows/supabase-migrations-prod.yml), `workflow_dispatch` only):
  - Requires the GitHub **`production` Environment** (with reviewer approval) and environment-scoped secrets:
    - `SUPABASE_PROD_ACCESS_TOKEN`
    - `SUPABASE_PROD_DB_PASSWORD`
    - `SUPABASE_PROD_DB_URL` (Session Pooler, port `5432`, username `postgres.tulyzrxxxmwwdcsbleer`)
  - Optional environment variable: `SUPABASE_PROD_PROJECT_REF` (`tulyzrxxxmwwdcsbleer`).
  - Always run `operation = dry-run` before `operation = apply` (`confirm_apply = APPLY` on `main`). See [`docs/deployment/production-deployment.md`](../docs/deployment/production-deployment.md) for full deployment steps.

## Adding Future Migrations Safely

1. Create a new forward-only file in `supabase/migrations/` using the next timestamp (`YYYYMMDDHHMM_description.sql`); never edit already-applied migrations.
2. Add or update pgTAP assertions in `supabase/tests/` if schema, RLS, grants, or RPCs change.
3. Run `supabase-migrations.yml` (`dry-run`, then `apply`) and `supabase-db-tests.yml` against `Dueflow-Dev` (`yceddvravxaehewvcxft`) first.
4. Once verified on dev, run `supabase-migrations-prod.yml` (`dry-run`, then `apply` with `production` Environment approval) on `Dueflow-Production` (`tulyzrxxxmwwdcsbleer`).
5. **Security rule**: Never commit `.env` files, credentials, real financial data, or production connection strings.

## Local pgTAP Testing (Requires Docker)

```bash
supabase start
supabase db reset
supabase test db
```
