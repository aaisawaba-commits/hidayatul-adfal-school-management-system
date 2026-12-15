-- Public account requests are stored separately from active school profiles.
-- No account or school-data access is created until an authorized manager approves.
create table if not exists public.school_account_requests (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null,
  requested_type text not null check (requested_type in ('staff','parent')),
  requested_section text not null check (requested_section in ('primary','junior','senior','all')),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  assigned_role text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists school_account_requests_status_created_idx
  on public.school_account_requests(status, created_at desc);
create unique index if not exists school_account_requests_one_pending_email_idx
  on public.school_account_requests(lower(email))
  where status = 'pending';

alter table public.school_account_requests enable row level security;
revoke all on public.school_account_requests from anon, authenticated;
grant all on public.school_account_requests to service_role;

comment on table public.school_account_requests is
  'Public account applications. Only the account-requests Edge Function using the service role may read or write this table.';
