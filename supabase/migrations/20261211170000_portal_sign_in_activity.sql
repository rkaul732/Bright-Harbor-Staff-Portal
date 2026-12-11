-- Successful Portal sign-ins and the latest historical sign-in known to shared Auth.
create table public.portal_sign_in_events (
  id bigint generated always as identity primary key,
  email text not null,
  signed_in_at timestamptz not null default now(),
  source text not null default 'portal'
    check (source in ('portal', 'shared_latest_known'))
);

create index portal_sign_in_events_recent_idx
  on public.portal_sign_in_events (signed_in_at desc, id desc);
create index portal_sign_in_events_email_recent_idx
  on public.portal_sign_in_events (email, signed_in_at desc);

alter table public.portal_sign_in_events enable row level security;
revoke all on public.portal_sign_in_events from anon, authenticated;
revoke all on sequence public.portal_sign_in_events_id_seq from anon, authenticated;
grant select, insert on public.portal_sign_in_events to service_role;
grant usage, select on sequence public.portal_sign_in_events_id_seq to service_role;
