# Dueflow — Backup and Recovery Runbook

This runbook defines how Dueflow's production PostgreSQL database and uploaded files are backed up, how to identify a safe recovery point, and how to perform a verified restoration drill.

> [!IMPORTANT]
> **Dashboard Confirmation Required**: Automated daily backups and Point-in-Time Recovery (PITR) are **not enabled or verified automatically by repository code**. Confirm their active status in **Supabase Dashboard → Database → Backups** before production launch.

---

## 1. Supabase Backup Options & PITR

- **Scheduled Daily Backups**:
  - Available on Supabase Pro and higher plans (retention varies by plan).
  - Captures a consistent daily snapshot, meaning Recovery Point Objective (RPO) can be up to 24 hours without PITR.
- **Point-in-Time Recovery (PITR)**:
  - Recommended for financial ledgers where losing up to 24 hours of invoices, payments, or reconciliations is unacceptable.
  - Requires the **PITR add-on** on a Supabase Pro (or higher) project and sufficient compute/storage headroom.
  - Continuously archives Write-Ahead Log (WAL) segments so you can restore to a specific timestamp (down to seconds).

---

## 2. Backup Scope (What Is and Isn't Included)

### Included in Supabase PostgreSQL Backups

- All `public` schema tables (`organisations`, `memberships`, `customers`, `invoices`, `payments`, `payment_allocations`, `adjustments`, `bills`, `expected_flows`, `cash_balances`, `promises`, `follow_ups`, `import_batches`, `import_rows`, `forecast_runs`, `ai_usage`, `audit_log`, `bank_statements`, `bank_transactions`, `scenarios`).
- Views (`invoice_balances`), triggers, `SECURITY DEFINER` RPCs, RLS policies, and `supabase_migrations.schema_migrations`.
- `auth` schema (`auth.users` and identities) and `storage` metadata tables (`storage.buckets`, `storage.objects` rows).

### NOT Included in Database Backups

- **Supabase Storage binary objects**: Raw `.csv` / `.xlsx` files stored in the private `imports` bucket are stored in object storage, separate from Postgres dumps/PITR.
  - _Operational note_: Parsed and validated rows are persisted in `import_rows` and `bank_transactions`, and committed records live in Postgres tables. If raw uploaded files are required for compliance retention, configure periodic object-storage replication or export outside Supabase.
- **Supabase Dashboard Configuration**: Auth Site URL, Redirect URLs, SMTP credentials, and custom domain settings.
- **Vercel Configuration**: Environment variables, domain bindings, and deployment settings.

---

## 3. Identifying a Recovery Point

Use immutable audit and batch timestamps to pinpoint the last known-good state before an incident:

1. Check `public.audit_log` (`created_at`, `action`, `entity_type`, `org_id`) for the timestamp immediately preceding an unintended import, reconciliation, or deletion.
2. Cross-reference `public.import_batches` (`created_at`, `status`) and `public.bank_statements` (`created_at`, `status`).
3. Choose a PITR target timestamp **1–5 seconds before** the erroneous transaction (in UTC).

---

## 4. Safe Restoration Procedure (Isolated Recovery Project)

Never overwrite a live production database without first validating the recovered state in isolation:

1. **Restore to a New / Isolated Project**:
   - In **Supabase Dashboard → Database → Backups** (or PITR), restore the selected snapshot or timestamp into a **new staging/recovery project** (or pause application traffic first if restoring in-place during an outage).
2. **Verify Schema & Migrations**:
   - Confirm `supabase_migrations.schema_migrations` matches the expected `supabase/migrations/*.sql` versions.
3. **Verify Financial Integrity & RLS**:
   - Confirm RLS is enabled on all business tables.
   - Spot-check `public.invoice_balances` totals, `public.payment_allocations`, and recent `audit_log` entries for affected organisations.
4. **Re-apply External Settings (if switching to the recovery project)**:
   - Reconfigure Auth Site URL, Redirect URLs, custom SMTP, and `imports` bucket privacy (`public = false`).
   - Update `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in Vercel and redeploy.

---

## 5. Limitations & Operational Responsibilities

- **RPO / RTO**: Without PITR, up to 24 hours of ledger activity since the last daily backup can be lost. Restoration time (RTO) depends on database size and DNS/Vercel env propagation.
- **Responsibility**: The project owner/operations lead is responsible for verifying backup health monthly, maintaining custom SMTP/Vercel env backups in a password manager, and running restore drills.

---

## 6. Restore-Drill Checklist (Run Quarterly)

- [ ] Confirm daily backups and/or PITR status are green in Supabase Dashboard.
- [ ] Trigger a restore of `Dueflow-Dev` (or production snapshot) into a temporary isolated Supabase project.
- [ ] Verify all migration versions exist in `supabase_migrations.schema_migrations`.
- [ ] Verify `public.invoice_balances` row counts and sample organisation balances match pre-restore expectations.
- [ ] Verify an unauthenticated (`anon`) request cannot read any `public` table or `imports` storage object.
- [ ] Delete the temporary recovery project after verification.
