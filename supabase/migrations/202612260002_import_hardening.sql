-- Dueflow Phase 5C: Integration & Security Hardening

-- 1. Schema additions for file size tracking, customer import provenance, and payment ref lookup
alter table public.import_batches
  add column if not exists file_size_bytes bigint
    check (file_size_bytes is null or file_size_bytes > 0);

alter table public.customers
  add column if not exists import_batch_id uuid references public.import_batches(id) on delete set null;

create index if not exists idx_payments_org_customer_ref
on public.payments (org_id, customer_id, lower(reference))
where reference is not null;

-- 2. Expand private imports bucket MIME types for Windows/browser CSV variants
update storage.buckets
   set allowed_mime_types = array[
     'text/csv',
     'application/csv',
     'text/plain',
     'application/vnd.ms-excel',
     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
   ]
 where id = 'imports';

-- 3. Atomic least-privilege preview staging RPC (avoids broad DELETE grant on import_rows)
create or replace function public.stage_import_preview(
  p_org_id uuid,
  p_batch_id uuid,
  p_total_rows integer,
  p_valid_rows integer,
  p_error_rows integer,
  p_rows jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid;
  v_role public.org_role;
  v_batch public.import_batches%rowtype;
  v_item jsonb;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_role := public.current_user_org_role(p_org_id);
  if v_role is null or v_role not in ('owner', 'accounts') then
    raise exception 'Insufficient permissions to stage import preview for organisation %', p_org_id
      using errcode = '42501';
  end if;

  if p_total_rows < 0 or p_valid_rows < 0 or p_error_rows < 0 then
    raise exception 'Row counts must be non-negative' using errcode = '22023';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Preview rows payload must be a JSON array' using errcode = '22023';
  end if;

  select *
    into v_batch
    from public.import_batches
   where org_id = p_org_id
     and id = p_batch_id
     for update;

  if not found then
    raise exception 'Import batch % not found in organisation %', p_batch_id, p_org_id;
  end if;

  if v_batch.status not in ('pending', 'validated') then
    raise exception 'Import batch % cannot be re-staged in status %', p_batch_id, v_batch.status;
  end if;

  delete from public.import_rows
   where org_id = p_org_id
     and batch_id = p_batch_id;

  for v_item in
    select value from jsonb_array_elements(p_rows)
  loop
    insert into public.import_rows (
      org_id,
      batch_id,
      row_number,
      raw_payload,
      status
    )
    values (
      p_org_id,
      p_batch_id,
      (v_item->>'rowNumber')::integer,
      v_item,
      'valid'
    );
  end loop;

  update public.import_batches
     set status = 'validated',
         total_rows = p_total_rows,
         valid_rows = p_valid_rows,
         error_rows = p_error_rows
   where org_id = p_org_id
     and id = p_batch_id;
end;
$$;

revoke all on function public.stage_import_preview(uuid, uuid, integer, integer, integer, jsonb) from public;
grant execute on function public.stage_import_preview(uuid, uuid, integer, integer, integer, jsonb) to authenticated;

-- 4. Hardened commit_import_batch RPC
create or replace function public.commit_import_batch(
  p_org_id uuid,
  p_batch_id uuid,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid;
  v_role public.org_role;
  v_idempotency_key text;
  v_batch public.import_batches%rowtype;
  v_existing_committed_id uuid;
  v_row public.import_rows%rowtype;
  v_payload jsonb;
  v_customer_id uuid;
  v_customer_version integer;
  v_customer_import_batch_id uuid;
  v_invoice_id uuid;
  v_invoice_outstanding bigint;
  v_invoice_voided_at timestamptz;
  v_invoice_issue_date date;
  v_payment_date date;
  v_payment_ref text;
  v_payment_id uuid;
  v_remaining_payment bigint;
  v_alloc_amount bigint;
  v_open_inv record;
  v_applied integer := 0;
  v_skipped integer := 0;
  v_estimated_allocations integer := 0;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_role := public.current_user_org_role(p_org_id);
  if v_role is null or v_role not in ('owner', 'accounts') then
    raise exception 'Insufficient permissions to commit import for organisation %', p_org_id
      using errcode = '42501';
  end if;

  if p_idempotency_key is not null then
    v_idempotency_key := nullif(trim(p_idempotency_key), '');
    if v_idempotency_key is null then
      raise exception 'Idempotency key cannot be blank' using errcode = '22023';
    end if;
  else
    v_idempotency_key := null;
  end if;

  -- Lock parent organisation row to serialize concurrent commits & data_version bumps.
  perform 1
    from public.organisations
   where id = p_org_id
     for update;

  if not found then
    raise exception 'Organisation % not found', p_org_id;
  end if;

  select *
    into v_batch
    from public.import_batches
   where org_id = p_org_id
     and id = p_batch_id
     for update;

  if not found then
    raise exception 'Import batch % not found in organisation %', p_batch_id, p_org_id;
  end if;

  -- Idempotency: validate matching key on committed batch replay.
  if v_batch.status = 'committed' then
    if v_batch.idempotency_key is not null
      and v_idempotency_key is not null
      and v_batch.idempotency_key <> v_idempotency_key
    then
      raise exception 'Import batch % was already committed with a different idempotency key', p_batch_id
        using errcode = '22023';
    end if;

    return jsonb_build_object(
      'batch_id', v_batch.id,
      'status', 'committed',
      'idempotent_replay', true,
      'applied_count', 0,
      'skipped_count', 0,
      'estimated_allocations', 0
    );
  end if;

  if v_idempotency_key is not null then
    select id
      into v_existing_committed_id
      from public.import_batches
     where org_id = p_org_id
       and idempotency_key = v_idempotency_key
       and status = 'committed'
     limit 1;

    if v_existing_committed_id is not null then
      return jsonb_build_object(
        'batch_id', v_existing_committed_id,
        'status', 'committed',
        'idempotent_replay', true,
        'applied_count', 0,
        'skipped_count', 0,
        'estimated_allocations', 0
      );
    end if;
  end if;

  if v_batch.status <> 'validated' then
    raise exception 'Import batch % must be validated before commit (current status: %)',
      p_batch_id, v_batch.status;
  end if;

  for v_row in
    select *
      from public.import_rows
     where org_id = p_org_id
       and batch_id = p_batch_id
       and status = 'valid'
     order by row_number asc
  loop
    v_payload := v_row.raw_payload;

    if v_batch.entity_type = 'customers' then
      v_customer_id := null;
      v_customer_version := null;
      v_customer_import_batch_id := null;

      if nullif(trim(coalesce(v_payload->>'externalRef', '')), '') is not null then
        select id, version, import_batch_id
          into v_customer_id, v_customer_version, v_customer_import_batch_id
          from public.customers
         where org_id = p_org_id
           and external_ref = trim(v_payload->>'externalRef')
         limit 1;
      end if;

      if v_customer_id is null then
        select id, version, import_batch_id
          into v_customer_id, v_customer_version, v_customer_import_batch_id
          from public.customers
         where org_id = p_org_id
           and lower(name) = lower(trim(v_payload->>'name'))
         limit 1;
      end if;

      if v_customer_id is null then
        insert into public.customers (
          org_id, external_ref, name, email, phone, credit_terms_days, import_batch_id
        )
        values (
          p_org_id,
          nullif(trim(coalesce(v_payload->>'externalRef', '')), ''),
          trim(v_payload->>'name'),
          nullif(trim(coalesce(v_payload->>'email', '')), ''),
          nullif(trim(coalesce(v_payload->>'phone', '')), ''),
          coalesce((v_payload->>'creditTermsDays')::integer, 30),
          p_batch_id
        );
        v_applied := v_applied + 1;
      elsif v_customer_version = 1 and v_customer_import_batch_id is not null then
        -- Only update untouched import-created records; never overwrite manually created or edited records.
        update public.customers
           set name = trim(v_payload->>'name'),
               email = coalesce(nullif(trim(coalesce(v_payload->>'email', '')), ''), email),
               phone = coalesce(nullif(trim(coalesce(v_payload->>'phone', '')), ''), phone),
               credit_terms_days = coalesce((v_payload->>'creditTermsDays')::integer, credit_terms_days)
         where org_id = p_org_id and id = v_customer_id;
        v_applied := v_applied + 1;
      else
        v_skipped := v_skipped + 1;
      end if;

    elsif v_batch.entity_type = 'invoices' then
      select id
        into v_customer_id
        from public.customers
       where org_id = p_org_id
         and (
           external_ref = trim(v_payload->>'customerRefOrName')
           or lower(name) = lower(trim(v_payload->>'customerRefOrName'))
         )
       order by case when external_ref = trim(v_payload->>'customerRefOrName') then 0 else 1 end
       limit 1;

      if v_customer_id is null then
        raise exception 'Row %: customer "%" not found in organisation',
          v_row.row_number, v_payload->>'customerRefOrName';
      end if;

      if exists (
        select 1 from public.invoices
         where org_id = p_org_id
           and invoice_number = trim(v_payload->>'invoiceNumber')
      ) then
        v_skipped := v_skipped + 1;
      else
        insert into public.invoices (
          org_id, customer_id, invoice_number, issue_date, due_date, amount_paise
        )
        values (
          p_org_id,
          v_customer_id,
          trim(v_payload->>'invoiceNumber'),
          (v_payload->>'issueDate')::date,
          (v_payload->>'dueDate')::date,
          (v_payload->>'amountPaise')::bigint
        );
        v_applied := v_applied + 1;
      end if;

    elsif v_batch.entity_type = 'payments' then
      select id
        into v_customer_id
        from public.customers
       where org_id = p_org_id
         and (
           external_ref = trim(v_payload->>'customerRefOrName')
           or lower(name) = lower(trim(v_payload->>'customerRefOrName'))
         )
       order by case when external_ref = trim(v_payload->>'customerRefOrName') then 0 else 1 end
       limit 1;

      if v_customer_id is null then
        raise exception 'Row %: customer "%" not found in organisation',
          v_row.row_number, v_payload->>'customerRefOrName';
      end if;

      v_payment_ref := nullif(trim(coalesce(v_payload->>'reference', '')), '');
      v_payment_date := (v_payload->>'paymentDate')::date;
      v_remaining_payment := (v_payload->>'amountPaise')::bigint;

      -- Cross-batch duplicate protection when an external payment reference is present.
      if v_payment_ref is not null and exists (
        select 1
          from public.payments
         where org_id = p_org_id
           and customer_id = v_customer_id
           and lower(reference) = lower(v_payment_ref)
      ) then
        v_skipped := v_skipped + 1;
      else
        insert into public.payments (
          org_id, customer_id, payment_date, amount_paise, reference, notes
        )
        values (
          p_org_id,
          v_customer_id,
          v_payment_date,
          v_remaining_payment,
          v_payment_ref,
          nullif(trim(coalesce(v_payload->>'notes', '')), '')
        )
        returning id into v_payment_id;

        if nullif(trim(coalesce(v_payload->>'invoiceNumber', '')), '') is not null then
          select ib.invoice_id, ib.outstanding_paise, ib.voided_at, ib.issue_date
            into v_invoice_id, v_invoice_outstanding, v_invoice_voided_at, v_invoice_issue_date
            from public.invoice_balances ib
           where ib.org_id = p_org_id
             and ib.customer_id = v_customer_id
             and ib.invoice_number = trim(v_payload->>'invoiceNumber')
           limit 1;

          if v_invoice_id is null then
            raise exception 'Row %: invoice "%" not found for customer',
              v_row.row_number, v_payload->>'invoiceNumber';
          end if;

          if v_invoice_voided_at is not null then
            raise exception 'Row %: invoice "%" is voided and cannot be allocated',
              v_row.row_number, v_payload->>'invoiceNumber';
          end if;

          if v_invoice_outstanding <= 0 then
            raise exception 'Row %: invoice "%" is already settled',
              v_row.row_number, v_payload->>'invoiceNumber';
          end if;

          if v_payment_date < v_invoice_issue_date then
            raise exception 'Row %: payment date % is earlier than invoice "%" issue date %',
              v_row.row_number, v_payment_date, v_payload->>'invoiceNumber', v_invoice_issue_date;
          end if;

          v_alloc_amount := least(v_remaining_payment, v_invoice_outstanding);
          insert into public.payment_allocations (
            org_id, payment_id, invoice_id, amount_paise, is_estimated
          )
          values (p_org_id, v_payment_id, v_invoice_id, v_alloc_amount, false);
        else
          -- On-account receipt: allocate to oldest open invoices as estimated allocations.
          for v_open_inv in
            select ib.invoice_id, ib.outstanding_paise
              from public.invoice_balances ib
             where ib.org_id = p_org_id
               and ib.customer_id = v_customer_id
               and ib.voided_at is null
               and ib.outstanding_paise > 0
               and ib.issue_date <= v_payment_date
             order by ib.due_date asc, ib.issue_date asc, ib.invoice_id asc
          loop
            exit when v_remaining_payment <= 0;
            v_alloc_amount := least(v_remaining_payment, v_open_inv.outstanding_paise);
            if v_alloc_amount > 0 then
              insert into public.payment_allocations (
                org_id, payment_id, invoice_id, amount_paise, is_estimated
              )
              values (p_org_id, v_payment_id, v_open_inv.invoice_id, v_alloc_amount, true);
              v_remaining_payment := v_remaining_payment - v_alloc_amount;
              v_estimated_allocations := v_estimated_allocations + 1;
            end if;
          end loop;
        end if;

        v_applied := v_applied + 1;
      end if;

    elsif v_batch.entity_type = 'bills' then
      if nullif(trim(coalesce(v_payload->>'externalRef', '')), '') is not null
        and exists (
          select 1 from public.bills
           where org_id = p_org_id
             and external_ref = trim(v_payload->>'externalRef')
        )
      then
        v_skipped := v_skipped + 1;
      else
        insert into public.bills (
          org_id, external_ref, vendor_name, due_date, amount_paise
        )
        values (
          p_org_id,
          nullif(trim(coalesce(v_payload->>'externalRef', '')), ''),
          trim(v_payload->>'vendorName'),
          (v_payload->>'dueDate')::date,
          (v_payload->>'amountPaise')::bigint
        );
        v_applied := v_applied + 1;
      end if;
    end if;

    update public.import_rows
       set status = 'applied'
     where org_id = p_org_id and id = v_row.id;
  end loop;

  update public.import_batches
     set status = 'committed',
         completed_at = now(),
         idempotency_key = coalesce(v_idempotency_key, idempotency_key)
   where org_id = p_org_id and id = p_batch_id;

  update public.organisations
     set data_version = data_version + 1
   where id = p_org_id;

  insert into public.audit_log (
    org_id, actor_user_id, action, entity_type, entity_id, metadata
  )
  values (
    p_org_id,
    v_user_id,
    'import.committed',
    'import_batch',
    p_batch_id,
    jsonb_build_object(
      'entity_type', v_batch.entity_type,
      'applied_count', v_applied,
      'skipped_count', v_skipped,
      'estimated_allocations', v_estimated_allocations
    )
  );

  return jsonb_build_object(
    'batch_id', p_batch_id,
    'status', 'committed',
    'idempotent_replay', false,
    'applied_count', v_applied,
    'skipped_count', v_skipped,
    'estimated_allocations', v_estimated_allocations
  );
end;
$$;

revoke all on function public.commit_import_batch(uuid, uuid, text) from public;
grant execute on function public.commit_import_batch(uuid, uuid, text) to authenticated;
