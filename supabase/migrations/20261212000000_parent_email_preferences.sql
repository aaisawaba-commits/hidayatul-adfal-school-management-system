-- Per-parent email delivery preferences. Missing rows mean email is enabled.
-- The service-role parent-notifications Edge Function reads and updates this table.
create table if not exists public.school_parent_email_preferences (
  parent_user_id uuid primary key references auth.users(id) on delete cascade,
  email_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.school_parent_email_preferences enable row level security;
revoke all on public.school_parent_email_preferences from anon, authenticated;
grant all on public.school_parent_email_preferences to service_role;
