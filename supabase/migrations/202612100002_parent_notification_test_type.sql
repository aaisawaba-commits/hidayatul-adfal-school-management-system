-- Allow a dedicated, parent-triggered notification test without publishing results.
alter table public.school_parent_notifications
  drop constraint if exists school_parent_notifications_notification_type_check;

alter table public.school_parent_notifications
  add constraint school_parent_notifications_notification_type_check
  check (notification_type in ('result_published', 'weekly_attendance', 'test'));
