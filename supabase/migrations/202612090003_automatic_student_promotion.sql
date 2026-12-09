-- Automatic student promotion with an auditable class movement history.
create table if not exists public.school_student_class_history (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.school_students(id) on delete restrict,
  previous_class text not null,
  new_class text not null,
  promoted_at timestamptz not null default now(),
  promoted_by uuid references auth.users(id) on delete set null
);

create index if not exists school_student_class_history_student_date_idx
  on public.school_student_class_history (student_id, promoted_at desc);

alter table public.school_student_class_history enable row level security;

create or replace function public.school_promote_students(
  p_source_class text,
  p_moves jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_section text;
  v_source text := btrim(coalesce(p_source_class, ''));
  v_move jsonb;
  v_student_id uuid;
  v_target text;
  v_current_class text;
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception 'Please sign in again.';
  end if;

  select role into v_role
  from public.profiles
  where id = v_actor and is_active = true;

  if v_role is null or v_role not in (
    'owner','principal','headmaster',
    'principal_junior','principal_senior','headmaster_primary'
  ) then
    raise exception 'Only authorized school management can promote students.';
  end if;

  v_section := case
    when v_role = 'principal_junior' then 'junior'
    when v_role = 'principal_senior' then 'senior'
    when v_role = 'headmaster_primary' then 'primary'
    else null
  end;

  if v_source = '' or jsonb_typeof(p_moves) <> 'array' or jsonb_array_length(p_moves) = 0 then
    raise exception 'Choose a source class and at least one student.';
  end if;
  if jsonb_array_length(p_moves) > 500 then
    raise exception 'Promote no more than 500 students in one operation.';
  end if;

  if not exists (select 1 from public.school_classes where class_name = v_source) then
    raise exception 'The selected source class does not exist.';
  end if;

  if v_section is not null and
     case v_section
       when 'primary' then lower(v_source) not like 'primary%'
       when 'junior' then lower(v_source) not like 'js%' and lower(v_source) not like 'jss%'
       when 'senior' then lower(v_source) not like 'ss%'
       else true
     end then
    raise exception 'You do not have permission to promote students in this section.';
  end if;

  -- Reject duplicate student IDs before validating or writing the batch.
  if exists (
    select 1
    from (
      select value->>'studentId' as student_id, count(*) as occurrences
      from jsonb_array_elements(p_moves)
      group by value->>'studentId'
      having count(*) > 1
    ) duplicates
  ) then
    raise exception 'A student appears more than once in the promotion list.';
  end if;

  -- Validate the complete batch before writing anything.
  for v_move in select value from jsonb_array_elements(p_moves)
  loop
    begin
      v_student_id := (v_move->>'studentId')::uuid;
    exception when others then
      raise exception 'The promotion list contains an invalid student ID.';
    end;
    v_target := btrim(coalesce(v_move->>'targetClass', ''));

    if v_target = '' or v_target = v_source then
      raise exception 'Choose a different destination class for every student.';
    end if;
    if not exists (select 1 from public.school_classes where class_name = v_target) then
      raise exception 'A selected destination class does not exist: %', v_target;
    end if;

    if v_section is not null and
       case v_section
         when 'primary' then lower(v_target) not like 'primary%'
         when 'junior' then lower(v_target) not like 'js%' and lower(v_target) not like 'jss%'
         when 'senior' then lower(v_target) not like 'ss%'
         else true
       end then
      raise exception 'You do not have permission to move students outside your section.';
    end if;

    if v_source = 'JS1' and v_target not in ('JS2A','JS2B') then
      raise exception 'JS1 students can only be assigned to JS2A or JS2B.';
    end if;

    select class_name into v_current_class
    from public.school_students
    where id = v_student_id and archived_at is null
    for update;

    if not found or v_current_class <> v_source then
      raise exception 'A selected student is no longer in the chosen source class. Refresh and review the list.';
    end if;
  end loop;

  for v_move in select value from jsonb_array_elements(p_moves)
  loop
    v_student_id := (v_move->>'studentId')::uuid;
    v_target := btrim(v_move->>'targetClass');

    insert into public.school_student_class_history
      (student_id, previous_class, new_class, promoted_by)
    values
      (v_student_id, v_source, v_target, v_actor);

    update public.school_students
    set class_name = v_target, updated_at = now()
    where id = v_student_id and archived_at is null;
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object(
    'count', v_count,
    'message', format('Successfully promoted %s student(s).', v_count)
  );
end;
$function$;

revoke all on function public.school_promote_students(text, jsonb) from public;
grant execute on function public.school_promote_students(text, jsonb) to authenticated;


create or replace function public.school_get_student_class_history(p_student_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_student_class text;
  v_section text;
  v_records jsonb;
begin
  if v_actor is null then
    raise exception 'Please sign in again.';
  end if;

  select role into v_role
  from public.profiles
  where id = v_actor and is_active = true;

  if v_role is null or v_role not in (
    'owner','principal','headmaster',
    'principal_junior','principal_senior','headmaster_primary'
  ) then
    raise exception 'Only authorized school management can view class promotion history.';
  end if;

  select class_name into v_student_class
  from public.school_students
  where id = p_student_id;

  if not found then
    raise exception 'Student record not found.';
  end if;

  v_section := case
    when v_role = 'principal_junior' then 'junior'
    when v_role = 'principal_senior' then 'senior'
    when v_role = 'headmaster_primary' then 'primary'
    else null
  end;

  if v_section is not null and
     case v_section
       when 'primary' then lower(v_student_class) not like 'primary%'
       when 'junior' then lower(v_student_class) not like 'js%' and lower(v_student_class) not like 'jss%'
       when 'senior' then lower(v_student_class) not like 'ss%'
       else true
     end then
    raise exception 'You do not have permission to view this student history.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'previousClass', previous_class,
    'newClass', new_class,
    'promotedAt', promoted_at
  ) order by promoted_at desc), '[]'::jsonb)
  into v_records
  from public.school_student_class_history
  where student_id = p_student_id;

  return v_records;
end;
$function$;

revoke all on function public.school_get_student_class_history(uuid) from public;
grant execute on function public.school_get_student_class_history(uuid) to authenticated;
