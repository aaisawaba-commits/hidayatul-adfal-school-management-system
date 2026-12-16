-- School calendar closures and approved staff leave for accurate attendance reports.
create table if not exists public.school_calendar_closures (
  closure_date date primary key,
  title text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table if not exists public.school_staff_leave (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references auth.users(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  reason text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint school_staff_leave_dates_check check (start_date <= end_date)
);
create index if not exists school_staff_leave_dates_idx on public.school_staff_leave(start_date,end_date);
alter table public.school_calendar_closures enable row level security;
alter table public.school_staff_leave enable row level security;
revoke all on public.school_calendar_closures, public.school_staff_leave from anon, authenticated;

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
  left join public.school_calendar_closures h on h.closure_date=d.day::date
  where p.is_active=true and p.role <> 'parent'
    and extract(isodow from d.day) between 1 and 5
  order by d.day desc, p.full_name;
end $$;

create or replace function public.school_staff_directory()
returns table(staff_id uuid, staff_name text, staff_role text)
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can manage staff attendance records.';
  end if;
  return query select p.id, coalesce(p.full_name,p.email,'School staff'), p.role
  from public.profiles p where p.is_active=true and p.role <> 'parent' order by p.full_name;
end $$;

create or replace function public.school_staff_add_holiday(p_date date, p_title text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can manage school holidays.';
  end if;
  if p_date is null or nullif(trim(p_title),'') is null then raise exception 'Enter a holiday date and title.'; end if;
  insert into public.school_calendar_closures(closure_date,title,created_by)
  values(p_date,trim(p_title),auth.uid())
  on conflict(closure_date) do update set title=excluded.title, created_by=excluded.created_by;
end $$;

create or replace function public.school_staff_remove_holiday(p_date date)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can manage school holidays.';
  end if;
  delete from public.school_calendar_closures where closure_date=p_date;
end $$;

create or replace function public.school_staff_record_leave(p_staff_id uuid, p_from date, p_to date, p_reason text default null)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can record staff leave.';
  end if;
  if p_staff_id is null or p_from is null or p_to is null or p_from > p_to then raise exception 'Choose a staff member and valid leave dates.'; end if;
  if not exists(select 1 from public.profiles p where p.id=p_staff_id and p.is_active=true and p.role <> 'parent') then raise exception 'The selected staff member is not active.'; end if;
  insert into public.school_staff_leave(staff_id,start_date,end_date,reason,created_by)
  values(p_staff_id,p_from,p_to,nullif(trim(coalesce(p_reason,'')),''),auth.uid());
end $$;

create or replace function public.school_staff_remove_leave(p_leave_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can remove staff leave.';
  end if;
  delete from public.school_staff_leave where id=p_leave_id;
end $$;

create or replace function public.school_staff_list_holidays(p_from date, p_to date)
returns table(holiday_date date, holiday_title text)
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can view school holidays.';
  end if;
  return query select h.closure_date,h.title from public.school_calendar_closures h
  where h.closure_date between p_from and p_to order by h.closure_date;
end $$;

create or replace function public.school_staff_list_leave()
returns table(leave_id uuid, staff_id uuid, staff_name text, start_date date, end_date date, reason text)
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can view staff leave.';
  end if;
  return query select l.id,l.staff_id,coalesce(p.full_name,p.email,'School staff'),l.start_date,l.end_date,l.reason
  from public.school_staff_leave l join public.profiles p on p.id=l.staff_id
  where l.end_date >= (now() at time zone 'Africa/Lagos')::date - 30
  order by l.start_date desc;
end $$;

revoke all on function public.school_staff_attendance_report(date,date) from public, anon;
revoke all on function public.school_staff_directory() from public, anon;
revoke all on function public.school_staff_add_holiday(date,text) from public, anon;
revoke all on function public.school_staff_remove_holiday(date) from public, anon;
revoke all on function public.school_staff_record_leave(uuid,date,date,text) from public, anon;
revoke all on function public.school_staff_remove_leave(uuid) from public, anon;
revoke all on function public.school_staff_list_holidays(date,date) from public, anon;
revoke all on function public.school_staff_list_leave() from public, anon;
grant execute on function public.school_staff_attendance_report(date,date) to authenticated;
grant execute on function public.school_staff_directory() to authenticated;
grant execute on function public.school_staff_add_holiday(date,text) to authenticated;
grant execute on function public.school_staff_remove_holiday(date) to authenticated;
grant execute on function public.school_staff_record_leave(uuid,date,date,text) to authenticated;
grant execute on function public.school_staff_remove_leave(uuid) to authenticated;
grant execute on function public.school_staff_list_holidays(date,date) to authenticated;
grant execute on function public.school_staff_list_leave() to authenticated;
