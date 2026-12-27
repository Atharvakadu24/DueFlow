-- Dueflow Phase 5D: Forecast Run Input Hash, Engine Version & Data Version Tracking

alter table public.forecast_runs
  add column if not exists input_hash text,
  add column if not exists engine_version text,
  add column if not exists data_version integer
    check (data_version is null or data_version >= 1);

create index if not exists idx_forecast_runs_org_hash_engine
on public.forecast_runs (org_id, input_hash, engine_version, created_at desc)
where input_hash is not null and engine_version is not null;

-- Bump organisations.data_version when cash_balances is inserted or updated
-- (commit_import_batch does not write to cash_balances, so no double increment occurs).
create or replace function public.bump_org_data_version_on_cash_balance()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.organisations
     set data_version = data_version + 1
   where id = new.org_id;
  return new;
end;
$$;

drop trigger if exists trg_cash_balances_bump_data_version on public.cash_balances;
create trigger trg_cash_balances_bump_data_version
after insert or update on public.cash_balances
for each row execute function public.bump_org_data_version_on_cash_balance();
