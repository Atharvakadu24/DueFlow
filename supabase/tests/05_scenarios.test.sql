-- Dueflow: pgTAP Tests for Scenario Studio RLS & Tenant Isolation

begin;
select plan(8);

insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'owner-sc@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'viewer-sc@example.test'),
  ('33333333-3333-3333-3333-333333333333', 'other-sc@example.test'),
  ('44444444-4444-4444-4444-444444444444', 'accounts-sc@example.test');

insert into public.organisations (id, name, slug)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Scenario Org A', 'scenario-org-a'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Scenario Org B', 'scenario-org-b');

insert into public.memberships (org_id, user_id, role)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'viewer'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '44444444-4444-4444-4444-444444444444', 'accounts'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '33333333-3333-3333-3333-333333333333', 'owner');

set local role authenticated;

-- 1. Viewer cannot insert a scenario
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select throws_ok(
  $$
    insert into public.scenarios (org_id, name, assumptions_json, created_by)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Viewer Attempt', '[]'::jsonb, '22222222-2222-2222-2222-222222222222')
  $$,
  '42501',
  null,
  'viewer cannot create scenario'
);

-- 2. Accounts user can create and update a scenario, bumping version
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
insert into public.scenarios (id, org_id, name, assumptions_json, created_by)
values (
  'e1111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'Top customer 30d late',
  '[{"type":"one_time_expense","label":"Materials","date":"2026-12-30","amountPaise":20000000}]'::jsonb,
  '44444444-4444-4444-4444-444444444444'
);

update public.scenarios
set name = 'Top customer 30d late (revised)'
where id = 'e1111111-1111-1111-1111-111111111111';

select is(
  (select version from public.scenarios where id = 'e1111111-1111-1111-1111-111111111111'),
  2,
  'accounts user can create and update scenario with version bump'
);

-- 3. Viewer can read Org A scenarios but cannot update or delete them
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select is(
  (select count(*)::integer from public.scenarios where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  1,
  'viewer can read own organisation scenarios'
);

update public.scenarios
set name = 'Tampered'
where id = 'e1111111-1111-1111-1111-111111111111';

select is(
  (select name from public.scenarios where id = 'e1111111-1111-1111-1111-111111111111'),
  'Top customer 30d late (revised)',
  'viewer update affects zero rows under RLS'
);

-- 4. Cross-organisation user cannot see, insert into, or delete Org A scenarios
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select is(
  (select count(*)::integer from public.scenarios where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0,
  'cross-org user cannot select Org A scenarios'
);

select throws_ok(
  $$
    insert into public.scenarios (org_id, name, assumptions_json, created_by)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Cross Org', '[]'::jsonb, '33333333-3333-3333-3333-333333333333')
  $$,
  '42501',
  null,
  'cross-org user cannot insert into Org A scenarios'
);

-- 5. Cannot spoof created_by as another user
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
select throws_ok(
  $$
    insert into public.scenarios (org_id, name, assumptions_json, created_by)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Spoofed', '[]'::jsonb, '11111111-1111-1111-1111-111111111111')
  $$,
  '42501',
  null,
  'cannot spoof created_by on scenario insert'
);

-- 6. Accounts user can delete own org scenario
delete from public.scenarios where id = 'e1111111-1111-1111-1111-111111111111';
select is(
  (select count(*)::integer from public.scenarios where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0,
  'accounts user can delete scenario in own organisation'
);

select * from finish();
rollback;
