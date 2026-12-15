# Hidayatul Adfal School Management System

React + Vite frontend hosted on GitHub Pages, using the existing Supabase project for authentication and data.

## GitHub Pages
GitHub Actions builds and deploys the `dist` folder when code is pushed to `main`.

Expected URL:
https://aaisawaba-commits.github.io/hidayatul-adfal-school-management-system/

If Pages is not enabled automatically, open **Settings → Pages** and choose **GitHub Actions** as the deployment source.

## Supabase setup
The frontend uses the existing Supabase URL and publishable key in `src/supabase.ts`. Keep database Row Level Security and security triggers enabled.

Deploy the staff invitation function with the Supabase CLI:
```sh
supabase login
supabase link --project-ref kpendnweidrocsnrgjyg
supabase functions deploy staff-invite
supabase secrets set APP_URL=https://aaisawaba-commits.github.io/hidayatul-adfal-school-management-system/
```
The function uses the Supabase server-side service-role key from its protected Edge Function environment. Never put a service-role/secret key in frontend code or GitHub.

In Supabase Dashboard → Authentication → URL Configuration, add the GitHub Pages URL to allowed redirect URLs.

## Important before cutover
Historical attendance import from AppDeploy is a one-time legacy operation and is not included in this static build. Complete any remaining historical attendance import in the original AppDeploy application before switching. Keep the original deployment available until the GitHub Pages version has been tested.

This repository upload does not modify Supabase tables or school records.


## Student insights
The application includes a separate Student Statistics section for enrollment totals, gender distribution, class distribution, and registration trends. The Student Register workspace can be expanded or collapsed independently.
