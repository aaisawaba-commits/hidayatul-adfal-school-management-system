-- Owner-only class rename and safe deletion.
-- Rename keeps current operational records linked to the renamed class.
-- Delete is refused while any operational school data still references the class.

drop policy if exists school_classes_admin_update on public.school_classes;
create policy school_classes_owner_update
on public.school_classes
for update
to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active = true
      and p.role = 'owner'
  )
)
with check (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active = true
      and p.role = 'owner'
  )
);

drop policy if exists school_classes_admin_delete on public.school_classes;
create policy school_classes_owner_delete
on public.school_classes
for delete
to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active = true
      and p.role = 'owner'
  )
);

create or replace function public.school_rename_class(
  p_old_class_name text,
  p_new_class_name text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_old text := btrim(coalesce(p_old_class_name, ''));
  v_new text := btrim(coalesce(p_new_class_name, ''));
begin
  select role into v_role
  from public.profiles
  where id = v_actor and is_active = true;

  if v_actor is null or v_role is distinct from 'owner' then
    raise exception 'Only the active Owner can rename classes.';
  end if;
  if v_old = '' or v_new = '' or length(v_new) > 80 then
    raise exception 'Enter a valid class name (1–80 characters).';
  end if;
  if lower(v_old) = lower(v_new) then
    raise exception 'The new class name must be different.';
  end if;

  perform pg_advisory_xact_lock(hashtext('school_classes'), hashtext(v_old));

  if not exists (select 1 from public.school_classes where class_name = v_old) then
    raise exception 'The selected class does not exist.';
  end if;
  if exists (select 1 from public.school_classes where lower(class_name) = lower(v_new)) then
    raise exception 'A class with that name already exists.';
  end if;

  update public.school_students set class_name = v_new where class_name = v_old;
  update public.school_results set class_name = v_new where class_name = v_old;
  update public.school_attendance set class_name = v_new where class_name = v_old;
  update public.school_assignments set class_name = v_new where class_name = v_old;
  update public.school_fee_accounts set class_name = v_new where class_name = v_old;
  update public.school_fee_configurations set class_name = v_new where class_name = v_old;
  update public.school_classes set class_name = v_new where class_name = v_old;

  return jsonb_build_object('ok', true, 'oldClassName', v_old, 'newClassName', v_new);
end;
$function$;

revoke all on function public.school_rename_class(text, text) from public, anon;
grant execute on function public.school_rename_class(text, text) to authenticated;

create or replace function public.school_delete_class(p_class_name text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_class text := btrim(coalesce(p_class_name, ''));
begin
  select role into v_role
  from public.profiles
  where id = v_actor and is_active = true;

  if v_actor is null or v_role is distinct from 'owner' then
    raise exception 'Only the active Owner can delete classes.';
  end if;
  if v_class = '' then
    raise exception 'Choose a valid class.';
  end if;

  perform pg_advisory_xact_lock(hashtext('school_classes'), hashtext(v_class));

  if not exists (select 1 from public.school_classes where class_name = v_class) then
    raise exception 'The selected class does not exist.';
  end if;

  if exists (select 1 from public.school_students where class_name = v_class)
     or exists (select 1 from public.school_results where class_name = v_class)
     or exists (select 1 from public.school_attendance where class_name = v_class)
     or exists (select 1 from public.school_assignments where class_name = v_class)
     or exists (select 1 from public.school_fee_accounts where class_name = v_class)
     or exists (select 1 from public.school_fee_configurations where class_name = v_class) then
    raise exception 'This class still has students or school records. Move or resolve those records before deleting the class.';
  end if;

  delete from public.school_classes where class_name = v_class;
  return jsonb_build_object('ok', true, 'deletedClassName', v_class);
end;
$function$;

revoke all on function public.school_delete_class(text) from public, anon;
grant execute on function public.school_delete_class(text) to authenticated;
