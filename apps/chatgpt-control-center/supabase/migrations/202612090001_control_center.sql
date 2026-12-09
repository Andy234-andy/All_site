-- Dedicated tables for the standalone ChatGPT Control Center.
-- Apply only to a new, dedicated Supabase project. Never apply to Tabegoro's database.
create table if not exists public.control_center_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  assignee text null check (assignee is null or char_length(assignee) <= 80),
  due_at timestamptz null,
  priority smallint not null default 2 check (priority between 1 and 3),
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists control_center_tasks_sort_idx on public.control_center_tasks (completed, due_at, created_at desc);

create table if not exists public.control_center_connections (
  provider text primary key check (provider in ('openai', 'github', 'vercel')),
  ciphertext text not null,
  iv text not null,
  auth_tag text not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.control_center_snapshots (
  id uuid primary key default gen_random_uuid(),
  captured_at timestamptz not null default now(),
  source_statuses jsonb not null default '{}'::jsonb,
  openai_data jsonb not null default '{}'::jsonb,
  github_data jsonb not null default '{}'::jsonb,
  vercel_data jsonb not null default '{}'::jsonb
);
create index if not exists control_center_snapshots_captured_idx on public.control_center_snapshots (captured_at desc);

create table if not exists public.control_center_reports (
  id uuid primary key default gen_random_uuid(),
  report_type text not null check (report_type in ('daily', 'weekly')),
  period_start timestamptz not null,
  period_end timestamptz not null,
  report_data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists control_center_reports_created_idx on public.control_center_reports (created_at desc);

alter table public.control_center_tasks enable row level security;
alter table public.control_center_connections enable row level security;
alter table public.control_center_snapshots enable row level security;
alter table public.control_center_reports enable row level security;

revoke all on public.control_center_tasks from anon, authenticated;
revoke all on public.control_center_connections from anon, authenticated;
revoke all on public.control_center_snapshots from anon, authenticated;
revoke all on public.control_center_reports from anon, authenticated;

grant all on public.control_center_tasks to service_role;
grant all on public.control_center_connections to service_role;
grant all on public.control_center_snapshots to service_role;
grant all on public.control_center_reports to service_role;