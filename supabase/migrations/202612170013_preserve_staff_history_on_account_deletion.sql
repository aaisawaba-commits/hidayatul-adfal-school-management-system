-- Preserve payroll and expense history when a staff login is permanently removed.
-- Historical records retain the former staff identity as immutable snapshots.
alter table public.school_staff_payroll
  add column if not exists staff_name_snapshot text,
  add column if not exists staff_role_snapshot text;
update public.school_staff_payroll r
set staff_name_snapshot = coalesce(nullif(p.full_name, ''), p.email, 'Former staff'),
    staff_role_snapshot = p.role
from public.profiles p
where p.id = r.staff_id
  and (r.staff_name_snapshot is null or r.staff_role_snapshot is null);
alter table public.school_staff_payroll alter column staff_id drop not null;
alter table public.school_staff_payroll drop constraint if exists school_staff_payroll_staff_id_fkey;
alter table public.school_staff_payroll
  add constraint school_staff_payroll_staff_id_fkey
  foreign key (staff_id) references public.profiles(id) on delete set null;

alter table public.school_staff_expenses
  add column if not exists staff_name_snapshot text,
  add column if not exists staff_role_snapshot text;
update public.school_staff_expenses e
set staff_name_snapshot = coalesce(nullif(p.full_name, ''), p.email, 'Former staff'),
    staff_role_snapshot = p.role
from public.profiles p
where p.id = e.staff_id
  and (e.staff_name_snapshot is null or e.staff_role_snapshot is null);
alter table public.school_staff_expenses alter column staff_id drop not null;
alter table public.school_staff_expenses drop constraint if exists school_staff_expenses_staff_id_fkey;
alter table public.school_staff_expenses
  add constraint school_staff_expenses_staff_id_fkey
  foreign key (staff_id) references public.profiles(id) on delete set null;

create or replace function public.school_payroll_generate(p_month date)
returns integer language plpgsql security definer set search_path=public as $$
declare v_count integer;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then raise exception 'Only the active School Owner can generate payroll.'; end if;
 if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'Choose the first day of the selected month.'; end if;
 insert into public.school_staff_payroll(staff_id,payroll_month,basic_salary,allowance,deduction,created_by,staff_name_snapshot,staff_role_snapshot)
 select p.id,p_month,s.basic_salary,s.allowance,s.deduction,auth.uid(),coalesce(nullif(p.full_name,''),p.email,'School staff'),p.role
 from public.profiles p join public.school_staff_salary s on s.staff_id=p.id
 where p.is_active=true and p.role<>'parent' and s.effective_from<=((p_month + interval '1 month - 1 day')::date)
 on conflict(staff_id,payroll_month) do nothing;
 get diagnostics v_count = row_count; return v_count;
end $$;

create or replace function public.school_payroll_list(p_month date)
returns table(payroll_id uuid,staff_id uuid,staff_name text,staff_role text,basic_salary numeric,allowance numeric,deduction numeric,net_salary numeric,payment_status text,paid_at timestamptz,payment_reference text,payment_note text)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then raise exception 'Only the active School Owner can view payroll.'; end if;
 if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'Choose a valid payroll month.'; end if;
 return query select r.id,r.staff_id,coalesce(p.full_name,p.email,r.staff_name_snapshot,'Former staff'),coalesce(p.role,r.staff_role_snapshot,'former_staff'),r.basic_salary,r.allowance,r.deduction,r.net_salary,r.payment_status,r.paid_at,r.payment_reference,r.payment_note
 from public.school_staff_payroll r left join public.profiles p on p.id=r.staff_id where r.payroll_month=p_month order by coalesce(p.full_name,r.staff_name_snapshot,'Former staff');
end $$;

