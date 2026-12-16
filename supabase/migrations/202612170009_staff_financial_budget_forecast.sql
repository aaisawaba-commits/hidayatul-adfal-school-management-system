-- Owner-only monthly staff financial budgets. Forecast values are calculated in the application from paid payroll and expenses.
create table if not exists public.school_staff_monthly_budgets (
  id uuid primary key default gen_random_uuid(),
  budget_month date not null unique check (extract(day from budget_month)=1),
  payroll_budget numeric(14,2) not null default 0 check (payroll_budget>=0),
  expenses_budget numeric(14,2) not null default 0 check (expenses_budget>=0),
  notes text check (notes is null or length(notes)<=500),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists school_staff_monthly_budgets_month_idx on public.school_staff_monthly_budgets(budget_month);
alter table public.school_staff_monthly_budgets enable row level security;
revoke all on public.school_staff_monthly_budgets from anon, authenticated;

create or replace function public.school_staff_budget_list(p_from_month date,p_to_month date)
returns table(budget_month date,payroll_budget numeric,expenses_budget numeric,notes text,updated_at timestamptz)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
  raise exception 'Only the active School Owner can view staff budgets.';
 end if;
 if p_from_month is null or p_to_month is null or p_from_month>p_to_month then raise exception 'Choose a valid budget date range.'; end if;
 return query select b.budget_month,b.payroll_budget,b.expenses_budget,b.notes,b.updated_at
 from public.school_staff_monthly_budgets b where b.budget_month between p_from_month and p_to_month order by b.budget_month;
end $$;

create or replace function public.school_staff_budget_save(p_month date,p_payroll_budget numeric,p_expenses_budget numeric,p_notes text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
  raise exception 'Only the active School Owner can save staff budgets.';
 end if;
 if p_month is null or extract(day from p_month)<>1 or p_payroll_budget is null or p_payroll_budget<0 or p_expenses_budget is null or p_expenses_budget<0 or length(coalesce(p_notes,''))>500 then
  raise exception 'Enter a valid month, non-negative budget amounts and notes under 500 characters.';
 end if;
 insert into public.school_staff_monthly_budgets(budget_month,payroll_budget,expenses_budget,notes,created_by)
 values(p_month,p_payroll_budget,p_expenses_budget,nullif(trim(coalesce(p_notes,'')),''),auth.uid())
 on conflict(budget_month) do update set payroll_budget=excluded.payroll_budget,expenses_budget=excluded.expenses_budget,notes=excluded.notes,updated_at=now()
 returning id into v_id;
 return v_id;
end $$;

revoke all on function public.school_staff_budget_list(date,date) from public,anon;
revoke all on function public.school_staff_budget_save(date,numeric,numeric,text) from public,anon;
grant execute on function public.school_staff_budget_list(date,date) to authenticated;
grant execute on function public.school_staff_budget_save(date,numeric,numeric,text) to authenticated;
