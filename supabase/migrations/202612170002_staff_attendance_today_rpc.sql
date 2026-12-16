create or replace function public.school_staff_today_attendance()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_user uuid := auth.uid(); v_row public.school_staff_attendance;
begin
  if v_user is null or not exists (select 1 from public.profiles p where p.id=v_user and p.is_active=true and p.role <> 'parent') then
    raise exception 'Only active school staff can view staff attendance.';
  end if;
  select * into v_row from public.school_staff_attendance
  where staff_id=v_user and attendance_date=(now() at time zone 'Africa/Lagos')::date;
  if not found then return null; end if;
  return jsonb_build_object('attendance_date',v_row.attendance_date,'check_in_at',v_row.check_in_at,'check_out_at',v_row.check_out_at);
end $$;
revoke all on function public.school_staff_today_attendance() from public, anon;
grant execute on function public.school_staff_today_attendance() to authenticated;
