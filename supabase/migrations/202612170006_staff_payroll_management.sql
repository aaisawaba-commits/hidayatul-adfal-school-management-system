-- Owner-only staff payroll management. Amounts are stored in Nigerian Naira.
create table if not exists public.school_staff_salary (
  staff_id uuid primary key references public.profiles(id) on delete cascade,
  basic_salary numeric(14,2) not null default 0 check (basic_salary >= 0),
  allowance numeric(14,2) not null default 0 check (allowance >= 0),
  deduction numeric(14,2) not null default 0 check (deduction >= 0),
  effective_from date not null default (now() at time zone 'Africa/Lagos')::date,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.school_staff_payroll (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id),
  payroll_month date not null,
  basic_salary numeric(14,2) not null check (basic_salary >= 0),
  allowance numeric(14,2) not null default 0 check (allowance >= 0),
  deduction numeric(14,2) not null default 0 check (deduction >= 0),
  net_salary numeric(14,2) generated always as (basic_salary + allowance - deduction) stored,
  payment_status text not null default 'Pending' check (payment_status in ('Pending','Paid')),
  paid_at timestamptz,
  payment_reference text,
  payment_note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique(staff_id, payroll_month),
  check (payroll_month = date_trunc('month', payroll_month)::date),
  check (deduction <= basic_salary + allowance)
);

alter table public.school_staff_salary enable row level security;
alter table public.school_staff_payroll enable row level security;
revoke all on public.school_staff_salary from anon, authenticated;
revoke all on public.school_staff_payroll from anon, authenticated;

create or replace function public.school_payroll_staff_list()
returns table(staff_id uuid, staff_name text, staff_role text, basic_salary numeric, allowance numeric, deduction numeric, effective_from date)
language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can access payroll.';
  end if;
  return query
  select p.id,coalesce(p.full_name,p.email,'School staff'),p.role,
    coalesce(s.basic_salary,0),coalesce(s.allowance,0),coalesce(s.deduction,0),s.effective_from
  from public.profiles p
  left join public.school_staff_salary s on s.staff_id=p.id
  where p.is_active=true and p.role<>'parent'
  order by p.full_name;
end $$;

create or replace function public.school_payroll_save_salary(
  p_staff_id uuid,p_basic_salary numeric,p_allowance numeric default 0,p_deduction numeric default 0,p_effective_from date default current_date
) returns void language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can update salary details.';
  end if;
  if p_basic_salary is null or p_allowance is null or p_deduction is null or p_basic_salary<0 or p_allowance<0 or p_deduction<0 or p_deduction>p_basic_salary+p_allowance then
    raise exception 'Enter valid salary amounts. Deductions cannot exceed gross salary.';
  end if;
  if p_effective_from is null then raise exception 'Choose the salary effective date.'; end if;
  if not exists(select 1 from public.profiles p where p.id=p_staff_id and p.is_active=true and p.role<>'parent') then
    raise exception 'Select an active staff member.';
  end if;
  insert into public.school_staff_salary(staff_id,basic_salary,allowance,deduction,effective_from,updated_by,updated_at)
  values(p_staff_id,p_basic_salary,p_allowance,p_deduction,p_effective_from,auth.uid(),now())
  on conflict(staff_id) do update set basic_salary=excluded.basic_salary,allowance=excluded.allowance,
    deduction=excluded.deduction,effective_from=excluded.effective_from,updated_by=auth.uid(),updated_at=now();
end $$;

create or replace function public.school_payroll_generate(p_month date)
returns integer language plpgsql security definer set search_path=public
as $$
declare v_count integer;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can generate payroll.';
  end if;
  if p_month is null or p_month<>date_trunc('month',p_month)::date then
    raise exception 'Choose the first day of the selected month.';
  end if;
  insert into public.school_staff_payroll(staff_id,payroll_month,basic_salary,allowance,deduction,created_by)
  select p.id,p_month,s.basic_salary,s.allowance,s.deduction,auth.uid()
  from public.profiles p join public.school_staff_salary s on s.staff_id=p.id
  where p.is_active=true and p.role<>'parent' and s.effective_from<=((p_month + interval '1 month - 1 day')::date)
  on conflict(staff_id,payroll_month) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.school_payroll_list(p_month date)
returns table(payroll_id uuid,staff_id uuid,staff_name text,staff_role text,basic_salary numeric,allowance numeric,deduction numeric,net_salary numeric,payment_status text,paid_at timestamptz,payment_reference text,payment_note text)
language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can view payroll.';
  end if;
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'Choose a valid payroll month.'; end if;
  return query
  select r.id,r.staff_id,coalesce(p.full_name,p.email,'School staff'),p.role,r.basic_salary,r.allowance,r.deduction,r.net_salary,r.payment_status,r.paid_at,r.payment_reference,r.payment_note
  from public.school_staff_payroll r join public.profiles p on p.id=r.staff_id
  where r.payroll_month=p_month
  order by p.full_name;
end $$;

create or replace function public.school_payroll_mark_paid(p_payroll_id uuid,p_reference text default null,p_note text default null)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can record salary payments.';
  end if;
  update public.school_staff_payroll set payment_status='Paid',paid_at=now(),
    payment_reference=nullif(trim(coalesce(p_reference,'')),''),
    payment_note=nullif(trim(coalesce(p_note,'')),'')
  where id=p_payroll_id and payment_status='Pending';
  if not found then raise exception 'This payroll entry is already paid or no longer exists.'; end if;
end $$;

revoke all on function public.school_payroll_staff_list() from public,anon;
revoke all on function public.school_payroll_save_salary(uuid,numeric,numeric,numeric,date) from public,anon;
revoke all on function public.school_payroll_generate(date) from public,anon;
revoke all on function public.school_payroll_list(date) from public,anon;
revoke all on function public.school_payroll_mark_paid(uuid,text,text) from public,anon;
grant execute on function public.school_payroll_staff_list() to authenticated;
grant execute on function public.school_payroll_save_salary(uuid,numeric,numeric,numeric,date) to authenticated;
grant execute on function public.school_payroll_generate(date) to authenticated;
grant execute on function public.school_payroll_list(date) to authenticated;
grant execute on function public.school_payroll_mark_paid(uuid,text,text) to authenticated;
