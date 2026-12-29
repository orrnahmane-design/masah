create table public.production_settings (
 id boolean primary key default true check (id),
 title text not null check (char_length(title) between 1 and 120)
);
alter table public.production_settings enable row level security;
revoke all on public.production_settings from anon, authenticated;
grant select, update on public.production_settings to authenticated;
create policy "Signed in cast can read production name" on public.production_settings
 for select to authenticated using (true);
create policy "Managers can update production name" on public.production_settings
 for update to authenticated using ((select public.masah_can_manage()))
 with check ((select public.masah_can_manage()));