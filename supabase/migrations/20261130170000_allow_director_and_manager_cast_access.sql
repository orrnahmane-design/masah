drop policy if exists "directors can add cast profiles" on public.cast_members;
drop policy if exists "directors can remove cast profiles" on public.cast_members;
drop policy if exists "directors can update cast profiles" on public.cast_members;
drop policy if exists "directors can view all cast profiles" on public.cast_members;

create policy "directors and managers can add cast profiles"
on public.cast_members for insert to authenticated
with check (
  coalesce(auth.jwt() -> 'app_metadata' -> 'roles', '[]'::jsonb) ?| array['director','manager']
  or auth.jwt() -> 'app_metadata' ->> 'role' in ('director','manager')
);

create policy "directors and managers can remove cast profiles"
on public.cast_members for delete to authenticated
using (
  coalesce(auth.jwt() -> 'app_metadata' -> 'roles', '[]'::jsonb) ?| array['director','manager']
  or auth.jwt() -> 'app_metadata' ->> 'role' in ('director','manager')
);

create policy "directors and managers can update cast profiles"
on public.cast_members for update to authenticated
using (
  coalesce(auth.jwt() -> 'app_metadata' -> 'roles', '[]'::jsonb) ?| array['director','manager']
  or auth.jwt() -> 'app_metadata' -> 'roles' ? 'manager'
  or auth.jwt() -> 'app_metadata' ->> 'role' in ('director','manager')
)
with check (
  coalesce(auth.jwt() -> 'app_metadata' -> 'roles', '[]'::jsonb) ?| array['director','manager']
  or auth.jwt() -> 'app_metadata' ->> 'role' in ('director','manager')
);

create policy "directors and managers can view all cast profiles"
on public.cast_members for select to authenticated
using (
  coalesce(auth.jwt() -> 'app_metadata' -> 'roles', '[]'::jsonb) ?| array['director','manager']
  or auth.jwt() -> 'app_metadata' ->> 'role' in ('director','manager')
);