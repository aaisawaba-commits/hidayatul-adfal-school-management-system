-- Cash-basis reporting helpers for the Owner-only School-Wide Financial Dashboard.
-- Paid amounts are grouped by the actual payment date in Africa/Lagos.
-- Pending commitments remain grouped by their payroll/expense month.
create or replace function public.school_financial_payroll_cashflow(
  p_from_date date,
  p_to_date date
)
returns table(
  activity_month date,
  payroll_paid numeric,
  payroll_pending numeric
)
language plpgsql
security definer
set search_path=public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p
    where p.id=auth.uid() and p.is_active=true and p.role='owner'
  ) then
    raise exception 'Only the active School Owner can view school financial cash flow.';
  end if;
  if p_from_date is null or p_to_date is null or p_from_date>p_to_date then
    raise exception 'Choose a valid financial date range.';
  end if;

  return query
  with paid as (
    select date_trunc('month', timezone('Africa/Lagos', r.paid_at))::date as month,
           coalesce(sum(r.net_salary),0)::numeric as amount
    from public.school_staff_payroll r
    where r.payment_status='Paid'
      and r.paid_at is not null
      and timezone('Africa/Lagos', r.paid_at)::date between p_from_date and p_to_date
    group by 1
  ),
  pending as (
    select r.payroll_month as month,
           coalesce(sum(r.net_salary),0)::numeric as amount
    from public.school_staff_payroll r
    where r.payment_status='Pending'
      and r.payroll_month between date_trunc('month',p_from_date)::date
                              and date_trunc('month',p_to_date)::date
    group by 1
  )
  select coalesce(p.month,q.month),
         coalesce(p.amount,0),
         coalesce(q.amount,0)
  from paid p
  full outer join pending q on q.month=p.month
  order by 1;
end;
$$;

create or replace function public.school_financial_expense_cashflow(
  p_from_date date,
  p_to_date date
)
returns table(
  expense_id uuid,
  expense_date date,
  amount numeric,
  payment_status text,
  paid_at timestamptz
)
language plpgsql
security definer
set search_path=public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p
    where p.id=auth.uid() and p.is_active=true and p.role='owner'
  ) then
    raise exception 'Only the active School Owner can view school financial cash flow.';
  end if;
  if p_from_date is null or p_to_date is null or p_from_date>p_to_date then
    raise exception 'Choose a valid financial date range.';
  end if;

  return query
  select e.id,e.expense_date,e.amount,e.payment_status,e.paid_at
  from public.school_staff_expenses e
  where (
    e.payment_status='Pending'
    and e.expense_date between p_from_date and p_to_date
  ) or (
    e.payment_status='Paid'
    and e.paid_at is not null
    and timezone('Africa/Lagos',e.paid_at)::date between p_from_date and p_to_date
  )
  order by coalesce(timezone('Africa/Lagos',e.paid_at)::date,e.expense_date) desc,e.created_at desc;
end;
$$;

revoke all on function public.school_financial_payroll_cashflow(date,date) from public,anon;
revoke all on function public.school_financial_expense_cashflow(date,date) from public,anon;
grant execute on function public.school_financial_payroll_cashflow(date,date) to authenticated;
grant execute on function public.school_financial_expense_cashflow(date,date) to authenticated;
