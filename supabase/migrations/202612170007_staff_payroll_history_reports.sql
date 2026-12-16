-- Owner-only monthly payroll history and summary reporting.
create or replace function public.school_payroll_history(p_from_month date,p_to_month date)
returns table(
  payroll_month date,
  staff_count bigint,
  gross_total numeric,
  deduction_total numeric,
  net_total numeric,
  paid_total numeric,
  pending_total numeric
)
language plpgsql
security definer
set search_path=public
as $$
begin
  if auth.uid() is null or not exists(
    select 1 from public.profiles p
    where p.id=auth.uid() and p.is_active=true and p.role='owner'
  ) then
    raise exception 'Only the active School Owner can view payroll history.';
  end if;
  if p_from_month is null or p_to_month is null
     or p_from_month<>date_trunc('month',p_from_month)::date
     or p_to_month<>date_trunc('month',p_to_month)::date
     or p_from_month>p_to_month then
    raise exception 'Choose a valid payroll history date range.';
  end if;
  return query
  select r.payroll_month,
         count(*)::bigint,
         coalesce(sum(r.basic_salary+r.allowance),0)::numeric,
         coalesce(sum(r.deduction),0)::numeric,
         coalesce(sum(r.net_salary),0)::numeric,
         coalesce(sum(case when r.payment_status='Paid' then r.net_salary else 0 end),0)::numeric,
         coalesce(sum(case when r.payment_status='Pending' then r.net_salary else 0 end),0)::numeric
  from public.school_staff_payroll r
  where r.payroll_month between p_from_month and p_to_month
  group by r.payroll_month
  order by r.payroll_month desc;
end;
$$;
revoke all on function public.school_payroll_history(date,date) from public,anon;
grant execute on function public.school_payroll_history(date,date) to authenticated;
