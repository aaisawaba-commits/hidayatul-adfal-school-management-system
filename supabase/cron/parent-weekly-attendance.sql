-- Run this only after:
-- 1) deploying the parent-notifications Edge Function;
-- 2) adding a Supabase Vault secret named
--    hidayatul_parent_notifications_service_key containing the project's
--    Supabase service-role/secret key.
--
-- 17:00 UTC every Friday = 18:00 in Lagos (Africa/Lagos).
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'hidayatul-parent-weekly-attendance',
  '0 17 * * 5',
  $$
    select net.http_post(
      url := 'https://kpendnweidrocsnrgjyg.supabase.co/functions/v1/parent-notifications',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'hidayatul_parent_notifications_service_key'
        ),
        'Authorization', 'Bearer ' || (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'hidayatul_parent_notifications_service_key'
        )
      ),
      body := jsonb_build_object('action', 'weekly-attendance'),
      timeout_milliseconds := 60000
    ) as request_id;
  $$
);
