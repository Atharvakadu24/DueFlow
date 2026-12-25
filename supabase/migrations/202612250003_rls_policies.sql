-- Dueflow Phase 5A: Row-Level Security Policies & Role Helpers

-- Minimal read-only role lookup bound strictly to auth.uid().
-- SECURITY DEFINER with locked search_path prevents recursive RLS evaluation on memberships.
create or replace function public.current_user_org_role(p_org_id uuid)
returns public.org_role
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select m.role
    from public.memberships m
   where m.org_id = p_org_id
     and m.user_id = auth.uid()
   limit 1;
$$;

create or replace function public.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
      from public.memberships m
     where m.org_id = p_org_id
       and m.user_id = auth.uid()
  );
$$;

revoke all on function public.current_user_org_role(uuid) from public;
grant execute on function public.current_user_org_role(uuid) to authenticated;

revoke all on function public.is_org_member(uuid) from public;
grant execute on function public.is_org_member(uuid) to authenticated;

-- Enable RLS on all 18 tables
alter table public.organisations enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.customers enable row level security;
alter table public.invoices enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.adjustments enable row level security;
alter table public.bills enable row level security;
alter table public.expected_flows enable row level security;
alter table public.cash_balances enable row level security;
alter table public.promises enable row level security;
alter table public.follow_ups enable row level security;
alter table public.import_batches enable row level security;
alter table public.import_rows enable row level security;
alter table public.forecast_runs enable row level security;
alter table public.ai_usage enable row level security;
alter table public.audit_log enable row level security;

-- Organisations: members can read, owners can update, authenticated users can create
create policy organisations_select on public.organisations
for select to authenticated
using (public.is_org_member(id));

create policy organisations_insert on public.organisations
for insert to authenticated
with check (auth.uid() is not null);

create policy organisations_update_owner on public.organisations
for update to authenticated
using (public.current_user_org_role(id) = 'owner')
with check (public.current_user_org_role(id) = 'owner');

-- Memberships: members can read; only owners can add/update/delete
create policy memberships_select on public.memberships
for select to authenticated
using (public.is_org_member(org_id));

create policy memberships_insert_owner on public.memberships
for insert to authenticated
with check (public.current_user_org_role(org_id) = 'owner');

create policy memberships_update_owner on public.memberships
for update to authenticated
using (public.current_user_org_role(org_id) = 'owner')
with check (public.current_user_org_role(org_id) = 'owner');

create policy memberships_delete_owner on public.memberships
for delete to authenticated
using (public.current_user_org_role(org_id) = 'owner');

-- Invitations: owner-only management
create policy invitations_owner_all on public.invitations
for all to authenticated
using (public.current_user_org_role(org_id) = 'owner')
with check (public.current_user_org_role(org_id) = 'owner');

-- Customers: members read; owner/accounts write
create policy customers_select on public.customers
for select to authenticated
using (public.is_org_member(org_id));

create policy customers_insert on public.customers
for insert to authenticated
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy customers_update on public.customers
for update to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

-- Invoices: members read; owner/accounts insert/update (void instead of delete)
create policy invoices_select on public.invoices
for select to authenticated
using (public.is_org_member(org_id));

create policy invoices_insert on public.invoices
for insert to authenticated
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy invoices_update on public.invoices
for update to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

-- Payments: members read; owner/accounts insert/update
create policy payments_select on public.payments
for select to authenticated
using (public.is_org_member(org_id));

create policy payments_insert on public.payments
for insert to authenticated
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy payments_update on public.payments
for update to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

-- Payment allocations: members read; owner/accounts write/delete
create policy payment_allocations_select on public.payment_allocations
for select to authenticated
using (public.is_org_member(org_id));

create policy payment_allocations_insert on public.payment_allocations
for insert to authenticated
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy payment_allocations_update on public.payment_allocations
for update to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy payment_allocations_delete on public.payment_allocations
for delete to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'));

-- Adjustments: members read; owner/accounts insert
create policy adjustments_select on public.adjustments
for select to authenticated
using (public.is_org_member(org_id));

create policy adjustments_insert on public.adjustments
for insert to authenticated
with check (
  public.current_user_org_role(org_id) in ('owner', 'accounts')
  and created_by = auth.uid()
);

-- Bills: members read; owner/accounts write
create policy bills_select on public.bills
for select to authenticated
using (public.is_org_member(org_id));

create policy bills_insert on public.bills
for insert to authenticated
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy bills_update on public.bills
for update to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

-- Expected flows: members read; owner/accounts write/delete
create policy expected_flows_select on public.expected_flows
for select to authenticated
using (public.is_org_member(org_id));

create policy expected_flows_insert on public.expected_flows
for insert to authenticated
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy expected_flows_update on public.expected_flows
for update to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy expected_flows_delete on public.expected_flows
for delete to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'));

-- Cash balances: members read; owner/accounts write
create policy cash_balances_select on public.cash_balances
for select to authenticated
using (public.is_org_member(org_id));

create policy cash_balances_insert on public.cash_balances
for insert to authenticated
with check (
  public.current_user_org_role(org_id) in ('owner', 'accounts')
  and recorded_by = auth.uid()
);

create policy cash_balances_update on public.cash_balances
for update to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
with check (
  public.current_user_org_role(org_id) in ('owner', 'accounts')
  and recorded_by = auth.uid()
);

-- Promises: members read; owner/accounts write
create policy promises_select on public.promises
for select to authenticated
using (public.is_org_member(org_id));

create policy promises_insert on public.promises
for insert to authenticated
with check (
  public.current_user_org_role(org_id) in ('owner', 'accounts')
  and created_by = auth.uid()
);

create policy promises_update on public.promises
for update to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

-- Follow-ups: members read; owner/accounts insert
create policy follow_ups_select on public.follow_ups
for select to authenticated
using (public.is_org_member(org_id));

create policy follow_ups_insert on public.follow_ups
for insert to authenticated
with check (
  public.current_user_org_role(org_id) in ('owner', 'accounts')
  and created_by = auth.uid()
);

-- Import batches & rows: members read; owner/accounts write
create policy import_batches_select on public.import_batches
for select to authenticated
using (public.is_org_member(org_id));

create policy import_batches_insert on public.import_batches
for insert to authenticated
with check (
  public.current_user_org_role(org_id) in ('owner', 'accounts')
  and created_by = auth.uid()
);

create policy import_batches_update on public.import_batches
for update to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy import_rows_select on public.import_rows
for select to authenticated
using (public.is_org_member(org_id));

create policy import_rows_insert on public.import_rows
for insert to authenticated
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy import_rows_update on public.import_rows
for update to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

-- Forecast runs: members read; owner/accounts insert
create policy forecast_runs_select on public.forecast_runs
for select to authenticated
using (public.is_org_member(org_id));

create policy forecast_runs_insert on public.forecast_runs
for insert to authenticated
with check (
  public.current_user_org_role(org_id) in ('owner', 'accounts')
  and created_by = auth.uid()
);

-- AI usage: owner/accounts read; members insert for self
create policy ai_usage_select on public.ai_usage
for select to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy ai_usage_insert on public.ai_usage
for insert to authenticated
with check (
  public.is_org_member(org_id)
  and user_id = auth.uid()
);

-- Audit log: append-only (owner/accounts read; members insert for self; no update/delete)
create policy audit_log_select on public.audit_log
for select to authenticated
using (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy audit_log_insert on public.audit_log
for insert to authenticated
with check (
  public.is_org_member(org_id)
  and actor_user_id = auth.uid()
);
