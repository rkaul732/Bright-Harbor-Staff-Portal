-- Staff portal data. All reads and writes go through authenticated server routes.
create table public.portal_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique check (email = lower(email)),
  role text not null default 'employee'
    check (role in ('employee', 'supervisor', 'director', 'super_admin')),
  must_reset boolean not null default true,
  activated_at timestamptz,
  created_at timestamptz not null default now()
);

create index portal_profiles_role_idx on public.portal_profiles (role);

create table public.portal_notifications (
  id bigint generated always as identity primary key,
  email text not null,
  status text not null default 'pending' check (status in ('pending', 'sent')),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index portal_notifications_pending_idx
  on public.portal_notifications (created_at)
  where status = 'pending';

alter table public.portal_profiles enable row level security;
alter table public.portal_notifications enable row level security;

-- Browsers cannot read the staff directory or notification queue directly.
revoke all on table public.portal_profiles, public.portal_notifications from anon, authenticated;
revoke all on sequence public.portal_notifications_id_seq from anon, authenticated;
grant select, insert, update, delete on table public.portal_profiles, public.portal_notifications to service_role;
grant usage, select on sequence public.portal_notifications_id_seq to service_role;
