-- Harden audit actor detection across PostgREST JWT claim formats.
-- This preserves the authenticated actor when the legacy single-claim GUC is absent
-- but the full request.jwt.claims JSON is present.
create or replace function public.school_log_staff_activity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid;
  v_claim_sub text;
  v_claims jsonb;
  v_new jsonb := '{}'::jsonb;
  v_old jsonb := '{}'::jsonb;
  v_row jsonb := '{}'::jsonb;
  v_id text;
  v_class text;
  v_section text;
  v_action text;
  v_changed text[] := array[]::text[];
  v_key text;
  v_details jsonb;
begin
  v_actor := auth.uid();

  if v_actor is null then
    v_claim_sub := nullif(current_setting('request.jwt.claim.sub', true), '');
    if v_claim_sub is null then
      begin
        v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
        v_claim_sub := nullif(v_claims->>'sub', '');
      exception when others then
        v_claim_sub := null;
      end;
    end if;

    if v_claim_sub is not null then
      begin
        v_actor := v_claim_sub::uuid;
      exception when invalid_text_representation then
        v_actor := null;
      end;
    end if;
  end if;

  -- Never invent or infer a staff identity. Ignore non-user/system writes.
  if v_actor is null then
    if TG_OP = 'DELETE' then return OLD; else return NEW; end if;
  end if;

  if TG_OP <> 'DELETE' then v_new := to_jsonb(NEW); end if;
  if TG_OP <> 'INSERT' then v_old := to_jsonb(OLD); end if;
  v_row := case when TG_OP = 'DELETE' then v_old else v_new end;

  v_id := coalesce(v_new->>'id', v_old->>'id',
    coalesce(v_row->>'attendance_date', '') || ':' || coalesce(v_row->>'class_name', ''));
  v_class := coalesce(v_new->>'class_name', v_old->>'class_name');

  v_section := case
    when lower(coalesce(v_class, '')) like 'primary%' or lower(coalesce(v_class, '')) like 'pri%' then 'primary'
    when lower(coalesce(v_class, '')) like 'js%' or lower(coalesce(v_class, '')) like 'jss%' or lower(coalesce(v_class, '')) like 'junior%' then 'junior'
    when lower(coalesce(v_class, '')) like 'ss%' or lower(coalesce(v_class, '')) like 'senior%' then 'senior'
    else null
  end;

  v_action := case
    when TG_OP = 'INSERT' then 'created'
    when TG_OP = 'DELETE' then 'deleted'
    when TG_TABLE_NAME = 'school_students'
      and coalesce(v_new->>'archived_at', '') <> coalesce(v_old->>'archived_at', '')
      and coalesce(v_new->>'archived_at', '') <> '' then 'archived'
    when TG_TABLE_NAME = 'school_results' then 'score_updated'
    when TG_TABLE_NAME = 'school_attendance' then 'attendance_updated'
    when TG_TABLE_NAME = 'profiles' then 'staff_profile_updated'
    else 'updated'
  end;

  foreach v_key in array array[
    'class_name','subject','session','term','attendance_date','published',
    'role','is_active','status','kind','archived_at','total','ca1','ca2','exam'
  ] loop
    if TG_OP = 'INSERT' then
      if v_new ? v_key then v_changed := array_append(v_changed, v_key); end if;
    elsif TG_OP = 'DELETE' then
      if v_old ? v_key then v_changed := array_append(v_changed, v_key); end if;
    elsif (v_new->v_key) is distinct from (v_old->v_key) then
      v_changed := array_append(v_changed, v_key);
    end if;
  end loop;

  v_details := jsonb_strip_nulls(jsonb_build_object(
    'changed_fields', to_jsonb(v_changed),
    'subject', coalesce(v_new->>'subject', v_old->>'subject'),
    'session', coalesce(v_new->>'session', v_old->>'session'),
    'term', coalesce(v_new->>'term', v_old->>'term'),
    'attendance_date', coalesce(v_new->>'attendance_date', v_old->>'attendance_date'),
    'role', coalesce(v_new->>'role', v_old->>'role')
  ));

  insert into public.school_activity_audit_logs
    (actor_id, action, entity_type, entity_id, section, class_name, details)
  values
    (v_actor, TG_TABLE_NAME || '_' || v_action, TG_TABLE_NAME,
     nullif(v_id, ''), v_section, v_class, v_details);

  if TG_OP = 'DELETE' then return OLD; else return NEW; end if;
end;
$$;

revoke all on function public.school_log_staff_activity() from public, anon, authenticated;
