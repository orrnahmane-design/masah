create schema if not exists masah_private;
revoke all on schema masah_private from public, anon, authenticated;

create or replace function public.masah_can_manage()
returns boolean language sql stable security invoker set search_path = ''
as $$
  select coalesce((auth.jwt()->'app_metadata'->>'role') in ('director','manager'),false)
    or coalesce((auth.jwt()->'app_metadata'->'roles') ?| array['director','manager'],false)
$$;
revoke all on function public.masah_can_manage() from public, anon;
grant execute on function public.masah_can_manage() to authenticated;

create table public.rehearsal_plans (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps)='array'),
  updated_at timestamptz not null default now()
);
alter table public.rehearsal_plans enable row level security;
revoke all on public.rehearsal_plans from anon, authenticated;
grant select, insert, update, delete on public.rehearsal_plans to authenticated;
create policy "Managers maintain rehearsal plans" on public.rehearsal_plans
for all to authenticated using ((select public.masah_can_manage()))
with check ((select public.masah_can_manage()));

create table public.rehearsal_sessions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.rehearsal_plans(id),
  title text not null,
  status text not null check (status in ('active','completed','ended')),
  current_index integer not null default 0,
  total_steps integer not null,
  current_actor_user_id uuid,
  current_actor_name text,
  current_text text,
  participant_user_ids uuid[] not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index rehearsal_one_active on public.rehearsal_sessions ((true)) where status='active';
alter table public.rehearsal_sessions enable row level security;
revoke all on public.rehearsal_sessions from anon, authenticated;
grant select on public.rehearsal_sessions to authenticated;
create policy "Participants can see rehearsals" on public.rehearsal_sessions for select to authenticated
using ((select public.masah_can_manage()) or (select auth.uid()) = any(participant_user_ids));

create table masah_private.rehearsal_steps (
  session_id uuid not null references public.rehearsal_sessions(id) on delete cascade,
  step_index integer not null,
  actor_user_id uuid not null,
  actor_name text not null,
  line_text text not null,
  primary key(session_id,step_index)
);
alter table masah_private.rehearsal_steps enable row level security;
revoke all on masah_private.rehearsal_steps from public, anon, authenticated;

create or replace function public.start_masah_rehearsal(p_plan_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  p public.rehearsal_plans%rowtype;
  member record;
  item record;
  sid uuid := gen_random_uuid();
  participants uuid[] := array[]::uuid[];
  first_actor uuid;
  first_name text;
  first_text text;
begin
  if auth.uid() is null or not public.masah_can_manage() then raise exception 'Not authorized'; end if;
  perform pg_advisory_xact_lock(71308421);
  if exists(select 1 from public.rehearsal_sessions where status='active') then
    raise exception 'A rehearsal is already active';
  end if;
  select * into p from public.rehearsal_plans where id=p_plan_id for share;
  if not found then raise exception 'Plan not found'; end if;
  if jsonb_array_length(p.steps) not between 1 and 500 then raise exception 'Invalid number of steps'; end if;
  for item in select value, ordinality from jsonb_array_elements(p.steps) with ordinality loop
    if jsonb_typeof(item.value->'text') is distinct from 'string'
       or char_length(btrim(item.value->>'text')) not between 1 and 20000 then
      raise exception 'Invalid step text';
    end if;
    select auth_user_id, display_name into member from public.cast_members
      where id::text=item.value->>'actor_id' and auth_user_id is not null and invite_status='active';
    if not found then raise exception 'Invalid actor'; end if;
    if not member.auth_user_id = any(participants) then
      participants := array_append(participants,member.auth_user_id);
    end if;
    if item.ordinality=1 then
      first_actor := member.auth_user_id;
      first_name := member.display_name;
      first_text := item.value->>'text';
    end if;
  end loop;
  insert into public.rehearsal_sessions(id,plan_id,title,status,total_steps,current_actor_user_id,current_actor_name,current_text,participant_user_ids,created_by)
  values(sid,p.id,p.title,'active',jsonb_array_length(p.steps),first_actor,first_name,first_text,participants,auth.uid());
  for item in select value, ordinality from jsonb_array_elements(p.steps) with ordinality loop
    insert into masah_private.rehearsal_steps(session_id,step_index,actor_user_id,actor_name,line_text)
      select sid,(item.ordinality-1)::integer,auth_user_id,display_name,item.value->>'text'
      from public.cast_members where id::text=item.value->>'actor_id';
  end loop;
  return sid;
end $$;

create or replace function public.advance_masah_rehearsal(p_session_id uuid,p_expected_index integer,p_skip boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  s public.rehearsal_sessions%rowtype;
  n masah_private.rehearsal_steps%rowtype;
begin
  if auth.uid() is null then raise exception 'Not authorized'; end if;
  select * into s from public.rehearsal_sessions where id=p_session_id for update;
  if not found or s.status<>'active' then raise exception 'Rehearsal is not active'; end if;
  if p_expected_index is distinct from s.current_index then raise exception 'Turn already changed'; end if;
  if p_skip then
    if not public.masah_can_manage() then raise exception 'Not authorized'; end if;
  elsif auth.uid() is distinct from s.current_actor_user_id then
    raise exception 'It is not your turn';
  end if;
  if s.current_index+1 >= s.total_steps then
    update public.rehearsal_sessions set status='completed',current_actor_user_id=null,
      current_actor_name=null,current_text=null,updated_at=now() where id=s.id;
    return;
  end if;
  select * into strict n from masah_private.rehearsal_steps
    where session_id=s.id and step_index=s.current_index+1;
  update public.rehearsal_sessions set current_index=s.current_index+1,
    current_actor_user_id=n.actor_user_id,current_actor_name=n.actor_name,
    current_text=n.line_text,updated_at=now() where id=s.id;
end $$;

create or replace function public.end_masah_rehearsal(p_session_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.masah_can_manage() then raise exception 'Not authorized'; end if;
  update public.rehearsal_sessions set status='ended',current_actor_user_id=null,
    current_actor_name=null,current_text=null,updated_at=now()
    where id=p_session_id and status='active';
end $$;
revoke all on function public.start_masah_rehearsal(uuid) from public, anon;
revoke all on function public.advance_masah_rehearsal(uuid,integer,boolean) from public, anon;
revoke all on function public.end_masah_rehearsal(uuid) from public, anon;
grant execute on function public.start_masah_rehearsal(uuid) to authenticated;
grant execute on function public.advance_masah_rehearsal(uuid,integer,boolean) to authenticated;
grant execute on function public.end_masah_rehearsal(uuid) to authenticated;

do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime'
    and schemaname='public' and tablename='rehearsal_sessions') then
    alter publication supabase_realtime add table public.rehearsal_sessions;
  end if;
end $$;