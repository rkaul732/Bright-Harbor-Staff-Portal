-- Keep Staffing-derived access in sync while honoring role changes made by a Portal Super Admin.
alter table public.portal_profiles
  add column role_override boolean not null default false;
