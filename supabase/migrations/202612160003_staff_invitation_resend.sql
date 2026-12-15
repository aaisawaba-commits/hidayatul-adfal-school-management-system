-- Track the auth user created for each approved staff invitation so a mistyped
-- email can be safely replaced without deleting an activated staff account.
alter table public.school_account_requests
  add column if not exists invited_user_id uuid references auth.users(id) on delete set null,
  add column if not exists invited_at timestamptz;

update public.school_account_requests r
set invited_user_id = u.id,
    invited_at = coalesce(r.invited_at, u.created_at)
from auth.users u
where r.status = 'approved'
  and r.requested_type = 'staff'
  and r.invited_user_id is null
  and lower(u.email) = lower(r.email)
  and u.email_confirmed_at is null
  and (u.raw_user_meta_data ? 'invite_code');
