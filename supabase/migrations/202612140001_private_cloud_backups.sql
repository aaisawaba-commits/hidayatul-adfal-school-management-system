-- Hidayatul Adfal School Management System
-- Private cloud backup storage. Run once in Supabase SQL Editor.
-- Each active School Owner can access only files in their own user-id folder.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'hidayatul-adfal-cloud-backups',
  'hidayatul-adfal-cloud-backups',
  false,
  52428800,
  array['application/json']
)
on conflict (id) do update
set public = false,
    file_size_limit = 52428800,
    allowed_mime_types = array['application/json'];

drop policy if exists "School owners read their own cloud backups" on storage.objects;
create policy "School owners read their own cloud backups"
on storage.objects for select to authenticated
using (
  bucket_id = 'hidayatul-adfal-cloud-backups'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'owner' and p.is_active = true
  )
);

drop policy if exists "School owners upload their own cloud backups" on storage.objects;
create policy "School owners upload their own cloud backups"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'hidayatul-adfal-cloud-backups'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'owner' and p.is_active = true
  )
);

drop policy if exists "School owners update their own cloud backups" on storage.objects;
create policy "School owners update their own cloud backups"
on storage.objects for update to authenticated
using (
  bucket_id = 'hidayatul-adfal-cloud-backups'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'owner' and p.is_active = true
  )
)
with check (
  bucket_id = 'hidayatul-adfal-cloud-backups'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'owner' and p.is_active = true
  )
);

drop policy if exists "School owners delete their own cloud backups" on storage.objects;
create policy "School owners delete their own cloud backups"
on storage.objects for delete to authenticated
using (
  bucket_id = 'hidayatul-adfal-cloud-backups'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'owner' and p.is_active = true
  )
);
