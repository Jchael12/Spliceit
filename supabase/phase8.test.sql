-- Run in a test database after phase8.sql. All test writes roll back.
begin;
do $$
declare
  test_bucket text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if has_function_privilege('anon','public.spliceit_take(text,integer,integer)','execute')
     or has_function_privilege('authenticated','public.spliceit_sweep(text)','execute') then
    raise exception 'Unexpected browser access to maintenance functions';
  end if;
  if not public.spliceit_take(test_bucket,2,60) then raise exception 'First request blocked'; end if;
  if not public.spliceit_take(test_bucket,2,60) then raise exception 'Second request blocked'; end if;
  if public.spliceit_take(test_bucket,2,60) then raise exception 'Limit not enforced'; end if;
  update public.spliceit_limits set expires_at=now()-interval '1 second' where bucket=test_bucket;
  if not public.spliceit_take(test_bucket,2,60) then raise exception 'Expired limit persisted'; end if;
end $$;
rollback;
