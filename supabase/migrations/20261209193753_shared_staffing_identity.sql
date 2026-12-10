-- Portal profiles now identify staff from the Bright Harbor Staffing Auth project.
-- The portal database keeps roles and directory data; it does not store passwords.
alter table public.portal_profiles
  drop constraint portal_profiles_id_fkey;

alter table public.portal_profiles
  alter column id set default gen_random_uuid(),
  alter column must_reset set default false;

update public.portal_profiles
set must_reset = false,
    activated_at = coalesce(activated_at, now())
where must_reset;
