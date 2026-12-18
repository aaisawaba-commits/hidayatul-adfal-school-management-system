-- Make payroll auditing descriptive and automatic at the database layer.
-- Never store salary amounts, payment references, notes, credentials or contact details in audit payloads.
-- Existing payroll snapshots and existing audit history are not modified.

create or replace function public.school_log_staff_activity_with_values()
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
  v_staff_name text;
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

  -- Do not create unattributed staff activity records.
  if v_actor is null then
    if TG_OP = 'DELETE' then return OLD; else return NEW; end if;
  end if;

  if TG_OP <> 'DELETE' then v_new := to_jsonb(NEW); end if;
  if TG_OP <> 'INSERT' then v_old := to_jsonb(OLD); end if;
  v_row := case when TG_OP = 'DELETE' then v_old else v_new end;

  v_id := coalesce(
    v_new->>'id', v_old->>'id',
    v_new->>'staff_id', v_old->>'staff_id',
    v_new->>'closure_date', v_old->>'closure_date',
    v_new->>'budget_month', v_old->>'budget_month',
    v_new->>'payroll_month', v_old->>'payroll_month',
    coalesce(v_row->>'attendance_date', '') || ':' || coalesce(v_row->>'class_name', '')
  );
  v_class := coalesce(v_new->>'class_name', v_old->>'class_name');

  v_section := case
    when lower(coalesce(v_class, '')) like 'primary%' or lower(coalesce(v_class, '')) like 'pri%' then 'primary'
    when lower(coalesce(v_class, '')) like 'js%' or lower(coalesce(v_class, '')) like 'jss%' or lower(coalesce(v_class, '')) like 'junior%' then 'junior'
    when lower(coalesce(v_class, '')) like 'ss%' or lower(coalesce(v_class, '')) like 'senior%' then 'senior'
    else null
  end;

  -- Payroll actions get explicit names instead of the generic finance_updated label.
  v_action := case
    when TG_TABLE_NAME = 'school_staff_salary' and TG_OP = 'INSERT' then 'salary_created'
    when TG_TABLE_NAME = 'school_staff_salary' and TG_OP = 'UPDATE' then 'salary_updated'
    when TG_TABLE_NAME = 'school_staff_salary' and TG_OP = 'DELETE' then 'staff_removed_from_future_payroll'
    when TG_TABLE_NAME = 'school_staff_payroll' and TG_OP = 'INSERT' then 'payroll_generated'
    when TG_TABLE_NAME = 'school_staff_payroll' and TG_OP = 'DELETE' then 'payroll_record_deleted'
    when TG_TABLE_NAME = 'school_staff_payroll' and TG_OP = 'UPDATE'
      and coalesce(v_new->>'payment_status', '') = 'Paid'
      and coalesce(v_old->>'payment_status', '') is distinct from coalesce(v_new->>'payment_status', '') then 'payroll_marked_paid'
    when TG_TABLE_NAME = 'school_staff_payroll' and TG_OP = 'UPDATE' then 'payroll_updated'
    when TG_OP = 'INSERT' then 'created'
    when TG_OP = 'DELETE' then 'deleted'
    when TG_TABLE_NAME = 'school_students'
      and coalesce(v_new->>'archived_at', '') <> coalesce(v_old->>'archived_at', '')
      and coalesce(v_new->>'archived_at', '') <> '' then 'archived'
    when TG_TABLE_NAME = 'school_results' then 'score_updated'
    when TG_TABLE_NAME in ('school_attendance', 'school_staff_attendance') then 'attendance_updated'
    when TG_TABLE_NAME = 'profiles' then 'staff_profile_updated'
    when TG_TABLE_NAME in ('school_staff_expenses', 'school_staff_monthly_budgets') then 'finance_updated'
    when TG_TABLE_NAME = 'school_staff_leave' then 'leave_updated'
    else 'updated'
  end;

  -- Record field names only; do not copy row values into the audit payload.
  for v_key in
    select key from (
      select jsonb_object_keys(v_new) as key
      union
      select jsonb_object_keys(v_old) as key
    ) as changed_keys
    where key !~* '(password|(^|_)pin($|_)|token|secret|otp|(^|_)email($|_)|(^|_)phone($|_)|(^|_)mobile($|_)|address|access|refresh|recovery|api[_-]?key|auth)'
  loop
    if TG_OP = 'INSERT' then
      if v_new ? v_key then v_changed := array_append(v_changed, v_key); end if;
    elsif TG_OP = 'DELETE' then
      if v_old ? v_key then v_changed := array_append(v_changed, v_key); end if;
    elsif (v_new->v_key) is distinct from (v_old->v_key) then
      v_changed := array_append(v_changed, v_key);
    end if;
  end loop;

  if TG_TABLE_NAME in ('school_staff_salary', 'school_staff_payroll') then
    if coalesce(v_row->>'staff_name_snapshot', '') <> '' then
      v_staff_name := v_row->>'staff_name_snapshot';
    else
      begin
        select coalesce(nullif(p.full_name, ''), 'School staff')
          into v_staff_name
        from public.profiles p
        where p.id = nullif(v_row->>'staff_id', '')::uuid;
      exception when invalid_text_representation then
        v_staff_name := null;
      end;
    end if;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'changed_fields', to_jsonb(v_changed),
      'staff_id', coalesce(v_new->>'staff_id', v_old->>'staff_id'),
      'staff_name', v_staff_name,
      'staff_role', coalesce(v_new->>'staff_role_snapshot', v_old->>'staff_role_snapshot'),
      'payroll_month', coalesce(v_new->>'payroll_month', v_old->>'payroll_month'),
      'payment_status', coalesce(v_new->>'payment_status', v_old->>'payment_status'),
      'effective_from', coalesce(v_new->>'effective_from', v_old->>'effective_from')
    ));
  else
    v_details := jsonb_strip_nulls(jsonb_build_object(
      'changed_fields', to_jsonb(v_changed),
      'subject', coalesce(v_new->>'subject', v_old->>'subject'),
      'session', coalesce(v_new->>'session', v_old->>'session'),
      'term', coalesce(v_new->>'term', v_old->>'term'),
      'attendance_date', coalesce(v_new->>'attendance_date', v_old->>'attendance_date'),
      'role', coalesce(v_new->>'role', v_old->>'role')
    ));
  end if;

  insert into public.school_activity_audit_logs
    (actor_id, action, entity_type, entity_id, section, class_name, details)
  values
    (v_actor,
     case when TG_TABLE_NAME in ('school_staff_salary', 'school_staff_payroll')
       then v_action else TG_TABLE_NAME || '_' || v_action end,
     TG_TABLE_NAME, nullif(v_id, ''), v_section, v_class, v_details);

  if TG_OP = 'DELETE' then return OLD; else return NEW; end if;
