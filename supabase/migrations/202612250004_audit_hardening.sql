-- Dueflow Phase 5A: Security & Integrity Audit Hardening (Forward-Only)

-- 1. Invoice UPDATE integrity trigger
-- Serializes naturally with payment_allocations/adjustments via the row lock on public.invoices.
create or replace function public.enforce_invoice_update_integrity()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_allocated bigint;
  v_adjusted bigint;
begin
  if new.org_id <> old.org_id then
    raise exception 'Cannot change org_id of invoice %', old.id;
  end if;

  if new.amount_paise < old.amount_paise then
    select coalesce(sum(amount_paise), 0)
      into v_allocated
      from public.payment_allocations
     where org_id = new.org_id and invoice_id = new.id;

    select coalesce(sum(amount_paise), 0)
      into v_adjusted
      from public.adjustments
     where org_id = new.org_id and invoice_id = new.id;

    if v_allocated + v_adjusted > new.amount_paise then
      raise exception 'Cannot reduce invoice % amount_paise (%) below settled total (%)',
        new.id, new.amount_paise, v_allocated + v_adjusted;
    end if;
  end if;

  if new.customer_id <> old.customer_id then
    if exists (
      select 1
        from public.payment_allocations
       where org_id = new.org_id and invoice_id = new.id
    ) then
      raise exception 'Cannot change customer_id on invoice % with existing allocations', new.id;
    end if;
  end if;

  if new.issue_date > old.issue_date then
    if exists (
      select 1
        from public.payment_allocations pa
        join public.payments p
          on p.org_id = pa.org_id and p.id = pa.payment_id
       where pa.org_id = new.org_id
         and pa.invoice_id = new.id
         and p.payment_date < new.issue_date
    ) then
      raise exception 'Cannot move invoice % issue_date (%) past an allocated payment date',
        new.id, new.issue_date;
    end if;

    if exists (
      select 1
        from public.adjustments a
       where a.org_id = new.org_id
         and a.invoice_id = new.id
         and a.effective_date < new.issue_date
    ) then
      raise exception 'Cannot move invoice % issue_date (%) past an adjustment effective_date',
        new.id, new.issue_date;
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_invoices_update_integrity
before update on public.invoices
for each row execute function public.enforce_invoice_update_integrity();

-- 2. Payment UPDATE integrity trigger
-- Serializes naturally with payment_allocations via the row lock on public.payments.
create or replace function public.enforce_payment_update_integrity()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_allocated bigint;
begin
  if new.org_id <> old.org_id then
    raise exception 'Cannot change org_id of payment %', old.id;
  end if;

  if new.amount_paise < old.amount_paise then
    select coalesce(sum(amount_paise), 0)
      into v_allocated
      from public.payment_allocations
     where org_id = new.org_id and payment_id = new.id;

    if v_allocated > new.amount_paise then
      raise exception 'Cannot reduce payment % amount_paise (%) below allocated total (%)',
        new.id, new.amount_paise, v_allocated;
    end if;
  end if;

  if new.customer_id <> old.customer_id then
    if exists (
      select 1
        from public.payment_allocations
       where org_id = new.org_id and payment_id = new.id
    ) then
      raise exception 'Cannot change customer_id on payment % with existing allocations', new.id;
    end if;
  end if;

  if new.payment_date < old.payment_date then
    if exists (
      select 1
        from public.payment_allocations pa
        join public.invoices i
          on i.org_id = pa.org_id and i.id = pa.invoice_id
       where pa.org_id = new.org_id
         and pa.payment_id = new.id
         and i.issue_date > new.payment_date
    ) then
      raise exception 'Cannot move payment % payment_date (%) before an allocated invoice issue_date',
        new.id, new.payment_date;
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_payments_update_integrity
before update on public.payments
for each row execute function public.enforce_payment_update_integrity();

-- 3. Harden protect_last_owner() with deterministic FOR UPDATE parent org locking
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
      perform 1
        from public.organisations
       where id = old.org_id
         for update;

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
      if new.org_id <> old.org_id then
        -- Lock both organisations in deterministic UUID order to prevent deadlocks.
        perform 1
          from public.organisations
         where id in (old.org_id, new.org_id)
         order by id
           for update;
      else
        perform 1
          from public.organisations
         where id = old.org_id
           for update;
      end if;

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

-- 4. Secure atomic organisation onboarding RPC & removal of direct authenticated insert policy
drop policy if exists organisations_insert on public.organisations;

create or replace function public.create_organisation(p_name text, p_slug text)
returns public.organisations
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid;
  v_name text;
  v_slug text;
  v_org public.organisations%rowtype;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required to create an organisation'
      using errcode = '42501';
  end if;

  v_name := trim(coalesce(p_name, ''));
  v_slug := lower(trim(coalesce(p_slug, '')));

  if char_length(v_name) = 0 then
    raise exception 'Organisation name must not be empty';
  end if;

  if v_slug !~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' then
    raise exception 'Invalid organisation slug "%"', v_slug;
  end if;

  insert into public.organisations (name, slug)
  values (v_name, v_slug)
  returning * into v_org;

  insert into public.memberships (org_id, user_id, role)
  values (v_org.id, v_user_id, 'owner');

  return v_org;
end;
$$;

revoke all on function public.create_organisation(text, text) from public;
grant execute on function public.create_organisation(text, text) to authenticated;

-- 5. Invitation integrity constraints
alter table public.invitations
  add constraint chk_invitations_token_hash_nonempty
    check (char_length(trim(token_hash)) > 0),
  add constraint chk_invitations_expires_after_created
    check (expires_at > created_at);

-- 6. Restrict audit_log_insert to owner and accounts roles
drop policy if exists audit_log_insert on public.audit_log;

create policy audit_log_insert on public.audit_log
for insert to authenticated
with check (
  public.current_user_org_role(org_id) in ('owner', 'accounts')
  and actor_user_id = auth.uid()
);
