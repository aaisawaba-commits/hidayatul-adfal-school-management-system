-- Immutable audit history for permanent staff and parent account deletion.
create table if not exists public.school_account_deletion_audit (
  id uuid primary key default gen_random_uuid(),
  account_type text not null check (account_type in ('staff','parent')),
  deleted_account_id uuid not null,
  deleted_account_name text not null,
  deleted_account_email text,
  deleted_account_role text,
  actor_id uuid,
  actor_name text not null,
  deleted_at timestamptz not null default now()
);
create index if not exists school_account_deletion_audit_deleted_at_idx
  on public.school_account_deletion_audit (deleted_at desc);
alter table public.school_account_deletion_audit enable row level security;
revoke all on public.school_account_deletion_audit from anon, authenticated;
grant all on public.school_account_deletion_audit to service_role;
