-- Dueflow Phase 5C: pgTAP Tests for Transactional Imports, Hardening & Storage Isolation

begin;
select plan(17);

insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'owner-imp@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'viewer-imp@example.test'),
  ('33333333-3333-3333-3333-333333333333', 'other-org@example.test'),
  ('44444444-4444-4444-4444-444444444444', 'accounts-imp@example.test');

insert into public.organisations (id, name, slug)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Import Org', 'import-org'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Other Org', 'other-org');

insert into public.memberships (org_id, user_id, role)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'viewer'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '44444444-4444-4444-4444-444444444444', 'accounts'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '33333333-3333-3333-3333-333333333333', 'owner');

-- Seed one manually created customer (version = 1, import_batch_id = null)
insert into public.customers (id, org_id, external_ref, name)
values ('c1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'CUST-MANUAL', 'Manual V1 Name');

set local role authenticated;

-- 1. Viewer cannot commit import
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select throws_ok(
  $$
    select public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', gen_random_uuid(), 'k1')
  $$,
  '42501',
  null,
  'viewer cannot commit import batch'
);

-- 2. Viewer cannot upload into private imports bucket
select throws_ok(
  $$
    insert into storage.objects (bucket_id, name, owner)
    values ('imports', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/test/file.csv', '22222222-2222-2222-2222-222222222222')
  $$,
  '42501',
  null,
  'viewer cannot upload to private imports bucket'
);

-- 3. Cross-organisation user cannot commit import or upload to Import Org bucket path
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select throws_ok(
  $$
    select public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', gen_random_uuid(), 'k2')
  $$,
  '42501',
  null,
  'cross-organisation user cannot commit import batch'
);

select throws_ok(
  $$
    insert into storage.objects (bucket_id, name, owner)
    values ('imports', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/test/cross.csv', '33333333-3333-3333-3333-333333333333')
  $$,
  '42501',
  null,
  'cross-organisation user cannot upload to another org imports path'
);

-- 4. Accounts role can stage preview and commit customer batch; manually created version=1 customer is protected
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);

insert into public.import_batches (id, org_id, source_type, entity_type, status, created_by)
values ('f1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'csv', 'customers', 'pending', '44444444-4444-4444-4444-444444444444');

select public.stage_import_preview(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'f1111111-1111-1111-1111-111111111111',
  2,
  2,
  0,
  '[
    {"rowNumber": 2, "externalRef": "CUST-MANUAL", "name": "Overwritten Name", "creditTermsDays": 15},
    {"rowNumber": 3, "externalRef": "CUST-NEW", "name": "Apex Industries", "creditTermsDays": 30}
  ]'::jsonb
);

select is(
  (public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'idem-cust-1')->>'skipped_count')::int,
  1,
  'manually created version=1 customer is skipped without overwriting'
);

select is(
  (select name from public.customers where id = 'c1111111-1111-1111-1111-111111111111'),
  'Manual V1 Name',
  'manually created version=1 customer name remains intact'
);

select is(
  (select data_version from public.organisations where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  2,
  'organisation data_version increments atomically on commit'
);

select is(
  (select count(*)::int from public.audit_log where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and action = 'import.committed' and entity_id = 'f1111111-1111-1111-1111-111111111111'),
  1,
  'audit_log records import.committed entry'
);

-- 5. Idempotency replay with matching key vs mismatched key
select is(
  (public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'idem-cust-1')->>'idempotent_replay')::boolean,
  true,
  'repeated commit with same idempotency key is an idempotent replay'
);

select throws_ok(
  $$
    select public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f1111111-1111-1111-1111-111111111111', 'different-key')
  $$,
  '22023',
  null,
  'committed batch rejects replay with a mismatched idempotency key'
);

-- 6. Explicit invoice allocation (partial, is_estimated = false) & on-account FIFO allocation (is_estimated = true)
insert into public.invoices (id, org_id, customer_id, invoice_number, issue_date, due_date, amount_paise)
values
  ('d1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'INV-OLD', '2026-01-01', '2026-01-15', 5000),
  ('d2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'INV-NEW', '2026-01-10', '2026-02-10', 5000);

insert into public.import_batches (id, org_id, source_type, entity_type, status, created_by)
values ('f2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'csv', 'payments', 'validated', '44444444-4444-4444-4444-444444444444');

insert into public.import_rows (org_id, batch_id, row_number, raw_payload, status)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f2222222-2222-2222-2222-222222222222', 2, '{"customerRefOrName":"CUST-MANUAL","paymentDate":"2026-01-18","amountPaise":2000,"invoiceNumber":"INV-OLD","reference":"UTR-001"}'::jsonb, 'valid'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f2222222-2222-2222-2222-222222222222', 3, '{"customerRefOrName":"CUST-MANUAL","paymentDate":"2026-01-20","amountPaise":5000}'::jsonb, 'valid');

select is(
  (public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f2222222-2222-2222-2222-222222222222', 'idem-pay-1')->>'estimated_allocations')::int,
  2,
  'explicit partial allocation leaves remainder for on-account FIFO estimated allocations'
);

select is(
  (select count(*)::int from public.payment_allocations where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and is_estimated = false),
  1,
  'explicit invoice allocation is marked is_estimated = false'
);

-- 7. Cross-batch payment duplicate protection skips matching reference, while missing invoice rolls back
insert into public.import_batches (id, org_id, source_type, entity_type, status, created_by)
values ('f4444444-4444-4444-4444-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'csv', 'payments', 'validated', '44444444-4444-4444-4444-444444444444');

insert into public.import_rows (org_id, batch_id, row_number, raw_payload, status)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f4444444-4444-4444-4444-444444444444', 2, '{"customerRefOrName":"CUST-MANUAL","paymentDate":"2026-01-18","amountPaise":2000,"reference":"UTR-001"}'::jsonb, 'valid');

select is(
  (public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f4444444-4444-4444-4444-444444444444', 'idem-pay-dup')->>'skipped_count')::int,
  1,
  'cross-batch payment with matching reference is skipped'
);

insert into public.import_batches (id, org_id, source_type, entity_type, status, created_by)
values ('f5555555-5555-5555-5555-555555555555', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'csv', 'payments', 'validated', '44444444-4444-4444-4444-444444444444');

insert into public.import_rows (org_id, batch_id, row_number, raw_payload, status)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f5555555-5555-5555-5555-555555555555', 2, '{"customerRefOrName":"CUST-MANUAL","paymentDate":"2026-01-25","amountPaise":1000,"invoiceNumber":"INV-DOES-NOT-EXIST"}'::jsonb, 'valid');

select throws_ok(
  $$
    select public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f5555555-5555-5555-5555-555555555555', 'idem-pay-bad')
  $$,
  null,
  null,
  'payment referencing missing invoice rolls back the entire batch'
);

-- 8. Bills import and duplicate external_ref skip
insert into public.import_batches (id, org_id, source_type, entity_type, status, created_by)
values ('f6666666-6666-6666-6666-666666666666', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'csv', 'bills', 'validated', '44444444-4444-4444-4444-444444444444');

insert into public.import_rows (org_id, batch_id, row_number, raw_payload, status)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f6666666-6666-6666-6666-666666666666', 2, '{"externalRef":"BILL-101","vendorName":"Steel Supply","dueDate":"2026-02-28","amountPaise":15000}'::jsonb, 'valid');

select is(
  (public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f6666666-6666-6666-6666-666666666666', 'idem-bill-1')->>'applied_count')::int,
  1,
  'bills import inserts valid bill row'
);

insert into public.import_batches (id, org_id, source_type, entity_type, status, created_by)
values ('f7777777-7777-7777-7777-777777777777', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'csv', 'bills', 'validated', '44444444-4444-4444-4444-444444444444');

insert into public.import_rows (org_id, batch_id, row_number, raw_payload, status)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f7777777-7777-7777-7777-777777777777', 2, '{"externalRef":"BILL-101","vendorName":"Steel Supply","dueDate":"2026-02-28","amountPaise":15000}'::jsonb, 'valid');

select is(
  (public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f7777777-7777-7777-7777-777777777777', 'idem-bill-2')->>'skipped_count')::int,
  1,
  'duplicate bill external_ref is skipped across batches'
);

-- 9. Atomic rollback when an invoice row references a missing customer
insert into public.import_batches (id, org_id, source_type, entity_type, status, created_by)
values ('f3333333-3333-3333-3333-333333333333', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'csv', 'invoices', 'validated', '44444444-4444-4444-4444-444444444444');

insert into public.import_rows (org_id, batch_id, row_number, raw_payload, status)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f3333333-3333-3333-3333-333333333333', 2, '{"customerRefOrName":"MISSING-CUST","invoiceNumber":"INV-BAD","issueDate":"2026-01-01","dueDate":"2026-01-31","amountPaise":1000}'::jsonb, 'valid');

select throws_ok(
  $$
    select public.commit_import_batch('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f3333333-3333-3333-3333-333333333333', 'idem-bad-1')
  $$,
  null,
  null,
  'missing customer rolls back the entire import batch'
);

select * from finish();
rollback;
