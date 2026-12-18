# Security Monitoring Runbook

This runbook describes the operational checks for the Hidayatul Adfal School Management System. It complements (but does not replace) application access controls, RLS, audit trails, backups, and automated source/dependency scanning.

## What is currently monitored automatically

- GitHub CodeQL workflow: static analysis of JavaScript/TypeScript source on pushes and pull requests to main, plus its configured scheduled run.
- GitHub dependency audit workflow: runs `npm audit --audit-level=high` on dependency changes, pull requests, and its configured schedule.
- Application audit records: staff activity, fee activity, and score-deletion history are recorded by the existing database audit mechanisms. The staff activity interface minimizes displayed/exported payloads and the database trigger migration records changed-field metadata rather than old/new field values.

These controls do not provide live monitoring of Supabase Auth sign-in failures or every denied database/API request.

## Supabase runtime checks (owner / authorized administrator)

Review the production Supabase project's logs regularly:

1. **Authentication logs** — look for repeated failed sign-ins, password/PIN guessing patterns, unexpected sign-in locations/devices where available, and unusual bursts of account recovery or signup activity.
2. **Postgres logs** — investigate repeated permission/RLS errors, unexpected privileged operations, unusual query failures, and suspicious database activity. A denied RLS query may be visible in database logs depending on logging configuration; do not assume every denial is retained.
3. **Edge Function logs** — review repeated 4xx/5xx responses, spikes in errors, unexpected caller patterns, and unusual activity in account, fee, backup, notification, and report-verification functions.
4. **GitHub Actions security workflows** — inspect each CodeQL and dependency-audit run. Treat a failed run or a new high/critical finding as requiring triage; a workflow file existing in the repository does not prove a scan passed.

Use the production project only. Do not paste passwords, PINs, access tokens, service-role keys, parent contact details, or student records into issues, chat, or logs.

## Suggested alert thresholds

These are operational starting points, not currently enforced automatic alerts:

- 5 or more failed sign-in attempts against one account within 15 minutes: investigate for credential guessing.
- 20 or more failed sign-ins from a repeated source within 15 minutes: investigate for automated abuse.
- A sudden increase in account-request submissions, function failures, or database permission errors: investigate before changing access controls.
- Any unexpected owner/admin account, role change, bulk export, or audit-log gap: treat as a priority security incident.

Thresholds should be tuned against normal school usage to avoid excessive false alarms. Supabase plan, log retention, and available alerting integrations determine what can be retained or notified automatically.

## Incident response

1. Record the UTC time window, affected service, relevant request/error identifiers, and the minimum evidence needed.
2. Do not copy secrets or student/parent personal data into incident notes.
3. If an account is suspected compromised, use Supabase Auth/admin controls to disable or secure that account and rotate its credentials through the approved process.
4. Review role assignments and recent staff/fee/score audit records for unexpected changes.
5. Preserve relevant logs before their retention period expires.
6. Fix the root cause, deploy through a reviewed pull request, and verify the affected workflows and user journeys.
7. Document the incident and follow-up actions without exposing personal data.

## Important coverage limitations

- Client-side login error handling is not a trustworthy security event source: direct calls to Supabase Auth can bypass the school website's UI.
- A browser-side event logger must never receive or store passwords, parent PINs, access tokens, or raw authentication responses.
- Complete failed-login telemetry and automatic alert delivery require a supported server-side Auth event/log integration and appropriate Supabase log access/retention. They cannot be safely enabled by changing GitHub source code alone.
- Do not add a client-side "failed login audit" and describe it as comprehensive monitoring.
- Existing database audit triggers record selected successful data changes; they do not automatically create an audit row for every blocked RLS read or failed request.

## Review cadence

- Weekly: check GitHub CodeQL and dependency-audit results, plus recent Supabase Auth and Edge Function errors.
- Monthly: review staff roles, audit-log access, backup availability, and whether log retention is adequate.
- Immediately: investigate suspected account compromise, unexpected privileged changes, or exposed credentials.


## Daily scheduled monitoring

A separate ChatGPT task named **School Security Check** is enabled for the project owner's connected Supabase account. It checks the latest 24 hours of production Auth, Auth Audit, PostgREST, Postgres, and Edge Function logs each day (Africa/Lagos schedule, approximately 08:00). It aggregates patterns and sends a notification when configured investigation thresholds are met. It is read-only and must not change database settings, roles, permissions, or school records.

The scheduled check depends on the Supabase connection and log availability in the ChatGPT account. It is supplementary operational monitoring, not an in-app alerting service, guaranteed 24/7 incident response, or replacement for Supabase-native alerting. If the connection is unavailable, the check should report that monitoring could not be completed. Thresholds are starting points and require human review; a 4xx or RLS denial alone does not prove an attack.
