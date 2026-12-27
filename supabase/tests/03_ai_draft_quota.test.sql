-- Dueflow: pgTAP Tests for Atomic AI Draft Quota Reservation & Finalization

begin;
select plan(15);

insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'accounts-ai@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'viewer-ai@example.test'),
  ('33333333-3333-3333-3333-333333333333', 'other-ai@example.test'),
  ('44444444-4444-4444-4444-444444444444', 'owner-ai@example.test');

insert into public.organisations (id, name, slug)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'AI Quota Org', 'ai-quota-org'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Other AI Org', 'other-ai-org');

insert into public.memberships (org_id, user_id, role)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'accounts'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'viewer'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '44444444-4444-4444-4444-444444444444', 'owner'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '33333333-3333-3333-3333-333333333333', 'owner');

set local role authenticated;

-- 1. Viewer cannot reserve AI draft quota
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select throws_ok(
  $$
    select public.reserve_ai_draft_quota('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'chase_message_draft', 2)
  $$,
  '42501',
  null,
  'viewer cannot reserve AI draft quota'
);

-- 2. Cross-org user cannot reserve AI draft quota
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select throws_ok(
  $$
    select public.reserve_ai_draft_quota('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'chase_message_draft', 2)
  $$,
  '42501',
  null,
  'cross-organisation user cannot reserve AI draft quota'
);

-- 3-5. Hard limit bounds (1..50) enforced in PostgreSQL
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
select throws_ok(
  $$
    select public.reserve_ai_draft_quota('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'chase_message_draft', 51)
  $$,
  '22023',
  null,
  'p_daily_limit > 50 is rejected'
);

select throws_ok(
  $$
    select public.reserve_ai_draft_quota('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'chase_message_draft', 0)
  $$,
  '22023',
  null,
  'p_daily_limit = 0 is rejected'
);

select throws_ok(
  $$
    select public.reserve_ai_draft_quota('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'chase_message_draft', -5)
  $$,
  '22023',
  null,
  'negative p_daily_limit is rejected'
);

-- 6. Owner can reserve and finalize AI draft quota
select lives_ok(
  $$
    select public.finalize_ai_draft_usage(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      public.reserve_ai_draft_quota('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'chase_message_draft', 50),
      'gpt-4o-mini',
      100,
      40
    )
  $$,
  'owner can reserve and finalize AI draft quota'
);

-- 7. Accounts user can reserve and finalize fallback draft usage
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select public.finalize_ai_draft_usage(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  public.reserve_ai_draft_quota('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'chase_message_draft', 50),
  'deterministic-template',
  0,
  0
);

select is(
  (select count(*)::int from public.ai_usage where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and model = 'deterministic-template'),
  1,
  'accounts user reserved and finalized fallback draft usage'
);

-- 8. Re-finalization of an already finalized row is rejected
select throws_ok(
  $$
    select public.finalize_ai_draft_usage(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      (select id from public.ai_usage where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and model = 'deterministic-template' limit 1),
      'gpt-4o-mini',
      999,
      999
    )
  $$,
  'P0002',
  null,
  'already finalized usage row cannot be re-finalized'
);

-- 9-13. Create a pending reservation as accounts, then test cross-user, cross-org, negative tokens, and non-existent ID
insert into public.ai_usage (id, org_id, user_id, feature, model, input_tokens, output_tokens)
values ('e1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'chase_message_draft', 'pending-reservation', 0, 0);

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
select throws_ok(
  $$
    select public.finalize_ai_draft_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1111111-1111-1111-1111-111111111111', 'gpt-4o-mini', 10, 10)
  $$,
  'P0002',
  null,
  'another user in same org cannot finalize caller pending reservation'
);

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select throws_ok(
  $$
    select public.finalize_ai_draft_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1111111-1111-1111-1111-111111111111', 'gpt-4o-mini', 10, 10)
  $$,
  '42501',
  null,
  'cross-organisation user cannot finalize pending reservation'
);

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select throws_ok(
  $$
    select public.finalize_ai_draft_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1111111-1111-1111-1111-111111111111', 'gpt-4o-mini', -1, 10)
  $$,
  '22023',
  null,
  'negative input_tokens is rejected'
);

select throws_ok(
  $$
    select public.finalize_ai_draft_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1111111-1111-1111-1111-111111111111', 'gpt-4o-mini', 10, -1)
  $$,
  '22023',
  null,
  'negative output_tokens is rejected'
);

select throws_ok(
  $$
    select public.finalize_ai_draft_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', gen_random_uuid(), 'gpt-4o-mini', 10, 10)
  $$,
  'P0002',
  null,
  'non-existent usage ID is rejected'
);

-- 14. Rolling 24h quota boundary: org already has 3 rows, so reserving with limit = 3 is rejected
select throws_ok(
  $$
    select public.reserve_ai_draft_quota('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'chase_message_draft', 3)
  $$,
  'P0001',
  null,
  'quota reservation rejects requests once 24h limit is reached'
);

-- 15. External token telemetry remains distinct from 0-token fallback rows
select is(
  (select sum(input_tokens)::int from public.ai_usage where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  100,
  'external AI token telemetry is tracked separately from 0-token fallback drafts'
);

select * from finish();
rollback;
