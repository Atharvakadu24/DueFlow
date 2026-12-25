-- Dueflow Phase 5A: Data Integrity Triggers, Last-Owner Protection & Balance View

-- 1. Enforce payment allocation integrity (customer match, no over-allocation, no voided invoice)
create or replace function public.enforce_payment_allocation_integrity()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_payment public.payments%rowtype;
  v_invoice public.invoices%rowtype;
  v_payment_allocated bigint;
  v_invoice_allocated bigint;
  v_invoice_adjusted bigint;
begin
  select *
    into v_payment
    from public.payments
   where org_id = new.org_id and id = new.payment_id
     for update;

  if not found then
    raise exception 'Payment % not found in organisation %', new.payment_id, new.org_id;
  end if;

  select *
    into v_invoice
    from public.invoices
   where org_id = new.org_id and id = new.invoice_id
     for update;

  if not found then
    raise exception 'Invoice % not found in organisation %', new.invoice_id, new.org_id;
  end if;

  if v_invoice.voided_at is not null then
    raise exception 'Cannot allocate payment to voided invoice %', new.invoice_id;
  end if;

  if v_payment.customer_id <> v_invoice.customer_id then
    raise exception 'Payment customer (%) does not match invoice customer (%)',
      v_payment.customer_id, v_invoice.customer_id;
  end if;

  if v_payment.payment_date < v_invoice.issue_date then
    raise exception 'Payment date (%) cannot precede invoice issue date (%)',
      v_payment.payment_date, v_invoice.issue_date;
  end if;

  select coalesce(sum(amount_paise), 0)
    into v_payment_allocated
    from public.payment_allocations
   where org_id = new.org_id
     and payment_id = new.payment_id
     and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);

  if v_payment_allocated + new.amount_paise > v_payment.amount_paise then
    raise exception 'Payment % over-allocated: % + % > %',
      new.payment_id, v_payment_allocated, new.amount_paise, v_payment.amount_paise;
  end if;

  select coalesce(sum(amount_paise), 0)
    into v_invoice_allocated
    from public.payment_allocations
   where org_id = new.org_id
     and invoice_id = new.invoice_id
     and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);

  select coalesce(sum(amount_paise), 0)
    into v_invoice_adjusted
    from public.adjustments
   where org_id = new.org_id
     and invoice_id = new.invoice_id;

  if v_invoice_allocated + v_invoice_adjusted + new.amount_paise > v_invoice.amount_paise then
    raise exception 'Invoice % over-allocated: % > %',
      new.invoice_id,
      v_invoice_allocated + v_invoice_adjusted + new.amount_paise,
      v_invoice.amount_paise;
  end if;

  return new;
end;
$$;

create trigger trg_payment_allocations_integrity
before insert or update on public.payment_allocations
for each row execute function public.enforce_payment_allocation_integrity();

-- 2. Enforce adjustment integrity (no voided invoice, no over-settlement)
create or replace function public.enforce_adjustment_integrity()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_invoice public.invoices%rowtype;
  v_invoice_allocated bigint;
  v_invoice_adjusted bigint;
begin
  select *
    into v_invoice
    from public.invoices
   where org_id = new.org_id and id = new.invoice_id
     for update;

  if not found then
    raise exception 'Invoice % not found in organisation %', new.invoice_id, new.org_id;
  end if;

  if v_invoice.voided_at is not null then
    raise exception 'Cannot apply adjustment to voided invoice %', new.invoice_id;
  end if;

  if new.effective_date < v_invoice.issue_date then
    raise exception 'Adjustment date (%) cannot precede invoice issue date (%)',
      new.effective_date, v_invoice.issue_date;
  end if;

  select coalesce(sum(amount_paise), 0)
    into v_invoice_allocated
    from public.payment_allocations
   where org_id = new.org_id
     and invoice_id = new.invoice_id;

  select coalesce(sum(amount_paise), 0)
    into v_invoice_adjusted
    from public.adjustments
   where org_id = new.org_id
     and invoice_id = new.invoice_id
     and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);

  if v_invoice_allocated + v_invoice_adjusted + new.amount_paise > v_invoice.amount_paise then
    raise exception 'Invoice % over-settled by adjustment: % > %',
      new.invoice_id,
      v_invoice_allocated + v_invoice_adjusted + new.amount_paise,
      v_invoice.amount_paise;
  end if;

  return new;
