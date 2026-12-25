-- Dueflow Phase 5A: pgTAP Schema, Integrity & RLS Test Suite
-- Requires a Supabase/PostgreSQL instance with pgTAP enabled and migrations applied.

begin;
select plan(49);

-- 1. Schema presence checks (all 18 tables + invoice_balances view)
select has_table('public', 'organisations', 'organisations table exists');
select has_table('public', 'memberships', 'memberships table exists');
select has_table('public', 'invitations', 'invitations table exists');
select has_table('public', 'customers', 'customers table exists');
select has_table('public', 'invoices', 'invoices table exists');
select has_table('public', 'payments', 'payments table exists');
select has_table('public', 'payment_allocations', 'payment_allocations table exists');
select has_table('public', 'adjustments', 'adjustments table exists');
select has_table('public', 'bills', 'bills table exists');
select has_table('public', 'expected_flows', 'expected_flows table exists');
select has_table('public', 'cash_balances', 'cash_balances table exists');
select has_table('public', 'promises', 'promises table exists');
select has_table('public', 'follow_ups', 'follow_ups table exists');
select has_table('public', 'import_batches', 'import_batches table exists');
select has_table('public', 'import_rows', 'import_rows table exists');
select has_table('public', 'forecast_runs', 'forecast_runs table exists');
select has_table('public', 'ai_usage', 'ai_usage table exists');
select has_table('public', 'audit_log', 'audit_log table exists');
select has_view('public', 'invoice_balances', 'invoice_balances view exists');

-- Seed two isolated organisations and four users in auth.users
insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'owner-a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'accounts-a@example.test'),
  ('33333333-3333-3333-3333-333333333333', 'viewer-a@example.test'),
  ('44444444-4444-4444-4444-444444444444', 'owner-b@example.test');

insert into public.organisations (id, name, slug)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Org Alpha', 'org-alpha'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Org Beta', 'org-beta');

insert into public.memberships (org_id, user_id, role)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'accounts'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '33333333-3333-3333-3333-333333333333', 'viewer'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '44444444-4444-4444-4444-444444444444', 'owner');

insert into public.customers (id, org_id, name)
values
  ('c1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Customer A1'),
  ('c2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Customer A2'),
  ('c3333333-3333-3333-3333-333333333333', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Customer B1');

insert into public.invoices (id, org_id, customer_id, invoice_number, issue_date, due_date, amount_paise)
values
  ('d1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'INV-A1', '2026-01-10', '2026-02-09', 10000),
  ('d2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'INV-A2', '2026-01-05', '2026-02-04', 10000);

insert into public.payments (id, org_id, customer_id, payment_date, amount_paise)
values
  ('e1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', '2026-01-20', 6000),
  ('e2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c2222222-2222-2222-2222-222222222222', '2026-01-20', 5000);

-- 2. Composite FK rejects cross-organisation customer reference
select throws_ok(
  $$
    insert into public.invoices (org_id, customer_id, invoice_number, issue_date, due_date, amount_paise)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c3333333-3333-3333-3333-333333333333', 'INV-XORG', '2026-01-01', '2026-01-31', 5000)
  $$,
  '23503',
  null,
  'composite FK blocks cross-tenant customer reference'
);

-- 3. Cross-customer allocation rejected by integrity trigger
select throws_ok(
  $$
    insert into public.payment_allocations (org_id, payment_id, invoice_id, amount_paise)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e2222222-2222-2222-2222-222222222222', 'd1111111-1111-1111-1111-111111111111', 1000)
  $$,
  null,
  null,
  'cross-customer allocation is rejected'
);

-- 4. Valid partial allocation & adjustment, plus derived balance view
insert into public.payment_allocations (org_id, payment_id, invoice_id, amount_paise)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111', 4000);

insert into public.adjustments (org_id, invoice_id, kind, amount_paise, effective_date, reason, created_by)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'd1111111-1111-1111-1111-111111111111', 'discount', 1000, '2026-01-21', 'Early discount', '11111111-1111-1111-1111-111111111111');

select is(
  (select outstanding_paise from public.invoice_balances where invoice_id = 'd1111111-1111-1111-1111-111111111111'),
  5000::bigint,
  'invoice_balances derives exact remaining balance after allocation and adjustment'
);

-- 5. Payment over-allocation rejected (4000 + 3000 > 6000)
select throws_ok(
  $$
    insert into public.payment_allocations (org_id, payment_id, invoice_id, amount_paise)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1111111-1111-1111-1111-111111111111', 'd2222222-2222-2222-2222-222222222222', 3000)
  $$,
  null,
  null,
  'over-allocating a payment beyond its amount_paise is rejected'
);

-- 6. Invoice UPDATE integrity (amount reduction, customer reassignment, issue_date move)
select throws_ok(
  $$
    update public.invoices
       set amount_paise = 4500
     where id = 'd1111111-1111-1111-1111-111111111111'
  $$,
  null,
  null,
  'cannot reduce invoice amount_paise below allocated plus adjusted total (5000)'
);

select throws_ok(
  $$
    update public.invoices
       set customer_id = 'c2222222-2222-2222-2222-222222222222'
     where id = 'd1111111-1111-1111-1111-111111111111'
  $$,
  null,
  null,
  'cannot reassign invoice customer_id when allocations exist'
);

select throws_ok(
  $$
    update public.invoices
       set issue_date = '2026-01-25'
     where id = 'd1111111-1111-1111-1111-111111111111'
  $$,
  null,
  null,
  'cannot move invoice issue_date past an allocated payment date'
);

-- 7. Payment UPDATE integrity (amount reduction, customer reassignment, payment_date move)
select throws_ok(
  $$
    update public.payments
       set amount_paise = 3500
     where id = 'e1111111-1111-1111-1111-111111111111'
  $$,
  null,
  null,
  'cannot reduce payment amount_paise below allocated total (4000)'
);

select throws_ok(
  $$
    update public.payments
       set customer_id = 'c2222222-2222-2222-2222-222222222222'
     where id = 'e1111111-1111-1111-1111-111111111111'
  $$,
  null,
  null,
  'cannot reassign payment customer_id when allocations exist'
);

select throws_ok(
  $$
    update public.payments
       set payment_date = '2026-01-05'
     where id = 'e1111111-1111-1111-1111-111111111111'
  $$,
  null,
  null,
  'cannot move payment_date before allocated invoice issue_date'
);

-- 8. Last-owner protection (delete, demotion, org reassignment)
select throws_ok(
  $$
    delete from public.memberships
     where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
       and user_id = '11111111-1111-1111-1111-111111111111'
  $$,
  null,
  null,
  'cannot delete last owner of an organisation'
);

select throws_ok(
  $$
    update public.memberships
       set role = 'accounts'
     where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
       and user_id = '11111111-1111-1111-1111-111111111111'
  $$,
  null,
  null,
  'cannot demote last owner of an organisation'
);

select throws_ok(
  $$
    update public.memberships
       set org_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
     where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
       and user_id = '11111111-1111-1111-1111-111111111111'
  $$,
  null,
  null,
  'cannot reassign last owner to another organisation'
);

-- 9. Invitation integrity constraints
select throws_ok(
  $$
    insert into public.invitations (org_id, email, role, invited_by, token_hash, expires_at)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'new@example.test', 'viewer', '11111111-1111-1111-1111-111111111111', '   ', now() + interval '1 day')
  $$,
  '23514',
  null,
  'empty or whitespace invitation token_hash is rejected'
);

select throws_ok(
  $$
    insert into public.invitations (org_id, email, role, invited_by, token_hash, expires_at)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'new@example.test', 'viewer', '11111111-1111-1111-1111-111111111111', 'valid-token-hash', now() - interval '1 hour')
  $$,
  '23514',
  null,
  'invitation expires_at <= created_at is rejected'
);

