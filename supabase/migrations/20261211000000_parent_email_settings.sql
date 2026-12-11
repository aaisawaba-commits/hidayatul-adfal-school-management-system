-- School-wide ON/OFF control for all parent email messages.
-- In-app Parent Portal notifications remain enabled when email is OFF.

create table if not exists public.school_parent_email_settings (
  id smallint primary key default 1 check (id = 1),
  email_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.school_parent_email_settings (id, email_enabled)
values (1, true)
on conflict (id) do nothing;

alter table public.school_parent_email_settings enable row level security;

drop policy if exists "School management can view parent email setting"
  on public.school_parent_email_settings;
create policy "School management can view parent email setting"
on public.school_parent_email_settings
for select to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active is true
      and p.role in ('owner', 'principal', 'headmaster')
  )
);

drop policy if exists "School management can update parent email setting"
  on public.school_parent_email_settings;
create policy "School management can update parent email setting"
on public.school_parent_email_settings
for update to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active is true
      and p.role in ('owner', 'principal', 'headmaster')
  )
)
with check (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active is true
      and p.role in ('owner', 'principal', 'headmaster')
  )
);

grant select, update on public.school_parent_email_settings to authenticated;
