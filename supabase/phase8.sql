-- Additive migration. Apply after schema.sql, before deploying the new API.
begin;
create table if not exists public.spliceit_limits (
  bucket text primary key,
  hits integer not null,
  expires_at timestamptz not null
);
create index if not exists spliceit_limits_expiry on public.spliceit_limits(expires_at);
create table if not exists public.spliceit_orphans (
  path text primary key,
  first_seen timestamptz not null default now()
);
alter table public.spliceit_limits enable row level security;
alter table public.spliceit_orphans enable row level security;
revoke all on public.spliceit_limits, public.spliceit_orphans from public, anon, authenticated;

create or replace function public.spliceit_take(p_bucket text, p_limit integer, p_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare allowed boolean;
begin
  if p_bucket !~ '^[a-f0-9]{64}$' or p_limit not between 1 and 100 or p_seconds not between 1 and 3600 then
    raise exception 'Invalid limit';
  end if;
  insert into public.spliceit_limits as b values (p_bucket, 1, now() + make_interval(secs => p_seconds))
  on conflict (bucket) do update set
    hits = case when b.expires_at <= now() then 1 else b.hits + 1 end,
    expires_at = case when b.expires_at <= now() then excluded.expires_at else b.expires_at end
  where b.expires_at <= now() or b.hits < p_limit
  returning true into allowed;
  return coalesce(allowed, false);
end $$;

-- Never delete storage metadata directly. Return only paths eligible for the Storage API.
create or replace function public.spliceit_sweep(p_path text default null)
returns table(path text) language plpgsql security definer set search_path = '' as $$
begin
  if p_path is null then
    delete from public.spliceit_limits where expires_at <= now();
    delete from public.spliceit_orphans q where not exists (
      select 1 from storage.objects o where o.bucket_id='spliceit-private-v1' and o.name=q.path
    );
    insert into public.spliceit_orphans(path)
      select o.name from storage.objects o
      where o.bucket_id='spliceit-private-v1'
        and o.name ~ '^media/[a-zA-Z0-9_-]{1,64}/[a-f0-9-]{36}[.]jpg$'
        and not exists (select 1 from public.groups g where g.id=split_part(o.name,'/',2)
          and g.deleted_at is null and strpos(g.data::text,split_part(o.name,'/',3))>0)
      on conflict do nothing;
  end if;
  delete from public.spliceit_orphans q using public.groups g
    where (p_path is null or p_path=q.path) and g.id=split_part(q.path,'/',2)
      and g.deleted_at is null and strpos(g.data::text,split_part(q.path,'/',3))>0;
  return query select q.path from public.spliceit_orphans q
    where (p_path is null or p_path=q.path) and q.first_seen < now()-interval '7 days'
    order by q.first_seen, q.path limit 20;
end $$;
revoke all on function public.spliceit_take(text,integer,integer), public.spliceit_sweep(text) from public, anon, authenticated;
grant execute on function public.spliceit_take(text,integer,integer), public.spliceit_sweep(text) to service_role;
commit;
