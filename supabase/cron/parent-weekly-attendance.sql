-- Run this only after:
-- 1) deploying the parent-notifications Edge Function;
-- 2) setting the Edge Function secret PARENT_NOTIFICATIONS_CRON_SECRET;
-- 3) adding the same random value to Vault as
--    hidayatul_parent_notifications_cron_secret.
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
        'x-cron-secret', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'hidayatul_parent_notifications_cron_secret'
        )
      ),
      body := jsonb_build_object('action', 'weekly-attendance'),
      timeout_milliseconds := 60000
    ) as request_id;
  $$
);