create or replace function public.school_staff_expense_list(
  p_from_date date, p_to_date date, p_category text default null, p_staff_id uuid default null
)
returns table(
  expense_id uuid, staff_id uuid, staff_name text, staff_role text, expense_date date,
  category text, amount numeric, description text, payment_status text, paid_at timestamptz,
  payment_reference text, created_at timestamptz
)
language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can view staff expenses.';
  end if;
  if p_from_date is null or p_to_date is null or p_from_date>p_to_date then
    raise exception 'Choose a valid expense date range.';
  end if;
  return query
  select e.id,e.staff_id,coalesce(p.full_name,p.email,e.staff_name_snapshot,'Former staff'),coalesce(p.role,e.staff_role_snapshot,'former_staff'),e.expense_date,
         e.category,e.amount,e.description,e.payment_status,e.paid_at,e.payment_reference,e.created_at
  from public.school_staff_expenses e
  left join public.profiles p on p.id=e.staff_id
  where e.expense_date between p_from_date and p_to_date
    and (p_category is null or e.category=p_category)
    and (p_staff_id is null or e.staff_id=p_staff_id)
  order by e.expense_date desc,e.created_at desc;
end $$;

create or replace function public.school_staff_expense_save(
  p_expense_id uuid, p_staff_id uuid, p_expense_date date, p_category text,
  p_amount numeric, p_description text
)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_name text; v_role text;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can save staff expenses.';
  end if;
  select coalesce(nullif(p.full_name,''),p.email,'School staff'),p.role into v_name,v_role
  from public.profiles p where p.id=p_staff_id and p.is_active=true and p.role<>'parent';
  if p_staff_id is null or v_name is null then raise exception 'Select an active staff member.'; end if;
  if p_expense_date is null or p_category is null or p_category not in ('Transport','Medical Support','Training','Welfare','Other')
     or p_amount is null or p_amount<=0 or length(trim(coalesce(p_description,''))) not between 2 and 500 then
    raise exception 'Enter a valid date, category, amount and description.';
  end if;
  if p_expense_id is null then
    insert into public.school_staff_expenses(staff_id,expense_date,category,amount,description,created_by,staff_name_snapshot,staff_role_snapshot)
    values(p_staff_id,p_expense_date,p_category,p_amount,trim(p_description),auth.uid(),v_name,v_role)
    returning id into v_id;
  else
    update public.school_staff_expenses
      set staff_id=p_staff_id,expense_date=p_expense_date,category=p_category,amount=p_amount,
          description=trim(p_description),staff_name_snapshot=v_name,staff_role_snapshot=v_role,updated_at=now()
    where id=p_expense_id and payment_status='Pending'
    returning id into v_id;
    if v_id is null then raise exception 'Only an existing pending expense can be edited.'; end if;
  end if;
  return v_id;
end $$;

grant execute on function public.school_payroll_generate(date) to authenticated;
grant execute on function public.school_payroll_list(date) to authenticated;
grant execute on function public.school_staff_expense_list(date,date,text,uuid) to authenticated;
grant execute on function public.school_staff_expense_save(uuid,uuid,date,text,numeric,text) to authenticated;

-- Preserve staff attendance and leave history, including rows authored or reviewed by former staff.
alter table public.school_staff_attendance
  add column if not exists staff_name_snapshot text,
  add column if not exists staff_role_snapshot text;
update public.school_staff_attendance a
set staff_name_snapshot=coalesce(nullif(p.full_name,''),p.email,'Former staff'),
    staff_role_snapshot=p.role
from public.profiles p where p.id=a.staff_id
  and (a.staff_name_snapshot is null or a.staff_role_snapshot is null);
alter table public.school_staff_attendance alter column staff_id drop not null;
alter table public.school_staff_attendance drop constraint if exists school_staff_attendance_staff_id_fkey;
alter table public.school_staff_attendance
  add constraint school_staff_attendance_staff_id_fkey
  foreign key (staff_id) references auth.users(id) on delete set null;

alter table public.school_staff_leave
  add column if not exists staff_name_snapshot text,
  add column if not exists staff_role_snapshot text;
update public.school_staff_leave l
set staff_name_snapshot=coalesce(nullif(p.full_name,''),p.email,'Former staff'),
    staff_role_snapshot=p.role
from public.profiles p where p.id=l.staff_id
  and (l.staff_name_snapshot is null or l.staff_role_snapshot is null);