-- 10. RLS isolation, audit_log, invoice_balances, and create_organisation RPC
set local role authenticated;

-- Unauthenticated create_organisation rejected
select set_config('request.jwt.claims', '{}', true);
select throws_ok(
  $$
    select public.create_organisation('Unauth Org', 'unauth-org')
  $$,
  '42501',
  null,
  'unauthenticated call to create_organisation is rejected'
);

-- Org B owner cannot see Org A invoices
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
select is(
  (select count(*)::int from public.invoices where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0,
  'Org B user cannot read Org A invoices'
);

-- Viewer can read Org A customers & invoice_balances, cannot insert customer or audit_log
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select is(
  (select count(*)::int from public.customers where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  2,
  'viewer can read own organisation customers'
);

select is(
  (select outstanding_paise from public.invoice_balances where invoice_id = 'd1111111-1111-1111-1111-111111111111'),
  5000::bigint,
  'viewer can read derived balances via security_invoker invoice_balances view'
);

select throws_ok(
  $$
    insert into public.customers (org_id, name)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Blocked Viewer Customer')
  $$,
  '42501',
  null,
  'viewer cannot insert customer'
);

select throws_ok(
  $$
    insert into public.audit_log (org_id, actor_user_id, action, entity_type)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '33333333-3333-3333-3333-333333333333', 'fake.action', 'invoice')
  $$,
  '42501',
  null,
  'viewer cannot insert into audit_log'
);

-- Accounts can insert customer & own audit_log, cannot update org settings or spoof actor_user_id
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select lives_ok(
  $$
    insert into public.customers (org_id, name)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Accounts Created Customer')
  $$,
  'accounts role can create customer'
);

update public.organisations
   set name = 'Should Not Update'
 where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

select lives_ok(
  $$
    insert into public.audit_log (org_id, actor_user_id, action, entity_type)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'customer.created', 'customer')
  $$,
  'accounts role can append audit_log for self'
);

select throws_ok(
  $$
    insert into public.audit_log (org_id, actor_user_id, action, entity_type)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'spoofed.action', 'customer')
  $$,
  '42501',
  null,
  'accounts role cannot spoof actor_user_id in audit_log'
);

-- Owner cannot update or delete audit_log (0 rows affected / append-only)
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

with updated as (
  update public.audit_log set action = 'tampered' returning id
)
select is((select count(*)::int from updated), 0, 'owner cannot update audit_log');

with deleted as (
  delete from public.audit_log returning id
)
select is((select count(*)::int from deleted), 0, 'owner cannot delete audit_log');

-- Authenticated create_organisation succeeds, creates owner membership, and rejects duplicate slug
select lives_ok(
  $$
    select public.create_organisation('Gamma Works', 'gamma-works')
  $$,
  'authenticated user can create organisation via create_organisation RPC'
);

select is(
  (
    select count(*)::int
      from public.organisations o
      join public.memberships m on m.org_id = o.id
     where o.slug = 'gamma-works'
       and m.user_id = '11111111-1111-1111-1111-111111111111'
       and m.role = 'owner'
  ),
  1,
  'create_organisation creates initial owner membership visible to caller'
);

select throws_ok(
  $$
    select public.create_organisation('Gamma Duplicate', 'gamma-works')
  $$,
  '23505',
  null,
  'create_organisation enforces unique slug'
);

reset role;
select is(
  (select name from public.organisations where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  'Org Alpha',
  'accounts role did not update organisation settings'
);

select * from finish();
rollback;
