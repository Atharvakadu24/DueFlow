-- Dueflow: Atomic Per-Organisation AI Draft Quota Reservation & Telemetry Finalization

create or replace function public.reserve_ai_draft_quota(
  p_org_id uuid,
  p_feature text default 'chase_message_draft',
  p_daily_limit integer default 50
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid;
  v_role public.org_role;
  v_recent_count integer;
  v_usage_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_role := public.current_user_org_role(p_org_id);
  if v_role is null or v_role not in ('owner', 'accounts') then
    raise exception 'Insufficient permissions to draft messages for organisation %', p_org_id
      using errcode = '42501';
  end if;

  if p_feature is null or char_length(trim(p_feature)) = 0 then
    raise exception 'Feature name is required' using errcode = '22023';
  end if;

  if p_daily_limit is null or p_daily_limit < 1 or p_daily_limit > 50 then
    raise exception 'Daily limit must be between 1 and 50' using errcode = '22023';
  end if;

  -- Lock parent organisation row to serialize concurrent quota checks for this org.
  perform 1
    from public.organisations
   where id = p_org_id
     for update;

  if not found then
    raise exception 'Organisation % not found', p_org_id;
  end if;

  select count(*)::integer
    into v_recent_count
    from public.ai_usage
   where org_id = p_org_id
     and feature = trim(p_feature)
     and created_at >= now() - interval '24 hours';

  if v_recent_count >= p_daily_limit then
    raise exception 'Daily AI drafting limit (% per 24h) reached for organisation %',
      p_daily_limit, p_org_id
      using errcode = 'P0001';
  end if;

  insert into public.ai_usage (
    org_id,
    user_id,
    feature,
    model,
    input_tokens,
    output_tokens
  )
  values (
    p_org_id,
    v_user_id,
    trim(p_feature),
    'pending-reservation',
    0,
    0
  )
  returning id into v_usage_id;

  return v_usage_id;
end;
$$;

revoke all on function public.reserve_ai_draft_quota(uuid, text, integer) from public;
grant execute on function public.reserve_ai_draft_quota(uuid, text, integer) to authenticated;

create or replace function public.finalize_ai_draft_usage(
  p_org_id uuid,
  p_usage_id uuid,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid;
  v_role public.org_role;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_role := public.current_user_org_role(p_org_id);
  if v_role is null or v_role not in ('owner', 'accounts') then
    raise exception 'Insufficient permissions to finalize AI usage for organisation %', p_org_id
      using errcode = '42501';
  end if;

  if p_model is null or char_length(trim(p_model)) = 0 then
    raise exception 'Model identifier is required' using errcode = '22023';
  end if;

  if p_input_tokens < 0 or p_output_tokens < 0 then
    raise exception 'Token counts must be non-negative' using errcode = '22023';
  end if;

  update public.ai_usage
     set model = trim(p_model),
         input_tokens = p_input_tokens,
         output_tokens = p_output_tokens
   where id = p_usage_id
     and org_id = p_org_id
     and user_id = v_user_id
     and model = 'pending-reservation';

  if not found then
    raise exception 'Pending AI usage reservation % not found for caller', p_usage_id
      using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.finalize_ai_draft_usage(uuid, uuid, text, integer, integer) from public;
grant execute on function public.finalize_ai_draft_usage(uuid, uuid, text, integer, integer) to authenticated;
