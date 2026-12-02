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

alter table public.user_states enable row level security;
alter table public.payment_intents enable row level security;

comment on table public.user_states is
  'One versioned SplitInk state snapshot per authenticated user.';
comment on table public.payment_intents is
  'Demo payment requests. Never moves real money.';
