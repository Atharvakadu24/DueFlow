-- Dueflow Phase 2 Feature 1 (Batch 2): pgTAP Tests for Bank Reconciliation Schema, RLS & Atomic RPCs

begin;
select plan(30);

insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'owner-rec@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'viewer-rec@example.test'),
  ('33333333-3333-3333-3333-333333333333', 'other-rec@example.test'),
  ('44444444-4444-4444-4444-444444444444', 'accounts-rec@example.test');

insert into public.organisations (id, name, slug)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Rec Org A', 'rec-org-a'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Rec Org B', 'rec-org-b');

insert into public.memberships (org_id, user_id, role)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'viewer'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '44444444-4444-4444-4444-444444444444', 'accounts'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '33333333-3333-3333-3333-333333333333', 'owner');

-- Seed customers, invoices, and one existing unlinked payment for Org A
insert into public.customers (id, org_id, external_ref, name)
values
  ('c1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'CUST-R1', 'Apex Traders'),
  ('c2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'CUST-R2', 'Beta Foods');

insert into public.invoices (id, org_id, customer_id, invoice_number, issue_date, due_date, amount_paise, voided_at, void_reason)
values
  ('d4444444-4444-4444-8444-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'INV-R-VOID', '2026-12-01', '2026-12-10', 50000, now(), 'Voided test invoice');

insert into public.invoices (id, org_id, customer_id, invoice_number, issue_date, due_date, amount_paise)
values
  ('d1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'INV-R101', '2026-12-01', '2026-12-10', 100000),
  ('d2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'INV-R102', '2026-12-05', '2026-12-15', 150000),
  ('d3333333-3333-3333-3333-333333333333', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c2222222-2222-2222-2222-222222222222', 'INV-R201', '2026-12-20', '2026-12-30', 50000);

insert into public.payments (id, org_id, customer_id, amount_paise, payment_date, reference)
values
  ('e1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c2222222-2222-2222-2222-222222222222', 50000, '2026-12-21', 'UTR-EXIST-500');

set local role authenticated;

-- 1. Viewer cannot stage bank statement
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select throws_ok(
  $$
    select public.stage_bank_statement(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'f1111111-1111-1111-1111-111111111111',
      'stmt.csv',
      repeat('a', 64),
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/f1111111-1111-1111-1111-111111111111/stmt.csv',
      'csv',
      jsonb_build_array(
        jsonb_build_object(
          'row_number', 1,
          'txn_date', '2026-12-21',
          'description', 'NEFT APEX',
          'direction', 'credit',
          'amount_paise', 100000,
          'classification', 'customer_receipt_candidate',
          'txn_fingerprint', repeat('1', 64)
        )
      )
    )
  $$,
  '42501',
  null,
  'viewer cannot stage bank statement'
);

-- 2. Accounts role stages statement with 2 identical-looking legitimate transactions + debit + transfer + existing-payment match
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
select is(
  (public.stage_bank_statement(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'f1111111-1111-1111-1111-111111111111',
    'dec-statement.csv',
    repeat('a', 64),
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/f1111111-1111-1111-1111-111111111111/dec-statement.csv',
    'csv',
    jsonb_build_array(
      jsonb_build_object(
        'row_number', 1, 'txn_date', '2026-12-21', 'description', 'NEFT APEX TRADERS INV-R101',
        'reference', 'UTR-101', 'direction', 'credit', 'amount_paise', 100000,
        'classification', 'unclassified', 'txn_fingerprint', repeat('1', 64)
      ),
      jsonb_build_object(
        'row_number', 2, 'txn_date', '2026-12-21', 'description', 'NEFT APEX TRADERS INV-R101',
        'reference', 'UTR-101', 'direction', 'credit', 'amount_paise', 100000,
        'classification', 'unclassified', 'txn_fingerprint', repeat('1', 64)
      ),
      jsonb_build_object(
        'row_number', 3, 'txn_date', '2026-12-21', 'description', 'NEFT BETA FOODS',
        'reference', 'UTR-EXIST-500', 'direction', 'credit', 'amount_paise', 50000,
        'classification', 'customer_receipt_candidate', 'txn_fingerprint', repeat('2', 64)
      ),
      jsonb_build_object(
        'row_number', 4, 'txn_date', '2026-12-18', 'description', 'PRE-ISSUE CREDIT',
        'reference', 'UTR-EARLY', 'direction', 'credit', 'amount_paise', 50000,
        'classification', 'customer_receipt_candidate', 'txn_fingerprint', repeat('3', 64)
      ),
      jsonb_build_object(
        'row_number', 5, 'txn_date', '2026-12-22', 'description', 'RENT OUTFLOW',
        'reference', 'UTR-RENT', 'direction', 'debit', 'amount_paise', 30000,
        'classification', 'supplier_payment_candidate', 'txn_fingerprint', repeat('4', 64)
      ),
      jsonb_build_object(
        'row_number', 6, 'txn_date', '2026-12-22', 'description', 'SELF TRANSFER',
        'reference', 'UTR-SELF', 'direction', 'credit', 'amount_paise', 25000,
        'classification', 'transfer_or_internal', 'txn_fingerprint', repeat('5', 64)
      )
    )
  )->>'row_count')::integer,
  6,
  'accounts role stages 6 transactions including identical-looking legitimate rows'
);

-- 3. Same file hash rejected in same org
select throws_ok(
  $$
    select public.stage_bank_statement(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'f2222222-2222-2222-2222-222222222222',
      'dec-statement-dup.csv',
      repeat('a', 64),
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/f2222222-2222-2222-2222-222222222222/dec-statement-dup.csv',
      'csv',
      jsonb_build_array(
        jsonb_build_object(
          'row_number', 1, 'txn_date', '2026-12-21', 'description', 'DUP',
          'direction', 'credit', 'amount_paise', 1000,
          'classification', 'unclassified', 'txn_fingerprint', repeat('9', 64)
        )
      )
    )
  $$,
  '23505',
  null,
  'duplicate file_hash_sha256 rejected within same organisation'
);

-- 4. Second statement with matching fingerprint reports duplicate_fingerprint_count = 1
select is(
  (public.stage_bank_statement(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'f3333333-3333-3333-3333-333333333333',
    'dec-statement-part2.csv',
    repeat('b', 64),
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/f3333333-3333-3333-3333-333333333333/dec-statement-part2.csv',
    'csv',
    jsonb_build_array(
      jsonb_build_object(
        'row_number', 1, 'txn_date', '2026-12-21', 'description', 'NEFT APEX TRADERS INV-R101',
        'reference', 'UTR-101', 'direction', 'credit', 'amount_paise', 100000,
        'classification', 'unclassified', 'txn_fingerprint', repeat('1', 64)
      )
    )
  )->>'duplicate_fingerprint_count')::integer,
  1,
  'cross-statement matching fingerprint increments duplicate_fingerprint_count'
);

-- 5. Cross-organisation isolation: Org B owner cannot see Org A statements/transactions, can stage same file_hash_sha256 in Org B
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select is(
  (select count(*)::integer from public.bank_statements where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0,
  'cross-org user cannot select Org A bank statements'
);

select is(
  (public.stage_bank_statement(
    'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    'f4444444-4444-4444-4444-444444444444',
    'dec-statement.csv',
    repeat('a', 64),
    'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/f4444444-4444-4444-4444-444444444444/dec-statement.csv',
    'csv',
    jsonb_build_array(
      jsonb_build_object(
        'row_number', 1, 'txn_date', '2026-12-21', 'description', 'ORG B CREDIT',
        'direction', 'credit', 'amount_paise', 5000,
        'classification', 'unclassified', 'txn_fingerprint', repeat('1', 64)
      )
    )
  )->>'row_count')::integer,
  1,
  'same file_hash_sha256 is permitted in a different organisation'
);

-- 6. Cross-org user cannot confirm Org A transaction
select throws_ok(
  $$
    select public.confirm_bank_reconciliation(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      (select id from public.bank_transactions where statement_id = 'f1111111-1111-1111-1111-111111111111' and row_number = 1),
      'mark_ignored'
    )
  $$,
  '42501',
  null,
  'cross-org user cannot confirm Org A reconciliation'
);

-- Switch back to Org A accounts user for confirmation tests
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);

-- 7. Viewer cannot confirm reconciliation
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select throws_ok(
  $$
    select public.confirm_bank_reconciliation(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      (select id from public.bank_transactions where statement_id = 'f1111111-1111-1111-1111-111111111111' and row_number = 5),
      'mark_ignored'
    )
  $$,
  '42501',
  null,
  'viewer cannot confirm bank reconciliation'
);

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);

-- 8. Exact/explicit allocation (row 1 -> INV-R101) succeeds, bumps data_version, updates outstanding_paise
select is(
  (public.confirm_bank_reconciliation(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    (select id from public.bank_transactions where statement_id = 'f1111111-1111-1111-1111-111111111111' and row_number = 1),
    'record_payment_allocate',
    'c1111111-1111-1111-1111-111111111111',
    '[{"invoice_id":"d1111111-1111-1111-1111-111111111111","amount_paise":100000}]'::jsonb,
    null,
    'idem-row-1'
  )->>'allocated_paise')::bigint,
  100000::bigint,
  'record_payment_allocate creates payment and allocates 100000 paise'
);

select is(
  (select outstanding_paise from public.invoice_balances where invoice_id = 'd1111111-1111-1111-1111-111111111111'),
  0::bigint,
  'invoice balance becomes 0 after full allocation'
);

-- 9. Idempotent replay returns replayed=true without creating duplicate payment
select is(
  (public.confirm_bank_reconciliation(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    (select id from public.bank_transactions where statement_id = 'f1111111-1111-1111-1111-111111111111' and row_number = 1),
    'record_payment_allocate',
    'c1111111-1111-1111-1111-111111111111',
    '[{"invoice_id":"d1111111-1111-1111-1111-111111111111","amount_paise":100000}]'::jsonb,
    null,
    'idem-row-1'
  )->>'replayed')::boolean,
  true,
  'idempotent replay returns replayed=true'
);

-- 10. On-account FIFO allocation (row 2 -> Apex Traders, INV-R101 already paid so allocates to INV-R102)
select is(
  (public.confirm_bank_reconciliation(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    (select id from public.bank_transactions where statement_id = 'f1111111-1111-1111-1111-111111111111' and row_number = 2),
    'record_payment_on_account',
    'c1111111-1111-1111-1111-111111111111',
    '[]'::jsonb,
    null,
    'idem-row-2'
  )->>'allocated_paise')::bigint,
  100000::bigint,
  'record_payment_on_account allocates FIFO to INV-R102'
);

select is(
  (select outstanding_paise from public.invoice_balances where invoice_id = 'd2222222-2222-2222-2222-222222222222'),
  50000::bigint,
  'INV-R102 remaining balance is 50000 after partial FIFO allocation'
);

-- 11. Link existing payment (row 3 -> existing payment e111...) does not create new payment
select is(
  (public.confirm_bank_reconciliation(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    (select id from public.bank_transactions where statement_id = 'f1111111-1111-1111-1111-111111111111' and row_number = 3),
    'link_existing_payment',
    null,
    '[]'::jsonb,
    'e1111111-1111-1111-1111-111111111111',
    'idem-row-3'
  )->>'payment_id'),
  'e1111111-1111-1111-1111-111111111111',
  'link_existing_payment links existing payment without creating duplicate'
);

-- 12. Reject linking already-linked payment to another transaction
select throws_ok(
  $$
    select public.confirm_bank_reconciliation(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      (select id from public.bank_transactions where statement_id = 'f3333333-3333-3333-3333-333333333333' and row_number = 1),
      'link_existing_payment',
      null,
      '[]'::jsonb,
      'e1111111-1111-1111-1111-111111111111',
      'idem-dup-link'
    )
  $$,
  '23505',
  null,
  'cannot link an already-linked payment to a second bank transaction'
);

-- 13. Reject debit for customer payment action, and reject transfer_or_internal for customer payment action
select throws_ok(
  $$
    select public.confirm_bank_reconciliation(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      (select id from public.bank_transactions where statement_id = 'f1111111-1111-1111-1111-111111111111' and row_number = 5),
      'record_payment_on_account',
      'c1111111-1111-1111-1111-111111111111'
    )
  $$,
  '22023',
  null,
  'debit transaction cannot be reconciled as a customer payment'
);

select throws_ok(
  $$
    select public.confirm_bank_reconciliation(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      (select id from public.bank_transactions where statement_id = 'f1111111-1111-1111-1111-111111111111' and row_number = 6),
      'record_payment_on_account',
      'c1111111-1111-1111-1111-111111111111'
    )
  $$,
  '22023',
  null,
  'transfer_or_internal cannot be reconciled as a customer payment'
);

-- 14. Reject pre-issue-date allocation (row 4 dated 2026-12-18 vs INV-R201 issued 2026-12-20)
select throws_ok(
  $$
    select public.confirm_bank_reconciliation(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      (select id from public.bank_transactions where statement_id = 'f1111111-1111-1111-1111-111111111111' and row_number = 4),
      'record_payment_allocate',
      'c2222222-2222-2222-2222-222222222222',
      '[{"invoice_id":"d3333333-3333-3333-3333-333333333333","amount_paise":50000}]'::jsonb
    )
  $$,
  '22023',
  null,
  'rejects allocation when transaction date precedes invoice issue_date'
);

-- 15. Debit can be marked ignored
select is(
  (public.confirm_bank_reconciliation(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    (select id from public.bank_transactions where statement_id = 'f1111111-1111-1111-1111-111111111111' and row_number = 5),
    'mark_ignored'
  )->>'status'),
  'ignored',
  'debit transaction can be marked ignored'
);

-- 16. Verify data_version bumped and audit_log recorded
select ok(
  (select data_version from public.organisations where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') >= 3
  and exists (
    select 1 from public.audit_log
    where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
      and entity_type = 'bank_transaction'
      and action = 'confirm_bank_reconciliation'
  ),
  'organisations.data_version bumped and audit_log entries recorded'
);

-- 17. DELETE denied on bank_statements and bank_transactions
select throws_ok(
  $$ delete from public.bank_transactions where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' $$,
  '42501',
  null,
  'authenticated role cannot delete bank_transactions'
);

-- 18. Direct INSERT and UPDATE denied on bank_statements and bank_transactions (must use RPCs)
select throws_ok(
  $$
    insert into public.bank_statements (org_id, file_name, file_hash_sha256, storage_path, source_type, uploaded_by)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bypass.csv', repeat('c', 64), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/x/bypass.csv', 'csv', '44444444-4444-4444-4444-444444444444')
  $$,
  '42501',
  null,
  'authenticated role cannot directly insert into bank_statements'
);

select throws_ok(
  $$
    update public.bank_statements set status = 'completed' where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  $$,
  '42501',
  null,
  'authenticated role cannot directly update bank_statements'
);

select throws_ok(
  $$
    insert into public.bank_transactions (org_id, statement_id, row_number, txn_date, description, direction, amount_paise, classification, txn_fingerprint)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 99, '2026-12-22', 'BYPASS', 'credit', 1000, 'unclassified', repeat('f', 64))
  $$,
  '42501',
  null,
  'authenticated role cannot directly insert into bank_transactions'
);

select throws_ok(
  $$
    update public.bank_transactions set reconciliation_status = 'confirmed' where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  $$,
  '42501',
  null,
  'authenticated role cannot directly update bank_transactions'
);

-- 19. stage_bank_statement rejects pre-confirmed reconciliation_status
select throws_ok(
  $$
    select public.stage_bank_statement(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'f5555555-5555-5555-5555-555555555555',
      'bad-status.csv',
      repeat('d', 64),
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/f5555555-5555-5555-5555-555555555555/bad-status.csv',
      'csv',
      jsonb_build_array(
        jsonb_build_object(
          'row_number', 1, 'txn_date', '2026-12-22', 'description', 'BAD',
          'direction', 'credit', 'amount_paise', 1000,
          'classification', 'unclassified', 'reconciliation_status', 'confirmed',
          'txn_fingerprint', repeat('8', 64)
        )
      )
    )
  $$,
  '22023',
  null,
  'stage_bank_statement rejects pre-confirmed reconciliation_status'
);

-- 20. Cross-customer allocation rejected (row 1 of f333... is 100000; try allocating to Beta Foods INV-R201 under Apex Traders)
select throws_ok(
  $$
    select public.confirm_bank_reconciliation(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      (select id from public.bank_transactions where statement_id = 'f3333333-3333-3333-3333-333333333333' and row_number = 1),
      'record_payment_allocate',
      'c1111111-1111-1111-1111-111111111111',
      '[{"invoice_id":"d3333333-3333-3333-3333-333333333333","amount_paise":50000}]'::jsonb
    )
  $$,
  '22023',
  null,
  'rejects cross-customer invoice allocation'
);

-- 21. Over-allocation exceeding remaining invoice balance rejected (INV-R102 has 50000 remaining; try 60000)
select throws_ok(
  $$
    select public.confirm_bank_reconciliation(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      (select id from public.bank_transactions where statement_id = 'f3333333-3333-3333-3333-333333333333' and row_number = 1),
      'record_payment_allocate',
      'c1111111-1111-1111-1111-111111111111',
      '[{"invoice_id":"d2222222-2222-2222-2222-222222222222","amount_paise":60000}]'::jsonb
    )
  $$,
  '22023',
  null,
  'rejects allocation exceeding invoice outstanding balance'
);

-- 22. Voided invoice allocation rejected
select throws_ok(
  $$
    select public.confirm_bank_reconciliation(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      (select id from public.bank_transactions where statement_id = 'f3333333-3333-3333-3333-333333333333' and row_number = 1),
      'record_payment_allocate',
      'c1111111-1111-1111-1111-111111111111',
      '[{"invoice_id":"d4444444-4444-4444-8444-444444444444","amount_paise":50000}]'::jsonb
    )
  $$,
  '22023',
  null,
  'rejects allocation to a voided invoice'
);

-- 23. Failed confirmations rolled back without leaving orphan payments (seed + row 1 + row 2 = 3 payments)
select is(
  (select count(*)::integer from public.payments where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  3,
  'failed confirmations leave no orphan payment rows'
);

select * from finish();
rollback;
