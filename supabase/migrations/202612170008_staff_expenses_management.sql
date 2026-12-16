-- Owner-only staff expense management. Payroll remains recorded separately to prevent double counting.
create table if not exists public.school_staff_expenses (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id),
  expense_date date not null,
  category text not null check (category in ('Transport','Medical Support','Training','Welfare','Other')),
  amount numeric(14,2) not null check (amount > 0),
  description text not null check (length(trim(description)) between 2 and 500),
  payment_status text not null default 'Pending' check (payment_status in ('Pending','Paid')),
  paid_at timestamptz,
  payment_reference text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((payment_status='Pending' and paid_at is null) or (payment_status='Paid' and paid_at is not null))
);
create index if not exists school_staff_expenses_date_idx on public.school_staff_expenses(expense_date desc);
create index if not exists school_staff_expenses_staff_date_idx on public.school_staff_expenses(staff_id,expense_date desc);
alter table public.school_staff_expenses enable row level security;
revoke all on public.school_staff_expenses from anon, authenticated;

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
  select e.id,e.staff_id,coalesce(p.full_name,p.email,'School staff'),p.role,e.expense_date,
         e.category,e.amount,e.description,e.payment_status,e.paid_at,e.payment_reference,e.created_at
  from public.school_staff_expenses e
  join public.profiles p on p.id=e.staff_id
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
declare v_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can save staff expenses.';
  end if;
  if p_staff_id is null or not exists(select 1 from public.profiles p where p.id=p_staff_id and p.is_active=true and p.role<>'parent') then
    raise exception 'Select an active staff member.';
  end if;
  if p_expense_date is null or p_category is null or p_category not in ('Transport','Medical Support','Training','Welfare','Other')
     or p_amount is null or p_amount<=0 or length(trim(coalesce(p_description,''))) not between 2 and 500 then
    raise exception 'Enter a valid date, category, amount and description.';
  end if;
  if p_expense_id is null then
    insert into public.school_staff_expenses(staff_id,expense_date,category,amount,description,created_by)
    values(p_staff_id,p_expense_date,p_category,p_amount,trim(p_description),auth.uid())
    returning id into v_id;
  else
    update public.school_staff_expenses
      set staff_id=p_staff_id,expense_date=p_expense_date,category=p_category,
          amount=p_amount,description=trim(p_description),updated_at=now()
    where id=p_expense_id and payment_status='Pending'
    returning id into v_id;
    if v_id is null then raise exception 'Only an existing pending expense can be edited.'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.school_staff_expense_mark_paid(p_expense_id uuid,p_reference text default null)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can record staff expense payments.';
  end if;
  update public.school_staff_expenses
    set payment_status='Paid',paid_at=now(),payment_reference=nullif(trim(coalesce(p_reference,'')),''),updated_at=now()
  where id=p_expense_id and payment_status='Pending';
  if not found then raise exception 'This expense is already paid or no longer exists.'; end if;
end $$;

create or replace function public.school_staff_expense_delete(p_expense_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='owner') then
    raise exception 'Only the active School Owner can delete staff expenses.';
  end if;
  delete from public.school_staff_expenses where id=p_expense_id and payment_status='Pending';
  if not found then raise exception 'Only a pending expense can be deleted.'; end if;
end $$;

revoke all on function public.school_staff_expense_list(date,date,text,uuid) from public,anon;
revoke all on function public.school_staff_expense_save(uuid,uuid,date,text,numeric,text) from public,anon;
revoke all on function public.school_staff_expense_mark_paid(uuid,text) from public,anon;
revoke all on function public.school_staff_expense_delete(uuid) from public,anon;
grant execute on function public.school_staff_expense_list(date,date,text,uuid) to authenticated;
grant execute on function public.school_staff_expense_save(uuid,uuid,date,text,numeric,text) to authenticated;
grant execute on function public.school_staff_expense_mark_paid(uuid,text) to authenticated;
grant execute on function public.school_staff_expense_delete(uuid) to authenticated;
