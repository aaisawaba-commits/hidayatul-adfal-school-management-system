# Hidayatul Adfal School Management System

React + Vite frontend hosted on GitHub Pages, using the existing Supabase project for authentication and data.

## GitHub Pages
The workflow in `.github/workflows/deploy.yml` builds and deploys the app on pushes to `main`.
Public URL: https://aaisawaba-commits.github.io/hidayatul-adfal-school-management-system/

## Supabase setup
The frontend uses the existing Supabase URL and publishable key in `src/supabase.ts`. Database access must remain protected by RLS and database triggers/functions.

Deploy the staff invitation Edge Function from the repository root:
```sh
supabase login
supabase link --project-ref kpendnweidrocsnrgjyg
supabase functions deploy staff-invite
supabase secrets set APP_URL=https://aaisawaba-commits.github.io/hidayatul-adfal-school-management-system/
```
The function reads the Supabase server-side service-role key from its protected Edge Function environment. Never put a service-role/secret key in frontend code or GitHub.

In Supabase Dashboard → Authentication → URL Configuration, add the GitHub Pages URL to allowed redirect URLs.

## Migration note
Historical attendance import from the old AppDeploy database is a one-time operation and is intentionally not enabled in the static build. Complete any remaining historical attendance import in the original AppDeploy app before cutover. Keep the old deployment available until this version has been tested.
No database tables or records are changed by this repository upload.
