-- Remove a staff member only from future payroll generation.
-- Historical monthly payroll rows (Paid and Pending) are deliberately retained.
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
    raise exception 'Only the active School Owner can remove salary details.';
  end if;

  if p_staff_id is null then
    raise exception 'Select a staff member.';
  end if;

  delete from public.school_staff_salary
  where staff_id = p_staff_id;

  if not found then
    raise exception 'This staff member has no saved salary details to remove.';
  end if;
end;
$$;

revoke all on function public.school_payroll_remove_salary(uuid) from public, anon;
grant execute on function public.school_payroll_remove_salary(uuid) to authenticated;
