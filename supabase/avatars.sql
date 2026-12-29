-- Existing profiles keep their name-based doodle.
alter table public.profiles add column if not exists avatar text not null default '';
notify pgrst, 'reload schema';
