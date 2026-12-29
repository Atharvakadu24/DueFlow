-- Dueflow: Scenario Studio persistence (isolated from actual financial ledger)
-- Forward-only migration adding public.scenarios with tenant isolation and role-based RLS.
-- Running scenarios never mutates invoices, payments, bills, cash_balances, or organisations.data_version.

create table public.scenarios (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text null,
  assumptions_json jsonb not null default '[]'::jsonb check (jsonb_typeof(assumptions_json) = 'array'),
  last_result_json jsonb null check (last_result_json is null or jsonb_typeof(last_result_json) = 'object'),
  created_by uuid not null references auth.users(id) on delete restrict,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);

create index idx_scenarios_org_updated
  on public.scenarios (org_id, updated_at desc);

create trigger trg_scenarios_version
  before update on public.scenarios
  for each row execute function public.bump_version_and_updated_at();

alter table public.scenarios enable row level security;

create policy scenarios_select
  on public.scenarios
  for select
  to authenticated
  using (public.is_org_member(org_id));

create policy scenarios_insert
  on public.scenarios
  for insert
  to authenticated
  with check (
    public.current_user_org_role(org_id) in ('owner', 'accounts')
    and created_by = auth.uid()
  );

create policy scenarios_update
  on public.scenarios
  for update
  to authenticated
  using (public.current_user_org_role(org_id) in ('owner', 'accounts'))
  with check (public.current_user_org_role(org_id) in ('owner', 'accounts'));

create policy scenarios_delete
  on public.scenarios
  for delete
  to authenticated
  using (public.current_user_org_role(org_id) in ('owner', 'accounts'));

revoke all on table public.scenarios from public, anon, authenticated;
grant select, insert, delete on table public.scenarios to authenticated;
grant update (name, description, assumptions_json, last_result_json) on table public.scenarios to authenticated;
