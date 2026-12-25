-- Dueflow Phase 5A: Core Multi-Tenant Financial Schema
-- Forward-only migration. Money is stored as integer paise (bigint).

create type public.org_role as enum ('owner', 'accounts', 'viewer');

create or replace function public.bump_version_and_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end;
$$;

-- 1. Organisations
create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  currency_code text not null default 'INR' check (currency_code ~ '^[A-Z]{3}$'),
  default_credit_terms_days integer not null default 30 check (default_credit_terms_days >= 0),
  cash_buffer_paise bigint not null default 0 check (cash_buffer_paise >= 0),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_organisations_version
before update on public.organisations
for each row execute function public.bump_version_and_updated_at();

-- 2. Memberships
create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.org_role not null,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, user_id),
  unique (org_id, id)
);

create index idx_memberships_user_id on public.memberships (user_id);

create trigger trg_memberships_version
before update on public.memberships
for each row execute function public.bump_version_and_updated_at();

-- 3. Invitations
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  email text not null check (char_length(trim(email)) > 0),
  role public.org_role not null,
  invited_by uuid not null references auth.users(id) on delete restrict,
  token_hash text not null unique,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, id)
);

create index idx_invitations_org_email on public.invitations (org_id, lower(email));

-- 4. Customers
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  external_ref text,
  name text not null check (char_length(trim(name)) > 0),
  email text,
  phone text,
  credit_terms_days integer not null default 30 check (credit_terms_days >= 0),
  is_active boolean not null default true,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);

create unique index idx_customers_org_external_ref
on public.customers (org_id, external_ref)
where external_ref is not null;

create trigger trg_customers_version
before update on public.customers
for each row execute function public.bump_version_and_updated_at();

-- 5. Invoices (voided rather than deleted)
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  customer_id uuid not null,
  invoice_number text not null check (char_length(trim(invoice_number)) > 0),
  issue_date date not null,
  due_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  voided_at timestamptz,
  void_reason text,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (due_date >= issue_date),
  check (
    (voided_at is null)
    or (void_reason is not null and char_length(trim(void_reason)) > 0)
  ),
  unique (org_id, id),
  unique (org_id, invoice_number),
  foreign key (org_id, customer_id) references public.customers(org_id, id) on delete restrict
);

create index idx_invoices_org_customer on public.invoices (org_id, customer_id);
create index idx_invoices_org_due_date on public.invoices (org_id, due_date) where voided_at is null;

create trigger trg_invoices_version
before update on public.invoices
for each row execute function public.bump_version_and_updated_at();

-- 6. Payments
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  customer_id uuid not null,
  payment_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  reference text,
  notes text,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, customer_id) references public.customers(org_id, id) on delete restrict
);

create index idx_payments_org_customer_date on public.payments (org_id, customer_id, payment_date);

create trigger trg_payments_version
before update on public.payments
for each row execute function public.bump_version_and_updated_at();

-- 7. Payment Allocations
create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  payment_id uuid not null,
  invoice_id uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  allocated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (org_id, payment_id, invoice_id),
  foreign key (org_id, payment_id) references public.payments(org_id, id) on delete cascade,
  foreign key (org_id, invoice_id) references public.invoices(org_id, id) on delete restrict
);

create index idx_allocations_org_invoice on public.payment_allocations (org_id, invoice_id);
create index idx_allocations_org_payment on public.payment_allocations (org_id, payment_id);

-- 8. Adjustments (credit notes, write-offs, discounts)
create table public.adjustments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  invoice_id uuid not null,
  kind text not null check (kind in ('credit_note', 'write_off', 'discount')),
  amount_paise bigint not null check (amount_paise > 0),
  effective_date date not null,
  reason text not null check (char_length(trim(reason)) > 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, invoice_id) references public.invoices(org_id, id) on delete restrict
);

create index idx_adjustments_org_invoice on public.adjustments (org_id, invoice_id);

-- 9. Bills (payable outflows)
create table public.bills (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  vendor_name text not null check (char_length(trim(vendor_name)) > 0),
  due_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  status text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  paid_date date,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);

create index idx_bills_org_due on public.bills (org_id, due_date) where status = 'open';