alter table public.school_staff_leave alter column staff_id drop not null;
alter table public.school_staff_leave alter column created_by drop not null;
alter table public.school_staff_leave drop constraint if exists school_staff_leave_staff_id_fkey;
alter table public.school_staff_leave drop constraint if exists school_staff_leave_created_by_fkey;
alter table public.school_staff_leave drop constraint if exists school_staff_leave_reviewed_by_fkey;
alter table public.school_staff_leave
  add constraint school_staff_leave_staff_id_fkey foreign key (staff_id) references auth.users(id) on delete set null,
  add constraint school_staff_leave_created_by_fkey foreign key (created_by) references auth.users(id) on delete set null,
  add constraint school_staff_leave_reviewed_by_fkey foreign key (reviewed_by) references auth.users(id) on delete set null;

alter table public.school_calendar_closures alter column created_by drop not null;
alter table public.school_calendar_closures drop constraint if exists school_calendar_closures_created_by_fkey;
alter table public.school_calendar_closures
  add constraint school_calendar_closures_created_by_fkey
  foreign key (created_by) references auth.users(id) on delete set null;

alter table public.school_staff_monthly_budgets drop constraint if exists school_staff_monthly_budgets_created_by_fkey;
alter table public.school_staff_monthly_budgets
  add constraint school_staff_monthly_budgets_created_by_fkey
  foreign key (created_by) references auth.users(id) on delete set null;

create or replace function public.school_staff_check_in()
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_user uuid:=auth.uid(); v_date date:=(now() at time zone 'Africa/Lagos')::date; v_row public.school_staff_attendance; v_name text; v_role text;
begin
  select coalesce(nullif(p.full_name,''),p.email,'School staff'),p.role into v_name,v_role
  from public.profiles p where p.id=v_user and p.is_active=true and p.role<>'parent';
  if v_user is null or v_name is null then raise exception 'Only active school staff can check in.'; end if;
  insert into public.school_staff_attendance(staff_id,attendance_date,staff_name_snapshot,staff_role_snapshot)
  values(v_user,v_date,v_name,v_role)
  on conflict(staff_id,attendance_date) do nothing;
  select * into v_row from public.school_staff_attendance where staff_id=v_user and attendance_date=v_date;
  return jsonb_build_object('attendance_date',v_row.attendance_date,'check_in_at',v_row.check_in_at,'check_out_at',v_row.check_out_at);
end $$;

create or replace function public.school_staff_attendance_report(p_from date,p_to date)
returns table(staff_id uuid,staff_name text,staff_role text,attendance_date date,check_in_at timestamptz,check_out_at timestamptz,attendance_status text)
language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can view the staff attendance report.';
  end if;
  if p_from is null or p_to is null or p_from>p_to or p_to-p_from>366 then
    raise exception 'Choose a valid date range of no more than 367 days.';
  end if;
  return query
  select p.id,coalesce(p.full_name,p.email,'School staff'),p.role,d.day::date,a.check_in_at,a.check_out_at,
    case when h.closure_date is not null then 'School Holiday'
         when exists(select 1 from public.school_staff_leave l where l.staff_id=p.id and l.status='Approved' and d.day::date between l.start_date and l.end_date) then 'Approved Leave'
         when a.check_in_at is null then 'No Check-In'
         when (a.check_in_at at time zone 'Africa/Lagos')::time>time '07:30' then 'Late'
         else 'Present' end
  from public.profiles p
  cross join generate_series(p_from::timestamp,p_to::timestamp,interval '1 day') d(day)
  left join public.school_staff_attendance a on a.staff_id=p.id and a.attendance_date=d.day::date
  left join public.school_calendar_closures h on d.day::date between h.closure_date and h.end_date
  where p.is_active=true and p.role<>'parent' and extract(isodow from d.day) between 1 and 5
  union all
  select a.staff_id,coalesce(a.staff_name_snapshot,'Former staff'),coalesce(a.staff_role_snapshot,'former_staff'),
    a.attendance_date,a.check_in_at,a.check_out_at,
    case when h.closure_date is not null then 'School Holiday'
         when exists(select 1 from public.school_staff_leave l where l.staff_id is null and l.staff_name_snapshot=a.staff_name_snapshot and l.status='Approved' and a.attendance_date between l.start_date and l.end_date) then 'Approved Leave'
         when (a.check_in_at at time zone 'Africa/Lagos')::time>time '07:30' then 'Late'
         else 'Present' end
  from public.school_staff_attendance a
  left join public.school_calendar_closures h on a.attendance_date between h.closure_date and h.end_date
  where a.staff_id is null and a.attendance_date between p_from and p_to
    and extract(isodow from a.attendance_date) between 1 and 5
  order by 4 desc,2;