end;
$$;

revoke all on function public.school_log_staff_activity_with_values() from public, anon, authenticated;

-- Keep salary removal owner-only and let the database trigger create the single audit event.
create or replace function public.school_payroll_remove_salary(p_staff_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active = true and p.role = 'owner'
  ) then
    raise exception 'Only the active School Owner can remove staff from future payroll.';
  end if;

  if p_staff_id is null then raise exception 'Select a staff member.'; end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_staff_id and p.role <> 'parent'
  ) then
    raise exception 'The selected staff member was not found.';
  end if;

  -- The AFTER DELETE audit trigger records this action automatically.
  delete from public.school_staff_salary where staff_id = p_staff_id;
end;
$$;

-- Harden the payroll RPC search paths against temporary-schema object shadowing.
create or replace function public.school_payroll_save_salary(
  p_staff_id uuid,
  p_basic_salary numeric,
  p_allowance numeric default 0,
  p_deduction numeric default 0,
  p_effective_from date default current_date
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.is_active = true and p.role = 'owner'
  ) then
    raise exception 'Only the active School Owner can update salary details.';
  end if;
  if p_basic_salary is null or p_allowance is null or p_deduction is null
     or p_basic_salary < 0 or p_allowance < 0 or p_deduction < 0
     or p_deduction > p_basic_salary + p_allowance then
    raise exception 'Enter valid salary amounts. Deductions cannot exceed gross salary.';
  end if;
  if p_effective_from is null then raise exception 'Choose the salary effective date.'; end if;
  if not exists (
    select 1 from public.profiles p where p.id = p_staff_id and p.is_active = true and p.role <> 'parent'
  ) then
    raise exception 'Select an active staff member.';
  end if;

  insert into public.school_staff_salary
    (staff_id, basic_salary, allowance, deduction, effective_from, updated_by, updated_at)
  values
    (p_staff_id, p_basic_salary, p_allowance, p_deduction, p_effective_from, auth.uid(), now())
  on conflict (staff_id) do update
    set basic_salary = excluded.basic_salary,
        allowance = excluded.allowance,
        deduction = excluded.deduction,
        effective_from = excluded.effective_from,
        updated_by = auth.uid(),
        updated_at = now();
end;
$$;

create or replace function public.school_payroll_generate(p_month date)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.is_active = true and p.role = 'owner'
  ) then
    raise exception 'Only the active School Owner can generate payroll.';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'Choose the first day of the selected month.';
  end if;

  insert into public.school_staff_payroll
    (staff_id, payroll_month, basic_salary, allowance, deduction, created_by, staff_name_snapshot, staff_role_snapshot)
  select p.id, p_month, s.basic_salary, s.allowance, s.deduction, auth.uid(),
         coalesce(nullif(p.full_name, ''), p.email, 'School staff'), p.role
  from public.profiles p
  join public.school_staff_salary s on s.staff_id = p.id
  where p.is_active = true
    and p.role <> 'parent'
    and s.effective_from <= ((p_month + interval '1 month - 1 day')::date)
  on conflict (staff_id, payroll_month) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.school_payroll_mark_paid(
  p_payroll_id uuid,
  p_reference text default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.is_active = true and p.role = 'owner'
  ) then
    raise exception 'Only the active School Owner can record salary payments.';
  end if;

  update public.school_staff_payroll
  set payment_status = 'Paid',
      paid_at = now(),
      payment_reference = nullif(trim(coalesce(p_reference, '')), ''),
      payment_note = nullif(trim(coalesce(p_note, '')), '')
  where id = p_payroll_id and payment_status = 'Pending';

  if not found then
    raise exception 'This payroll entry is already paid or no longer exists.';
  end if;
end;
$$;

revoke all on function public.school_payroll_remove_salary(uuid) from public, anon;
revoke all on function public.school_payroll_save_salary(uuid, numeric, numeric, numeric, date) from public, anon;
revoke all on function public.school_payroll_generate(date) from public, anon;
revoke all on function public.school_payroll_mark_paid(uuid, text, text) from public, anon;

grant execute on function public.school_payroll_remove_salary(uuid) to authenticated;
grant execute on function public.school_payroll_save_salary(uuid, numeric, numeric, numeric, date) to authenticated;
grant execute on function public.school_payroll_generate(date) to authenticated;
grant execute on function public.school_payroll_mark_paid(uuid, text, text) to authenticated;
