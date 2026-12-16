-- Staff daily attendance with Nigeria-time punctuality (07:30).
create table if not exists public.school_staff_attendance (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references auth.users(id) on delete cascade,
  attendance_date date not null,
  check_in_at timestamptz not null default now(),
  check_out_at timestamptz,
  created_at timestamptz not null default now(),
  unique (staff_id, attendance_date)
);
create index if not exists school_staff_attendance_date_idx
  on public.school_staff_attendance (attendance_date desc);
alter table public.school_staff_attendance enable row level security;
revoke all on public.school_staff_attendance from anon, authenticated;

create or replace function public.school_staff_check_in()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_user uuid := auth.uid(); v_date date := (now() at time zone 'Africa/Lagos')::date; v_row public.school_staff_attendance;
begin
  if v_user is null or not exists (select 1 from public.profiles p where p.id=v_user and p.is_active=true and p.role <> 'parent') then
    raise exception 'Only active school staff can check in.';
  end if;
  insert into public.school_staff_attendance(staff_id, attendance_date)
  values(v_user, v_date)
  on conflict(staff_id, attendance_date) do nothing;
  select * into v_row from public.school_staff_attendance where staff_id=v_user and attendance_date=v_date;
  return jsonb_build_object('attendance_date',v_row.attendance_date,'check_in_at',v_row.check_in_at,'check_out_at',v_row.check_out_at);
end $$;

create or replace function public.school_staff_check_out()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_user uuid := auth.uid(); v_date date := (now() at time zone 'Africa/Lagos')::date; v_row public.school_staff_attendance;
begin
  if v_user is null then raise exception 'Please sign in again.'; end if;
  update public.school_staff_attendance set check_out_at=coalesce(check_out_at,now())
  where staff_id=v_user and attendance_date=v_date returning * into v_row;
  if not found then raise exception 'Check in before checking out.'; end if;
  return jsonb_build_object('attendance_date',v_row.attendance_date,'check_in_at',v_row.check_in_at,'check_out_at',v_row.check_out_at);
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
    case when a.check_in_at is null then 'Absent'
         when (a.check_in_at at time zone 'Africa/Lagos')::time > time '07:30' then 'Late'
         else 'Present' end
  from public.profiles p
  cross join generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d(day)
  left join public.school_staff_attendance a on a.staff_id=p.id and a.attendance_date=d.day::date
  where p.is_active=true and p.role <> 'parent'
    and extract(isodow from d.day) between 1 and 5
  order by d.day desc, p.full_name;
end $$;

revoke all on function public.school_staff_check_in() from public, anon;
revoke all on function public.school_staff_check_out() from public, anon;
revoke all on function public.school_staff_attendance_report(date,date) from public, anon;
grant execute on function public.school_staff_check_in() to authenticated;
grant execute on function public.school_staff_check_out() to authenticated;
grant execute on function public.school_staff_attendance_report(date,date) to authenticated;
