create table public.cast_members (
  id uuid primary key default gen_random_uuid(),
  username text not null unique check (username = lower(username)),
  display_name text not null,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  invite_status text not null default 'pending'
    check (invite_status in ('pending', 'active', 'disabled')),
  created_at timestamptz not null default now()
);

alter table public.cast_members enable row level security;
grant select, insert, update, delete on public.cast_members to authenticated;

create policy "actors can view their own cast profile"
on public.cast_members for select to authenticated
using (auth_user_id = (select auth.uid()));

create policy "directors can view all cast profiles"
on public.cast_members for select to authenticated
using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'director');

create policy "directors can add cast profiles"
on public.cast_members for insert to authenticated
with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'director');

create policy "directors can update cast profiles"
on public.cast_members for update to authenticated
using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'director')
with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'director');

create policy "directors can remove cast profiles"
on public.cast_members for delete to authenticated
using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'director');

