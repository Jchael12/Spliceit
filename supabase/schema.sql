-- SplitInk Supabase schema.
-- Run in Supabase SQL Editor, then deploy with env vars set in Vercel.
-- The API uses the service-role key server-side, so RLS stays restrictive.

create table if not exists public.user_states (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version integer not null default 3,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_intents (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  reference text not null,
  status text not null check (status in ('pending', 'paid', 'cancelled')),
  data jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create unique index if not exists payment_intents_reference_key
  on public.payment_intents (reference);

-- Public profile for each account, so group members show real names.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  email text not null default '',
  updated_at timestamptz not null default now()
);

-- One shared document per group: { group, expenses, settlements, activity }.
create table if not exists public.groups (
  id text primary key,
  join_code text not null unique,
  data jsonb not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  revision integer not null default 1,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists avatar text not null default '';

-- Existing projects created before shared-group revisions need these columns.
alter table public.groups
  add column if not exists revision integer not null default 1;
alter table public.groups
  add column if not exists deleted_at timestamptz;

create table if not exists public.group_members (
  group_id text not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active'
    check (status in ('active', 'former')),
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists group_members_user_idx
  on public.group_members (user_id, status);

alter table public.user_states enable row level security;
alter table public.payment_intents enable row level security;
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;

-- New Supabase projects no longer grant table access to service_role by default.
-- The API uses the service-role (secret) key, so grant it explicitly.
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.user_states to service_role;
grant select, insert, update, delete on table public.payment_intents to service_role;
grant select, insert, update, delete on table public.profiles to service_role;
grant select, insert, update, delete on table public.groups to service_role;
grant select, insert, update, delete on table public.group_members to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;

comment on table public.user_states is
  'One versioned SplitInk private snapshot per authenticated user.';
comment on table public.payment_intents is
  'Demo payment requests. Never moves real money.';
comment on table public.groups is
  'Shared group document: group metadata, expenses, settlements and activity.';
comment on table public.group_members is
  'Who can open a shared group. Former members keep history but lose access.';
