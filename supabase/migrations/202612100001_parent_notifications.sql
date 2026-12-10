-- Parent in-app notifications and email delivery tracking.
-- This migration adds a new table only; it does not modify parent accounts or links.

create table if not exists public.school_parent_notifications (
  id uuid primary key default gen_random_uuid(),
  parent_user_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid references public.school_students(id) on delete cascade,
  notification_type text not null check (notification_type in ('result_published', 'weekly_attendance')),
  event_key text not null unique,
  title text not null,
  body text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  email_status text not null default 'pending' check (email_status in ('pending', 'sent', 'failed', 'skipped')),
  email_sent_at timestamptz,
  email_error text
);

create index if not exists school_parent_notifications_parent_created_idx
  on public.school_parent_notifications (parent_user_id, created_at desc);

create index if not exists school_parent_notifications_email_pending_idx
  on public.school_parent_notifications (email_status, created_at)
  where email_status in ('pending', 'failed');

alter table public.school_parent_notifications enable row level security;

revoke all on public.school_parent_notifications from anon, authenticated;
grant select on public.school_parent_notifications to authenticated;
grant update (read_at) on public.school_parent_notifications to authenticated;

drop policy if exists "Parents can read their own notifications" on public.school_parent_notifications;
create policy "Parents can read their own notifications"
  on public.school_parent_notifications
  for select to authenticated
  using (parent_user_id = auth.uid());

drop policy if exists "Parents can mark their own notifications read" on public.school_parent_notifications;
create policy "Parents can mark their own notifications read"
  on public.school_parent_notifications
  for update to authenticated
  using (parent_user_id = auth.uid())
  with check (parent_user_id = auth.uid());
