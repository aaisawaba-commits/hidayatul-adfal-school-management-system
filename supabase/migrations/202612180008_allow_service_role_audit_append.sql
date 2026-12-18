-- Allow trusted server-side Edge Functions to append audit events.
-- Do not grant UPDATE or DELETE: audit records remain append-only for service_role.
grant insert on table public.school_activity_audit_logs to service_role;