create trigger trg_bills_version
before update on public.bills
for each row execute function public.bump_version_and_updated_at();

-- 10. Expected Flows (scheduled non-invoice inflows / outflows)
create table public.expected_flows (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  direction text not null check (direction in ('inflow', 'outflow')),
  label text not null check (char_length(trim(label)) > 0),
  expected_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  is_active boolean not null default true,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);

create index idx_expected_flows_org_date on public.expected_flows (org_id, expected_date) where is_active;

create trigger trg_expected_flows_version
before update on public.expected_flows
for each row execute function public.bump_version_and_updated_at();

-- 11. Cash Balances
create table public.cash_balances (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  as_of_date date not null,
  balance_paise bigint not null check (balance_paise >= 0),
  recorded_by uuid not null references auth.users(id) on delete restrict,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, as_of_date),
  unique (org_id, id)
);

create trigger trg_cash_balances_version
before update on public.cash_balances
for each row execute function public.bump_version_and_updated_at();

-- 12. Promises to Pay
create table public.promises (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  invoice_id uuid not null,
  promised_date date not null,
  promised_amount_paise bigint not null check (promised_amount_paise > 0),
  status text not null default 'pending' check (status in ('pending', 'kept', 'broken', 'cancelled')),
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, invoice_id) references public.invoices(org_id, id) on delete restrict
);

create index idx_promises_org_invoice on public.promises (org_id, invoice_id);

create trigger trg_promises_version
before update on public.promises
for each row execute function public.bump_version_and_updated_at();

-- 13. Follow-ups
create table public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  invoice_id uuid not null,
  channel text not null check (channel in ('email', 'phone', 'whatsapp', 'other')),
  outcome text not null check (outcome in ('sent', 'reached', 'no_response', 'disputed', 'promised')),
  notes text,
  contacted_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, invoice_id) references public.invoices(org_id, id) on delete restrict
);

create index idx_follow_ups_org_invoice on public.follow_ups (org_id, invoice_id, contacted_at desc);

-- 14. Import Batches
create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  source_type text not null check (source_type in ('csv', 'tally', 'zoho', 'manual')),
  file_name text,
  status text not null default 'pending' check (status in ('pending', 'validated', 'committed', 'failed')),
  total_rows integer not null default 0 check (total_rows >= 0),
  valid_rows integer not null default 0 check (valid_rows >= 0),
  error_rows integer not null default 0 check (error_rows >= 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (org_id, id)
);

-- 15. Import Rows
create table public.import_rows (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  batch_id uuid not null,
  row_number integer not null check (row_number >= 1),
  raw_payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'valid', 'invalid', 'applied')),
  error_message text,
  created_at timestamptz not null default now(),
  unique (org_id, batch_id, row_number),
  foreign key (org_id, batch_id) references public.import_batches(org_id, id) on delete cascade
);

-- 16. Forecast Runs
create table public.forecast_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  as_of_date date not null,
  horizon_days integer not null check (horizon_days between 1 and 84),
  simulations integer not null check (simulations >= 1),
  seed bigint not null,
  rho numeric(5, 4) not null check (rho >= 0 and rho <= 1),
  opening_cash_paise bigint not null check (opening_cash_paise >= 0),
  cash_buffer_paise bigint not null check (cash_buffer_paise >= 0),
  horizon_breach_probability numeric(6, 5) not null check (horizon_breach_probability >= 0 and horizon_breach_probability <= 1),
  expected_shortfall_paise bigint not null check (expected_shortfall_paise >= 0),
  summary_payload jsonb not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (org_id, id)
);

create index idx_forecast_runs_org_created on public.forecast_runs (org_id, created_at desc);

-- 17. AI Usage
create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete restrict,
  feature text not null check (char_length(trim(feature)) > 0),
  model text not null check (char_length(trim(model)) > 0),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  created_at timestamptz not null default now()
);

create index idx_ai_usage_org_created on public.ai_usage (org_id, created_at desc);

-- 18. Audit Log (append-only via RLS)
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (char_length(trim(action)) > 0),
  entity_type text not null check (char_length(trim(entity_type)) > 0),
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index idx_audit_log_org_created on public.audit_log (org_id, created_at desc);
