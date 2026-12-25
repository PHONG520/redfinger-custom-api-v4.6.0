-- Redfinger Custom API V4.0 schema. Review before applying to an existing project.
-- These tables are additive; this script does not drop or overwrite existing tables.
create table if not exists public.devices (
  id text primary key,
  name text not null check (char_length(name) between 1 and 80),
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
create table if not exists public.sessions (
  token_hash text primary key,
  role text not null check (role in ('user','admin')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_expires_at_idx on public.sessions(expires_at);
create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  action text not null,
  actor text not null default 'system',
  ip text not null default '',
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_at_idx on public.audit_logs(created_at desc);
-- Backend uses the Supabase service-role key stored only in Render environment variables.
-- Do not expose that key to browser code. Keep RLS enabled for any direct client access.
alter table public.devices enable row level security;
alter table public.sessions enable row level security;
alter table public.audit_logs enable row level security;


-- Generated access keys are stored as hashes; the raw key is shown only once at creation.
create table if not exists public.access_keys (
  id text primary key,
  key_hash text not null unique,
  label text not null default 'Access key' check (char_length(label) between 1 and 80),
  duration_hours integer not null check (duration_hours between 1 and 87600),
  device_limit integer not null default 0 check (device_limit between 0 and 100000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index if not exists access_keys_expires_at_idx on public.access_keys(expires_at);
alter table public.access_keys enable row level security;

-- Link user sessions to generated keys so revocation also invalidates their sessions.
alter table public.sessions add column if not exists key_id text;
create index if not exists sessions_key_id_idx on public.sessions(key_id);
