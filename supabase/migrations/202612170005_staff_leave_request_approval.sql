-- Staff leave request workflow: staff submit requests; the School Owner approves or rejects them.
alter table public.school_staff_leave
  add column if not exists status text not null default 'Approved',
  add column if not exists requested_at timestamptz not null default now(),
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname='school_staff_leave_status_check' and conrelid='public.school_staff_leave'::regclass) then
    alter table public.school_staff_leave add constraint school_staff_leave_status_check check (status in ('Pending','Approved','Rejected'));
  end if;
end $$;

create or replace function public.school_staff_request_leave(p_from date,p_to date,p_reason text default null)
returns uuid language plpgsql security definer set search_path=public
as $$
declare v_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role <> 'parent') then
    raise exception 'Only active staff members can request leave.';
  end if;
  if p_from is null or p_to is null or p_from>p_to or p_to-p_from>90 then
    raise exception 'Choose valid leave dates within a maximum of 90 days.';
  end if;
  if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Please enter a reason for the leave request.'; end if;
  insert into public.school_staff_leave(staff_id,start_date,end_date,reason,created_by,status,requested_at)
  values(auth.uid(),p_from,p_to,trim(p_reason),auth.uid(),'Pending',now()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.school_staff_list_leave_requests()
returns table(leave_id uuid,staff_id uuid,staff_name text,start_date date,end_date date,reason text,status text,requested_at timestamptz,review_note text)
language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role <> 'parent') then
    raise exception 'Active staff access is required.';
  end if;
  return query
  select l.id,l.staff_id,coalesce(p.full_name,p.email,'School staff'),l.start_date,l.end_date,l.reason,l.status,l.requested_at,l.review_note
  from public.school_staff_leave l join public.profiles p on p.id=l.staff_id
  where (exists(select 1 from public.profiles me where me.id=auth.uid() and me.role='owner') or l.staff_id=auth.uid())
  order by case when l.status='Pending' then 0 else 1 end,l.requested_at desc;
end $$;

create or replace function public.school_staff_review_leave(p_leave_id uuid,p_decision text,p_note text default null)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can review leave requests.';
  end if;
  if p_decision not in ('Approved','Rejected') then raise exception 'Choose Approve or Reject.'; end if;
  update public.school_staff_leave
  set status=p_decision,reviewed_by=auth.uid(),reviewed_at=now(),review_note=nullif(trim(coalesce(p_note,'')),'')
  where id=p_leave_id and status='Pending';
  if not found then raise exception 'This request is no longer pending.'; end if;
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
  where l.status='Approved' and l.end_date >= (now() at time zone 'Africa/Lagos')::date - 30
  order by l.start_date desc;
end $$;

create or replace function public.school_staff_record_leave(p_staff_id uuid,p_from date,p_to date,p_reason text default null)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can record staff leave.';
  end if;
  if p_staff_id is null or p_from is null or p_to is null or p_from>p_to then raise exception 'Choose a staff member and valid leave dates.'; end if;
  if not exists(select 1 from public.profiles p where p.id=p_staff_id and p.is_active=true and p.role <> 'parent') then raise exception 'The selected staff member is not active.'; end if;
  insert into public.school_staff_leave(staff_id,start_date,end_date,reason,created_by,status,reviewed_by,reviewed_at)
  values(p_staff_id,p_from,p_to,nullif(trim(coalesce(p_reason,'')),''),auth.uid(),'Approved',auth.uid(),now());
end $$;


-- Only approved leave requests affect attendance status.
create or replace function public.school_staff_attendance_report(p_from date, p_to date)
returns table(staff_id uuid, staff_name text, staff_role text, attendance_date date, check_in_at timestamptz, check_out_at timestamptz, attendance_status text)
language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner'
  ) then raise exception 'Only the active School Owner can view the staff attendance report.'; end if;
  if p_from is null or p_to is null or p_from>p_to or p_to-p_from>366 then
    raise exception 'Choose a valid date range of no more than 367 days.';
  end if;
  return query
  select p.id,coalesce(p.full_name,p.email,'School staff'),p.role,d.day::date,
    a.check_in_at,a.check_out_at,
    case
      when h.closure_date is not null then 'School Holiday'
      when exists(select 1 from public.school_staff_leave l where l.staff_id=p.id and l.status='Approved' and d.day::date between l.start_date and l.end_date) then 'Approved Leave'
      when a.check_in_at is null then 'No Check-In'
      when (a.check_in_at at time zone 'Africa/Lagos')::time>time '07:30' then 'Late'
      else 'Present'
    end
  from public.profiles p
  cross join generate_series(p_from::timestamp,p_to::timestamp,interval '1 day') d(day)
  left join public.school_staff_attendance a on a.staff_id=p.id and a.attendance_date=d.day::date
  left join public.school_calendar_closures h on d.day::date between h.closure_date and h.end_date
  where p.is_active=true and p.role<>'parent' and extract(isodow from d.day) between 1 and 5
  order by d.day desc,p.full_name;
end $$;

revoke all on function public.school_staff_attendance_report(date,date) from public,anon;
grant execute on function public.school_staff_attendance_report(date,date) to authenticated;

revoke all on function public.school_staff_request_leave(date,date,text) from public,anon;
revoke all on function public.school_staff_list_leave_requests() from public,anon;
revoke all on function public.school_staff_review_leave(uuid,text,text) from public,anon;
grant execute on function public.school_staff_request_leave(date,date,text) to authenticated;
grant execute on function public.school_staff_list_leave_requests() to authenticated;
grant execute on function public.school_staff_review_leave(uuid,text,text) to authenticated;
