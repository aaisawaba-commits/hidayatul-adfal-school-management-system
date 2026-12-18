-- Remove a staff member from future payroll without deleting historical payroll snapshots.
create or replace function public.school_payroll_remove_salary(p_staff_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff_name text;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active = true and p.role = 'owner'
  ) then
    raise exception 'Only the active School Owner can remove staff from future payroll.';
  end if;
  if p_staff_id is null then raise exception 'Select a staff member.'; end if;
  select coalesce(p.full_name, p.email, 'School staff')
    into v_staff_name
  from public.profiles p
  where p.id = p_staff_id and p.role <> 'parent';
  if not found then raise exception 'The selected staff member was not found.'; end if;
  delete from public.school_staff_salary where staff_id = p_staff_id;
  if found then
    insert into public.school_activity_audit_logs
      (actor_id, action, entity_type, entity_id, details)
    values
      (auth.uid(), 'staff_removed_from_future_payroll', 'staff_salary',
       p_staff_id::text,
       jsonb_build_object('staff_name', v_staff_name, 'staff_id', p_staff_id,
                          'historical_payroll_preserved', true));
  end if;
end;
$$;
revoke all on function public.school_payroll_remove_salary(uuid) from public, anon;
grant execute on function public.school_payroll_remove_salary(uuid) to authenticated;
