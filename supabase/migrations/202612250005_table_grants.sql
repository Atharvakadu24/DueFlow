-- Dueflow Phase 5A: Least-Privilege Table & View Grants for authenticated
-- PostgreSQL evaluates table/view privileges before Row-Level Security (RLS).
-- Each grant below matches the exact operations permitted by RLS policies.
-- No privileges are granted to anon.

grant usage on schema public to authenticated;

-- Organisations: read and owner-update only (creation is via create_organisation RPC)
grant select, update on table public.organisations to authenticated;

-- Memberships & Invitations: owner-managed CRUD via RLS
grant select, insert, update, delete on table public.memberships to authenticated;
grant select, insert, update, delete on table public.invitations to authenticated;

-- Core accounting tables (voided/adjusted rather than deleted)
grant select, insert, update on table public.customers to authenticated;
grant select, insert, update on table public.invoices to authenticated;
grant select, insert, update on table public.payments to authenticated;
grant select, insert, update on table public.bills to authenticated;
grant select, insert, update on table public.cash_balances to authenticated;
grant select, insert, update on table public.promises to authenticated;
grant select, insert, update on table public.import_batches to authenticated;
grant select, insert, update on table public.import_rows to authenticated;

-- Allocations & expected flows (re-allocatable / removable by owner or accounts)
grant select, insert, update, delete on table public.payment_allocations to authenticated;
grant select, insert, update, delete on table public.expected_flows to authenticated;

-- Append-only tables (no UPDATE or DELETE privileges)
grant select, insert on table public.adjustments to authenticated;
grant select, insert on table public.follow_ups to authenticated;
grant select, insert on table public.forecast_runs to authenticated;
grant select, insert on table public.ai_usage to authenticated;
grant select, insert on table public.audit_log to authenticated;

-- Security-invoker derived balance view (enforces underlying table RLS of caller)
grant select on table public.invoice_balances to authenticated;
