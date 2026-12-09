-- Parent accounts and private links to their children.
-- Parent link records are accessed only by the trusted parent-portal Edge Function.
create table if not exists public.school_parent_links (
  id uuid primary key default gen_random_uuid(),
  parent_user_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.school_students(id) on delete restrict,
  linked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (parent_user_id, student_id)
);

create index if not exists school_parent_links_parent_idx
  on public.school_parent_links(parent_user_id);
create index if not exists school_parent_links_student_idx
  on public.school_parent_links(student_id);

alter table public.school_parent_links enable row level security;
revoke all on public.school_parent_links from anon, authenticated;

-- Parent accounts use the existing profiles table with role = 'parent'.
-- No existing staff roles, student records, results or attendance are changed.