end $$;

create or replace function public.school_staff_request_leave(p_from date,p_to date,p_reason text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_name text; v_role text;
begin
  select coalesce(nullif(p.full_name,''),p.email,'School staff'),p.role into v_name,v_role
  from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role<>'parent';
  if auth.uid() is null or v_name is null then raise exception 'Only active staff members can request leave.'; end if;
  if p_from is null or p_to is null or p_from>p_to or p_to-p_from>90 then raise exception 'Choose valid leave dates within a maximum of 90 days.'; end if;
  if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Please enter a reason for the leave request.'; end if;
  insert into public.school_staff_leave(staff_id,start_date,end_date,reason,created_by,status,requested_at,staff_name_snapshot,staff_role_snapshot)
  values(auth.uid(),p_from,p_to,trim(p_reason),auth.uid(),'Pending',now(),v_name,v_role) returning id into v_id;
  return v_id;
end $$;

create or replace function public.school_staff_list_leave_requests()
returns table(leave_id uuid,staff_id uuid,staff_name text,start_date date,end_date date,reason text,status text,requested_at timestamptz,review_note text)
language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role<>'parent') then raise exception 'Active staff access is required.'; end if;
  return query
  select l.id,l.staff_id,coalesce(p.full_name,p.email,l.staff_name_snapshot,'Former staff'),l.start_date,l.end_date,l.reason,l.status,l.requested_at,l.review_note
  from public.school_staff_leave l left join public.profiles p on p.id=l.staff_id
  where (exists(select 1 from public.profiles me where me.id=auth.uid() and me.role='owner') or l.staff_id=auth.uid())
  order by case when l.status='Pending' then 0 else 1 end,l.requested_at desc;
end $$;

create or replace function public.school_staff_list_leave()
returns table(leave_id uuid,staff_id uuid,staff_name text,start_date date,end_date date,reason text)
language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then raise exception 'Only the active School Owner can view staff leave.'; end if;
  return query select l.id,l.staff_id,coalesce(p.full_name,p.email,l.staff_name_snapshot,'Former staff'),l.start_date,l.end_date,l.reason
  from public.school_staff_leave l left join public.profiles p on p.id=l.staff_id
  where l.status='Approved' and l.end_date >= (now() at time zone 'Africa/Lagos')::date - 30
  order by l.start_date desc;
end $$;

grant execute on function public.school_staff_check_in() to authenticated;
grant execute on function public.school_staff_attendance_report(date,date) to authenticated;
grant execute on function public.school_staff_request_leave(date,date,text) to authenticated;
grant execute on function public.school_staff_list_leave_requests() to authenticated;
grant execute on function public.school_staff_list_leave() to authenticated;

-- Creator/editor references are optional audit metadata; null them rather than blocking account removal.
alter table public.school_staff_salary drop constraint if exists school_staff_salary_updated_by_fkey;
alter table public.school_staff_salary
  add constraint school_staff_salary_updated_by_fkey
  foreign key (updated_by) references auth.users(id) on delete set null;
alter table public.school_staff_payroll drop constraint if exists school_staff_payroll_created_by_fkey;
alter table public.school_staff_payroll
  add constraint school_staff_payroll_created_by_fkey
  foreign key (created_by) references auth.users(id) on delete set null;
alter table public.school_staff_expenses drop constraint if exists school_staff_expenses_created_by_fkey;
alter table public.school_staff_expenses
  add constraint school_staff_expenses_created_by_fkey
  foreign key (created_by) references auth.users(id) on delete set null;
