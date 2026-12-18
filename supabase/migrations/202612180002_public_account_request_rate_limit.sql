-- Rate-limit public account request submissions by client IP.
-- No school account or academic records are changed by this migration.

create table if not exists public.school_public_request_rate_limits (
  ip_hash text not null,
  window_start timestamptz not null,
  request_count integer not null default 0 check (request_count between 0 and 10),
  created_at timestamptz not null default now(),
  primary key (ip_hash, window_start)
);

alter table public.school_public_request_rate_limits enable row level security;

revoke all on table public.school_public_request_rate_limits from public, anon, authenticated, service_role;

create or replace function public.school_check_public_request_rate_limit(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_window_start timestamptz := date_trunc('hour', now());
  v_allowed boolean := false;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid rate-limit fingerprint';
  end if;

  -- Keep this small operational table bounded.
  delete from public.school_public_request_rate_limits
  where window_start < v_window_start - interval '48 hours';

  insert into public.school_public_request_rate_limits (ip_hash, window_start, request_count)
  values (p_ip_hash, v_window_start, 1)
  on conflict (ip_hash, window_start)
  do update set request_count = public.school_public_request_rate_limits.request_count + 1
  where public.school_public_request_rate_limits.request_count < 10
  returning true into v_allowed;

  return coalesce(v_allowed, false);
end;
$$;

revoke all on function public.school_check_public_request_rate_limit(text) from public, anon, authenticated;
grant execute on function public.school_check_public_request_rate_limit(text) to service_role;
