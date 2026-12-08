create table public.staff_directory (
  work_email text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint staff_directory_email_check check (work_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
);

create table public.directory_categories (
  key text primary key,
  label text not null unique
);

alter table public.staff_directory enable row level security;
alter table public.directory_categories enable row level security;
revoke all on public.staff_directory from anon, authenticated;
revoke all on public.directory_categories from anon, authenticated;
grant all on public.staff_directory to service_role;
grant all on public.directory_categories to service_role;
