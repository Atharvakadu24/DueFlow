-- Dueflow Phase 2 Feature 1 (Batch 2 Hotfix 2): Align audit_log column in reconcile RPCs
-- Fixes runtime schema mismatch in 202612290001_bank_reconciliation.sql and 202612290002_fix_confirm_bank_reconciliation_schema.sql:
-- public.audit_log uses `metadata`, not `after_json`.
-- Preserves all 202612290002 fixes (payments without `method`, invoices.voided_at, invoice_balances.invoice_id).

create or replace function public.stage_bank_statement(
  p_org_id uuid,
  p_statement_id uuid,
  p_file_name text,
  p_file_hash_sha256 text,
  p_storage_path text,
  p_source_type text,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid;
  v_row_count integer;
  v_dup_fingerprint_count integer := 0;
  v_row jsonb;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if public.current_user_org_role(p_org_id) not in ('owner', 'accounts') then
    raise exception 'Insufficient permissions to stage bank statement' using errcode = '42501';
  end if;

  perform 1
  from public.organisations o
  where o.id = p_org_id
  for update;

  if not found then
    raise exception 'Organisation not found' using errcode = '22023';
  end if;

  if p_statement_id is null then
    raise exception 'Statement ID is required' using errcode = '22023';
  end if;

  if p_source_type not in ('csv', 'xlsx') then
    raise exception 'Unsupported bank statement source type' using errcode = '22023';
  end if;

  if p_file_hash_sha256 is null or p_file_hash_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid statement SHA-256 hash' using errcode = '22023';
  end if;

  if p_storage_path is null or p_storage_path not like (p_org_id::text || '/' || p_statement_id::text || '/%') then
    raise exception 'Invalid organisation-scoped storage path' using errcode = '22023';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Statement rows must be a JSON array' using errcode = '22023';
  end if;

  v_row_count := jsonb_array_length(p_rows);
  if v_row_count < 1 or v_row_count > 10000 then
    raise exception 'Statement row count must be between 1 and 10000' using errcode = '22023';
  end if;

  insert into public.bank_statements (
    id,
    org_id,
    file_name,
    file_hash_sha256,
    storage_path,
    source_type,
    status,
    row_count,
    uploaded_by
  )
  values (
    p_statement_id,
    p_org_id,
    btrim(p_file_name),
    p_file_hash_sha256,
    p_storage_path,
    p_source_type,
    'staged',
    v_row_count,
    v_user_id
  );

  for v_row in
    select value from jsonb_array_elements(p_rows)
  loop
    if coalesce(nullif(v_row->>'reconciliation_status', ''), 'unmatched') not in ('unmatched', 'suggested') then
      raise exception 'Staged bank transactions must start as unmatched or suggested' using errcode = '22023';
    end if;

    if exists (
      select 1
      from public.bank_transactions bt
      where bt.org_id = p_org_id
        and bt.txn_fingerprint = (v_row->>'txn_fingerprint')
    ) then
      v_dup_fingerprint_count := v_dup_fingerprint_count + 1;
    end if;

    insert into public.bank_transactions (
      org_id,
      statement_id,
      row_number,
      txn_date,
      description,
      reference,
      direction,
      amount_paise,
      balance_paise,
      classification,
      txn_fingerprint,
      reconciliation_status,
      matched_customer_id,
      matched_payment_id,
      matched_bill_id,
      matched_invoice_ids,
      match_confidence,
      match_reasons
    )
    values (
      p_org_id,
      p_statement_id,
      (v_row->>'row_number')::integer,
      (v_row->>'txn_date')::date,
      v_row->>'description',
      nullif(btrim(coalesce(v_row->>'reference', '')), ''),
      v_row->>'direction',
      (v_row->>'amount_paise')::bigint,
      case when v_row ? 'balance_paise' and v_row->>'balance_paise' is not null then (v_row->>'balance_paise')::bigint else null end,
      v_row->>'classification',
      v_row->>'txn_fingerprint',
      coalesce(nullif(v_row->>'reconciliation_status', ''), 'unmatched'),
      case when v_row ? 'matched_customer_id' and nullif(v_row->>'matched_customer_id', '') is not null then (v_row->>'matched_customer_id')::uuid else null end,
      case when v_row ? 'matched_payment_id' and nullif(v_row->>'matched_payment_id', '') is not null then (v_row->>'matched_payment_id')::uuid else null end,
      case when v_row ? 'matched_bill_id' and nullif(v_row->>'matched_bill_id', '') is not null then (v_row->>'matched_bill_id')::uuid else null end,
      coalesce(v_row->'matched_invoice_ids', '[]'::jsonb),
      nullif(v_row->>'match_confidence', ''),
      coalesce(v_row->'match_reasons', '[]'::jsonb)
    );
  end loop;

  insert into public.audit_log (org_id, actor_user_id, entity_type, entity_id, action, metadata)
  values (
    p_org_id,
    v_user_id,
    'bank_statement',
    p_statement_id,
    'stage_bank_statement',
    jsonb_build_object(
      'file_name', btrim(p_file_name),
      'source_type', p_source_type,
      'row_count', v_row_count,
      'duplicate_fingerprint_count', v_dup_fingerprint_count
    )
  );

  return jsonb_build_object(
    'statement_id', p_statement_id,
    'row_count', v_row_count,
    'duplicate_fingerprint_count', v_dup_fingerprint_count
  );
end;
$$;

revoke all on function public.stage_bank_statement(uuid, uuid, text, text, text, text, jsonb) from public;
grant execute on function public.stage_bank_statement(uuid, uuid, text, text, text, text, jsonb) to authenticated;

create or replace function public.confirm_bank_reconciliation(
  p_org_id uuid,
  p_transaction_id uuid,
  p_action text,
  p_customer_id uuid default null,
  p_allocations jsonb default '[]'::jsonb,
  p_existing_payment_id uuid default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid;
  v_idempotency_key text;
  v_existing_txn public.bank_transactions%rowtype;
  v_txn public.bank_transactions%rowtype;
  v_payment_id uuid;
  v_existing_payment public.payments%rowtype;
  v_alloc_item jsonb;
  v_invoice_id uuid;
  v_alloc_amount bigint;
  v_total_alloc_paise bigint := 0;
  v_remaining_paise bigint := 0;
  v_outstanding_paise bigint := 0;
  v_inv_rec record;
  v_allocated_invoice_ids jsonb := '[]'::jsonb;
  v_seen_invoice_ids uuid[] := '{}'::uuid[];
  v_payment_ref text;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if public.current_user_org_role(p_org_id) not in ('owner', 'accounts') then
    raise exception 'Insufficient permissions to confirm bank reconciliation' using errcode = '42501';
  end if;

  if p_action not in (
    'record_payment_allocate',
    'record_payment_on_account',
    'link_existing_payment',
    'mark_ignored'
  ) then
    raise exception 'Invalid reconciliation action: %', p_action using errcode = '22023';
  end if;

  perform 1
  from public.organisations o
  where o.id = p_org_id
  for update;

  if not found then
    raise exception 'Organisation not found' using errcode = '22023';
  end if;

  v_idempotency_key := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  if v_idempotency_key is not null then
    select *
    into v_existing_txn
    from public.bank_transactions bt
    where bt.org_id = p_org_id
      and bt.idempotency_key = v_idempotency_key
    for update;

    if found then
      if v_existing_txn.id <> p_transaction_id then
        raise exception 'Idempotency key already used for another bank transaction' using errcode = '23505';
      end if;

      return jsonb_build_object(
        'status', v_existing_txn.reconciliation_status,
        'replayed', true,
        'transaction_id', v_existing_txn.id,
        'payment_id', v_existing_txn.matched_payment_id,
        'action_taken', v_existing_txn.action_taken,
        'matched_invoice_ids', v_existing_txn.matched_invoice_ids
      );
    end if;
  end if;

  select *
  into v_txn
  from public.bank_transactions bt
  where bt.org_id = p_org_id
    and bt.id = p_transaction_id
  for update;

  if not found then
    raise exception 'Bank transaction not found in organisation' using errcode = '22023';
  end if;

  if v_txn.reconciliation_status not in ('unmatched', 'suggested') then
    raise exception 'Bank transaction is already finalized (%).', v_txn.reconciliation_status using errcode = '22023';
  end if;

  if p_action = 'mark_ignored' then
    update public.bank_transactions
    set reconciliation_status = 'ignored',
        action_taken = 'mark_ignored',
        confirmed_by = v_user_id,
        confirmed_at = now(),
        idempotency_key = v_idempotency_key
    where org_id = p_org_id
      and id = p_transaction_id;

    insert into public.audit_log (org_id, actor_user_id, entity_type, entity_id, action, metadata)
    values (
      p_org_id,
      v_user_id,
      'bank_transaction',
      p_transaction_id,
      'confirm_bank_reconciliation',
      jsonb_build_object(
        'action_taken', 'mark_ignored',
        'direction', v_txn.direction,
        'amount_paise', v_txn.amount_paise
      )
    );

    return jsonb_build_object(
      'status', 'ignored',
      'replayed', false,
      'transaction_id', p_transaction_id,
      'payment_id', null,
      'action_taken', 'mark_ignored',
      'matched_invoice_ids', '[]'::jsonb
    );
  end if;

  -- All payment-recording / payment-linking actions require a non-transfer credit
  if v_txn.direction <> 'credit' then
    raise exception 'Only incoming credit transactions can be reconciled as customer payments' using errcode = '22023';
  end if;

  if v_txn.classification not in ('customer_receipt_candidate', 'unclassified') then
    raise exception 'Transaction classification (%) cannot be reconciled as a customer payment', v_txn.classification using errcode = '22023';
  end if;

  v_payment_ref := coalesce(nullif(btrim(v_txn.reference), ''), left(btrim(v_txn.description), 120));

  if p_action = 'link_existing_payment' then
    if p_existing_payment_id is null then
      raise exception 'Existing payment ID is required' using errcode = '22023';
    end if;

    select *
    into v_existing_payment
    from public.payments p
    where p.org_id = p_org_id
      and p.id = p_existing_payment_id
    for update;

    if not found then
      raise exception 'Existing payment not found in organisation' using errcode = '22023';
    end if;

    if v_existing_payment.amount_paise <> v_txn.amount_paise then
      raise exception 'Existing payment amount does not match bank transaction amount' using errcode = '22023';
    end if;

    if exists (
      select 1
      from public.bank_transactions bt
      where bt.org_id = p_org_id
        and bt.matched_payment_id = p_existing_payment_id
        and bt.id <> p_transaction_id
    ) then
      raise exception 'Existing payment is already linked to another bank transaction' using errcode = '23505';
    end if;

    select coalesce(jsonb_agg(pa.invoice_id order by pa.invoice_id), '[]'::jsonb)
    into v_allocated_invoice_ids
    from public.payment_allocations pa
    where pa.org_id = p_org_id
      and pa.payment_id = p_existing_payment_id;

    update public.bank_transactions
    set reconciliation_status = 'confirmed',
        action_taken = 'link_existing_payment',
        matched_customer_id = v_existing_payment.customer_id,
        matched_payment_id = p_existing_payment_id,
        matched_invoice_ids = v_allocated_invoice_ids,
        confirmed_by = v_user_id,
        confirmed_at = now(),
        idempotency_key = v_idempotency_key
    where org_id = p_org_id
      and id = p_transaction_id;

    insert into public.audit_log (org_id, actor_user_id, entity_type, entity_id, action, metadata)
    values (
      p_org_id,
      v_user_id,
      'bank_transaction',
      p_transaction_id,
      'confirm_bank_reconciliation',
      jsonb_build_object(
        'action_taken', 'link_existing_payment',
        'payment_id', p_existing_payment_id,
        'customer_id', v_existing_payment.customer_id,
        'amount_paise', v_txn.amount_paise
      )
    );

    return jsonb_build_object(
      'status', 'confirmed',
      'replayed', false,
      'transaction_id', p_transaction_id,
      'payment_id', p_existing_payment_id,
      'action_taken', 'link_existing_payment',
      'matched_invoice_ids', v_allocated_invoice_ids
    );
  end if;

  -- Both record_payment_allocate and record_payment_on_account require a valid customer in p_org_id
  if p_customer_id is null then
    raise exception 'Customer ID is required' using errcode = '22023';
  end if;

  perform 1
  from public.customers c
  where c.org_id = p_org_id
    and c.id = p_customer_id
  for update;

  if not found then
    raise exception 'Customer not found in organisation' using errcode = '22023';
  end if;

  insert into public.payments (
    org_id,
    customer_id,
    amount_paise,
    payment_date,
    reference
  )
  values (
    p_org_id,
    p_customer_id,
    v_txn.amount_paise,
    v_txn.txn_date,
    v_payment_ref
  )
  returning id into v_payment_id;

  if p_action = 'record_payment_allocate' then
    if p_allocations is null or jsonb_typeof(p_allocations) <> 'array' or jsonb_array_length(p_allocations) = 0 then
      raise exception 'Explicit invoice allocations are required for record_payment_allocate' using errcode = '22023';
    end if;

    for v_alloc_item in
      select value
      from jsonb_array_elements(p_allocations) as t(value)
      order by (value->>'invoice_id')::uuid
    loop
      v_invoice_id := (v_alloc_item->>'invoice_id')::uuid;
      v_alloc_amount := (v_alloc_item->>'amount_paise')::bigint;

      if v_invoice_id is null or v_alloc_amount is null or v_alloc_amount <= 0 then
        raise exception 'Invalid allocation entry' using errcode = '22023';
      end if;

      if v_invoice_id = any(v_seen_invoice_ids) then
        raise exception 'Duplicate invoice in allocations' using errcode = '22023';
      end if;
      v_seen_invoice_ids := array_append(v_seen_invoice_ids, v_invoice_id);

      select i.id, i.customer_id, i.issue_date, i.voided_at
      into v_inv_rec
      from public.invoices i
      where i.org_id = p_org_id
        and i.id = v_invoice_id
      for update;

      if not found then
        raise exception 'Invoice % not found in organisation', v_invoice_id using errcode = '22023';
      end if;

      if v_inv_rec.customer_id <> p_customer_id then
        raise exception 'Invoice % does not belong to selected customer', v_invoice_id using errcode = '22023';
      end if;

      if v_inv_rec.voided_at is not null then
        raise exception 'Invoice % is voided and cannot receive allocations', v_invoice_id using errcode = '22023';
      end if;

      if v_inv_rec.issue_date > v_txn.txn_date then
        raise exception 'Transaction date % precedes invoice % issue date %', v_txn.txn_date, v_invoice_id, v_inv_rec.issue_date using errcode = '22023';
      end if;

      select ib.outstanding_paise
      into v_outstanding_paise
      from public.invoice_balances ib
      where ib.org_id = p_org_id
        and ib.invoice_id = v_invoice_id;

      if coalesce(v_outstanding_paise, 0) <= 0 then
        raise exception 'Invoice % is already settled or has no outstanding balance', v_invoice_id using errcode = '22023';
      end if;

      if v_alloc_amount > v_outstanding_paise then
        raise exception 'Allocation % exceeds invoice % outstanding balance %', v_alloc_amount, v_invoice_id, v_outstanding_paise using errcode = '22023';
      end if;

      v_total_alloc_paise := v_total_alloc_paise + v_alloc_amount;
      if v_total_alloc_paise > v_txn.amount_paise then
        raise exception 'Total allocations exceed bank transaction amount' using errcode = '22023';
      end if;

      insert into public.payment_allocations (
        org_id,
        payment_id,
        invoice_id,
        amount_paise,
        is_estimated
      )
      values (
        p_org_id,
        v_payment_id,
        v_invoice_id,
        v_alloc_amount,
        false
      );

      v_allocated_invoice_ids := v_allocated_invoice_ids || jsonb_build_array(v_invoice_id);
    end loop;
  else
    -- record_payment_on_account: deterministic FIFO allocation across eligible open invoices
    v_remaining_paise := v_txn.amount_paise;
    for v_inv_rec in
      select i.id
      from public.invoices i
      where i.org_id = p_org_id
        and i.customer_id = p_customer_id
        and i.voided_at is null
        and i.issue_date <= v_txn.txn_date
      order by i.due_date asc, i.issue_date asc, i.id asc
      for update
    loop
      exit when v_remaining_paise <= 0;

      select ib.outstanding_paise
      into v_outstanding_paise
      from public.invoice_balances ib
      where ib.org_id = p_org_id
        and ib.invoice_id = v_inv_rec.id;

      if coalesce(v_outstanding_paise, 0) <= 0 then
        continue;
      end if;

      v_alloc_amount := least(v_remaining_paise, v_outstanding_paise);
      insert into public.payment_allocations (
        org_id,
        payment_id,
        invoice_id,
        amount_paise,
        is_estimated
      )
      values (
        p_org_id,
        v_payment_id,
        v_inv_rec.id,
        v_alloc_amount,
        true
      );

      v_remaining_paise := v_remaining_paise - v_alloc_amount;
      v_total_alloc_paise := v_total_alloc_paise + v_alloc_amount;
      v_allocated_invoice_ids := v_allocated_invoice_ids || jsonb_build_array(v_inv_rec.id);
    end loop;
  end if;

  update public.bank_transactions
  set reconciliation_status = 'confirmed',
      action_taken = p_action,
      matched_customer_id = p_customer_id,
      matched_payment_id = v_payment_id,
      matched_invoice_ids = v_allocated_invoice_ids,
      confirmed_by = v_user_id,
      confirmed_at = now(),
      idempotency_key = v_idempotency_key
  where org_id = p_org_id
    and id = p_transaction_id;

  update public.organisations
  set data_version = data_version + 1
  where id = p_org_id;

  insert into public.audit_log (org_id, actor_user_id, entity_type, entity_id, action, metadata)
  values (
    p_org_id,
    v_user_id,
    'bank_transaction',
    p_transaction_id,
    'confirm_bank_reconciliation',
    jsonb_build_object(
      'action_taken', p_action,
      'payment_id', v_payment_id,
      'customer_id', p_customer_id,
      'amount_paise', v_txn.amount_paise,
      'allocated_paise', v_total_alloc_paise,
      'unallocated_paise', v_txn.amount_paise - v_total_alloc_paise,
      'matched_invoice_ids', v_allocated_invoice_ids
    )
  );

  return jsonb_build_object(
    'status', 'confirmed',
    'replayed', false,
    'transaction_id', p_transaction_id,
    'payment_id', v_payment_id,
    'action_taken', p_action,
    'allocated_paise', v_total_alloc_paise,
    'unallocated_paise', v_txn.amount_paise - v_total_alloc_paise,
    'matched_invoice_ids', v_allocated_invoice_ids
  );
end;
$$;

revoke all on function public.confirm_bank_reconciliation(uuid, uuid, text, uuid, jsonb, uuid, text) from public;
grant execute on function public.confirm_bank_reconciliation(uuid, uuid, text, uuid, jsonb, uuid, text) to authenticated;
