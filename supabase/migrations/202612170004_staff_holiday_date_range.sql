-- Extend school holidays to cover a date range.
alter table public.school_calendar_closures
  add column if not exists end_date date;

update public.school_calendar_closures
set end_date = closure_date
where end_date is null;

alter table public.school_calendar_closures
  alter column end_date set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'school_calendar_closures_date_range_check'
      and conrelid = 'public.school_calendar_closures'::regclass
  ) then
    alter table public.school_calendar_closures
      add constraint school_calendar_closures_date_range_check
      check (closure_date <= end_date);
  end if;
end $$;

create or replace function public.school_staff_attendance_report(p_from date, p_to date)
returns table(staff_id uuid, staff_name text, staff_role text, attendance_date date, check_in_at timestamptz, check_out_at timestamptz, attendance_status text)
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner'
  ) then raise exception 'Only the active School Owner can view the staff attendance report.'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to-p_from > 366 then
    raise exception 'Choose a valid date range of no more than 367 days.';
  end if;
  return query
  select p.id, coalesce(p.full_name,p.email,'School staff'), p.role, d.day::date,
    a.check_in_at, a.check_out_at,
    case
      when h.closure_date is not null then 'School Holiday'
      when exists (select 1 from public.school_staff_leave l where l.staff_id=p.id and d.day::date between l.start_date and l.end_date) then 'Approved Leave'
      when a.check_in_at is null then 'No Check-In'
      when (a.check_in_at at time zone 'Africa/Lagos')::time > time '07:30' then 'Late'
      else 'Present'
    end
  from public.profiles p
  cross join generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d(day)
  left join public.school_staff_attendance a on a.staff_id=p.id and a.attendance_date=d.day::date
  left join public.school_calendar_closures h on d.day::date between h.closure_date and h.end_date
  where p.is_active=true and p.role <> 'parent'
    and extract(isodow from d.day) between 1 and 5
  order by d.day desc, p.full_name;
end $$;

create or replace function public.school_staff_add_holiday_range(p_from date, p_to date, p_title text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can manage school holidays.';
  end if;
  if p_from is null or p_to is null or p_from > p_to or nullif(trim(p_title),'') is null then
    raise exception 'Enter a holiday name and valid From and To dates.';
  end if;
  if exists (
    select 1 from public.school_calendar_closures h
    where daterange(h.closure_date,h.end_date,'[]') && daterange(p_from,p_to,'[]')
  ) then raise exception 'This holiday date range overlaps an existing school holiday. Remove or adjust the existing holiday first.'; end if;
  insert into public.school_calendar_closures(closure_date,end_date,title,created_by)
  values(p_from,p_to,trim(p_title),auth.uid());
end $$;

drop function if exists public.school_staff_add_holiday(date,text);

drop function if exists public.school_staff_list_holidays(date,date);

create function public.school_staff_list_holidays(p_from date, p_to date)
returns table(holiday_date date, holiday_end_date date, holiday_title text)
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can view school holidays.';
  end if;
  return query select h.closure_date,h.end_date,h.title from public.school_calendar_closures h
  where h.end_date >= p_from and h.closure_date <= p_to order by h.closure_date;
end $$;

revoke all on function public.school_staff_add_holiday_range(date,date,text) from public, anon;
grant execute on function public.school_staff_add_holiday_range(date,date,text) to authenticated;
