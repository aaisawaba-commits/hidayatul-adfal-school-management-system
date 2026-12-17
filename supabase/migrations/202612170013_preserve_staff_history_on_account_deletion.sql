-- Preserve payroll and expense history when a staff login is permanently removed.
-- Historical records retain the former staff identity as immutable snapshots.
alter table public.school_staff_payroll
  add column if not exists staff_name_snapshot text,
  add column if not exists staff_role_snapshot text;
update public.school_staff_payroll r
set staff_name_snapshot = coalesce(nullif(p.full_name, ''), p.email, 'Former staff'),
    staff_role_snapshot = p.role
from public.profiles p
where p.id = r.staff_id
  and (r.staff_name_snapshot is null or r.staff_role_snapshot is null);
alter table public.school_staff_payroll alter column staff_id drop not null;
alter table public.school_staff_payroll drop constraint if exists school_staff_payroll_staff_id_fkey;
alter table public.school_staff_payroll
  add constraint school_staff_payroll_staff_id_fkey
  foreign key (staff_id) references public.profiles(id) on delete set null;

alter table public.school_staff_expenses
  add column if not exists staff_name_snapshot text,
  add column if not exists staff_role_snapshot text;
update public.school_staff_expenses e
set staff_name_snapshot = coalesce(nullif(p.full_name, ''), p.email, 'Former staff'),
    staff_role_snapshot = p.role
from public.profiles p
where p.id = e.staff_id
  and (e.staff_name_snapshot is null or e.staff_role_snapshot is null);
alter table public.school_staff_expenses alter column staff_id drop not null;
alter table public.school_staff_expenses drop constraint if exists school_staff_expenses_staff_id_fkey;
alter table public.school_staff_expenses
  add constraint school_staff_expenses_staff_id_fkey
  foreign key (staff_id) references public.profiles(id) on delete set null;

create or replace function public.school_payroll_generate(p_month date)
returns integer language plpgsql security definer set search_path=public as $$
declare v_count integer;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then raise exception 'Only the active School Owner can generate payroll.'; end if;
 if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'Choose the first day of the selected month.'; end if;
 insert into public.school_staff_payroll(staff_id,payroll_month,basic_salary,allowance,deduction,created_by,staff_name_snapshot,staff_role_snapshot)
 select p.id,p_month,s.basic_salary,s.allowance,s.deduction,auth.uid(),coalesce(nullif(p.full_name,''),p.email,'School staff'),p.role
 from public.profiles p join public.school_staff_salary s on s.staff_id=p.id
 where p.is_active=true and p.role<>'parent' and s.effective_from<=((p_month + interval '1 month - 1 day')::date)
 on conflict(staff_id,payroll_month) do nothing;
 get diagnostics v_count = row_count; return v_count;
end $$;

create or replace function public.school_payroll_list(p_month date)
returns table(payroll_id uuid,staff_id uuid,staff_name text,staff_role text,basic_salary numeric,allowance numeric,deduction numeric,net_salary numeric,payment_status text,paid_at timestamptz,payment_reference text,payment_note text)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then raise exception 'Only the active School Owner can view payroll.'; end if;
 if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'Choose a valid payroll month.'; end if;
 return query select r.id,r.staff_id,coalesce(p.full_name,p.email,r.staff_name_snapshot,'Former staff'),coalesce(p.role,r.staff_role_snapshot,'former_staff'),r.basic_salary,r.allowance,r.deduction,r.net_salary,r.payment_status,r.paid_at,r.payment_reference,r.payment_note
 from public.school_staff_payroll r left join public.profiles p on p.id=r.staff_id where r.payroll_month=p_month order by coalesce(p.full_name,r.staff_name_snapshot,'Former staff');
end $$;

create or replace function public.school_staff_expense_list(
  p_from_date date, p_to_date date, p_category text default null, p_staff_id uuid default null
)
returns table(
  expense_id uuid, staff_id uuid, staff_name text, staff_role text, expense_date date,
  category text, amount numeric, description text, payment_status text, paid_at timestamptz,
  payment_reference text, created_at timestamptz
)
language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can view staff expenses.';
  end if;
  if p_from_date is null or p_to_date is null or p_from_date>p_to_date then
    raise exception 'Choose a valid expense date range.';
  end if;
  return query
  select e.id,e.staff_id,coalesce(p.full_name,p.email,e.staff_name_snapshot,'Former staff'),coalesce(p.role,e.staff_role_snapshot,'former_staff'),e.expense_date,
         e.category,e.amount,e.description,e.payment_status,e.paid_at,e.payment_reference,e.created_at
  from public.school_staff_expenses e
  left join public.profiles p on p.id=e.staff_id
  where e.expense_date between p_from_date and p_to_date
    and (p_category is null or e.category=p_category)
    and (p_staff_id is null or e.staff_id=p_staff_id)
  order by e.expense_date desc,e.created_at desc;
end $$;

create or replace function public.school_staff_expense_save(
  p_expense_id uuid, p_staff_id uuid, p_expense_date date, p_category text,
  p_amount numeric, p_description text
)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_name text; v_role text;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can save staff expenses.';
  end if;
  select coalesce(nullif(p.full_name,''),p.email,'School staff'),p.role into v_name,v_role
  from public.profiles p where p.id=p_staff_id and p.is_active=true and p.role<>'parent';
  if p_staff_id is null or v_name is null then raise exception 'Select an active staff member.'; end if;
  if p_expense_date is null or p_category is null or p_category not in ('Transport','Medical Support','Training','Welfare','Other')
     or p_amount is null or p_amount<=0 or length(trim(coalesce(p_description,''))) not between 2 and 500 then
    raise exception 'Enter a valid date, category, amount and description.';
  end if;
  if p_expense_id is null then
    insert into public.school_staff_expenses(staff_id,expense_date,category,amount,description,created_by,staff_name_snapshot,staff_role_snapshot)
    values(p_staff_id,p_expense_date,p_category,p_amount,trim(p_description),auth.uid(),v_name,v_role)
    returning id into v_id;
  else
    update public.school_staff_expenses
      set staff_id=p_staff_id,expense_date=p_expense_date,category=p_category,amount=p_amount,
          description=trim(p_description),staff_name_snapshot=v_name,staff_role_snapshot=v_role,updated_at=now()
    where id=p_expense_id and payment_status='Pending'
    returning id into v_id;
    if v_id is null then raise exception 'Only an existing pending expense can be edited.'; end if;
  end if;
  return v_id;
end $$;

grant execute on function public.school_payroll_generate(date) to authenticated;
grant execute on function public.school_payroll_list(date) to authenticated;
grant execute on function public.school_staff_expense_list(date,date,text,uuid) to authenticated;
grant execute on function public.school_staff_expense_save(uuid,uuid,date,text,numeric,text) to authenticated;