end;
$$;

create trigger trg_adjustments_integrity
before insert or update on public.adjustments
for each row execute function public.enforce_adjustment_integrity();

-- 3. Prevent voiding an invoice that has active allocations or adjustments
create or replace function public.prevent_voiding_settled_invoice()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if old.voided_at is null and new.voided_at is not null then
    if exists (
      select 1 from public.payment_allocations
       where org_id = new.org_id and invoice_id = new.id
    ) or exists (
      select 1 from public.adjustments
       where org_id = new.org_id and invoice_id = new.id
    ) then
      raise exception 'Cannot void invoice % with existing allocations or adjustments', new.id;
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_invoices_prevent_void_settled
before update of voided_at on public.invoices
for each row execute function public.prevent_voiding_settled_invoice();

-- 4. Protect the last owner of an organisation from deletion or demotion
create or replace function public.protect_last_owner()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_remaining_owners integer;
begin
  if tg_op = 'DELETE' then
    if old.role = 'owner' then
      select count(*)
        into v_remaining_owners
        from public.memberships
       where org_id = old.org_id
         and role = 'owner'
         and id <> old.id;

      if v_remaining_owners = 0 then
        raise exception 'Cannot remove the last owner of organisation %', old.org_id;
      end if;
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if old.role = 'owner' and (new.role <> 'owner' or new.org_id <> old.org_id) then
      select count(*)
        into v_remaining_owners
        from public.memberships
       where org_id = old.org_id
         and role = 'owner'
         and id <> old.id;

      if v_remaining_owners = 0 then
        raise exception 'Cannot demote or move the last owner of organisation %', old.org_id;
      end if;
    end if;
    return new;
  end if;

  return null;
end;
$$;

create trigger trg_memberships_protect_last_owner
before update or delete on public.memberships
for each row execute function public.protect_last_owner();

-- 5. Security-invoker invoice balance view (derived from allocations + adjustments)
create or replace view public.invoice_balances
with (security_invoker = true) as
select
  i.id as invoice_id,
  i.org_id,
  i.customer_id,
  i.invoice_number,
  i.issue_date,
  i.due_date,
  i.amount_paise,
  coalesce(alloc.allocated_paise, 0)::bigint as allocated_paise,
  coalesce(adj.adjusted_paise, 0)::bigint as adjusted_paise,
  case
    when i.voided_at is not null then 0::bigint
    else greatest(
      0::bigint,
      i.amount_paise - coalesce(alloc.allocated_paise, 0) - coalesce(adj.adjusted_paise, 0)
    )::bigint
  end as outstanding_paise,
  case
    when i.voided_at is not null then 'void'
    when i.amount_paise - coalesce(alloc.allocated_paise, 0) - coalesce(adj.adjusted_paise, 0) <= 0 then 'paid'
    when coalesce(alloc.allocated_paise, 0) + coalesce(adj.adjusted_paise, 0) > 0 then 'partially_paid'
    else 'unpaid'
  end as status,
  i.voided_at,
  i.version
from public.invoices i
left join (
  select org_id, invoice_id, sum(amount_paise) as allocated_paise
    from public.payment_allocations
   group by org_id, invoice_id
) alloc on alloc.org_id = i.org_id and alloc.invoice_id = i.id
left join (
  select org_id, invoice_id, sum(amount_paise) as adjusted_paise
    from public.adjustments
   group by org_id, invoice_id
) adj on adj.org_id = i.org_id and adj.invoice_id = i.id;
