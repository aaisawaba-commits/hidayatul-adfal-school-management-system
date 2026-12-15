-- Schedule the weekly Parent Portal attendance summary.
-- Before this migration, add a secret in Supabase Vault named:
--   parent_notifications_cron_secret
-- Use the same random value for the Edge Function secret:
--   PARENT_NOTIFICATIONS_CRON_SECRET
-- The Edge Function already checks this header before running the weekly job.
--
-- Runs every Friday at 16:00 UTC (17:00 Nigeria time).
-- If the Vault secret has not yet been added, the scheduled query safely does nothing.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

select cron.unschedule(jobid)
from cron.job
where jobname = 'parent-weekly-attendance';

select cron.schedule(
  'parent-weekly-attendance',
  '0 16 * * 5',
  $job$
    select net.http_post(
      url := 'https://kpendnweidrocsnrgjyg.supabase.co/functions/v1/parent-notifications',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'parent_notifications_cron_secret'
          limit 1
        )
      ),
      body := '{}'::jsonb
    )
    where exists (
      select 1
      from vault.decrypted_secrets
      where name = 'parent_notifications_cron_secret'
    );
  $job$
);
