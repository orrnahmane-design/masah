alter table public.cast_members
  add column if not exists character_name text,
  add column if not exists script_text text;