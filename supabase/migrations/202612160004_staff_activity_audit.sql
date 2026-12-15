-- Immutable staff activity trail for important school-record changes.
create table if not exists public.school_activity_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  section text,
  class_name text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists school_activity_audit_logs_created_at_idx
  on public.school_activity_audit_logs (created_at desc);
create index if not exists school_activity_audit_logs_actor_created_idx
  on public.school_activity_audit_logs (actor_id, created_at desc);
create index if not exists school_activity_audit_logs_section_created_idx
  on public.school_activity_audit_logs (section, created_at desc);

alter table public.school_activity_audit_logs enable row level security;
revoke all on public.school_activity_audit_logs from anon, authenticated;
grant select on public.school_activity_audit_logs to authenticated;

drop policy if exists "Only active owner can read staff activity audit" on public.school_activity_audit_logs;
create policy "Only active owner can read staff activity audit"
  on public.school_activity_audit_logs
  for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_active = true
        and p.role = 'owner'
    )
  );

create or replace function public.school_log_staff_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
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
    when TG_TABLE_NAME = 'school_students' and coalesce(v_new->>'archived_at', '') <> coalesce(v_old->>'archived_at', '') and coalesce(v_new->>'archived_at', '') <> '' then 'archived'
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
    (v_actor, TG_TABLE_NAME || '_' || v_action, TG_TABLE_NAME, nullif(v_id, ''),
     v_section, v_class, v_details);

  if TG_OP = 'DELETE' then return OLD; else return NEW; end if;
end;
$$;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'school_students',
    'school_results',
    'school_attendance',
    'school_assignments',
    'school_classes',
    'school_messages',
    'school_parent_links',
    'school_student_class_history',
    'profiles'
  ] loop
    if to_regclass('public.' || v_table) is not null then
      execute format('drop trigger if exists school_activity_audit_trigger on public.%I', v_table);
      execute format(
        'create trigger school_activity_audit_trigger after insert or update or delete on public.%I for each row execute function public.school_log_staff_activity()',
        v_table
      );
    end if;
  end loop;
end;
$$;

revoke all on function public.school_log_staff_activity() from public, anon, authenticated;
