alter table public.rehearsal_sessions
 add column current_actor_user_ids uuid[] not null default '{}',
 add column completed_actor_user_ids uuid[] not null default '{}';
alter table masah_private.rehearsal_steps add column actor_user_ids uuid[] not null default '{}';
update masah_private.rehearsal_steps set actor_user_ids=array[actor_user_id];
update public.rehearsal_sessions set current_actor_user_ids=array[current_actor_user_id]
 where current_actor_user_id is not null;

create or replace function public.start_masah_rehearsal(p_plan_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
 p public.rehearsal_plans%rowtype;
 item record;
 actor_key text;
 member record;
 sid uuid := gen_random_uuid();
 participants uuid[] := '{}';
 group_ids uuid[];
 group_names text[];
 first_ids uuid[];
 first_name text;
 first_text text;
begin
 if auth.uid() is null or not public.masah_can_manage() then raise exception 'Not authorized'; end if;
 perform pg_advisory_xact_lock(71308421);
 if exists(select 1 from public.rehearsal_sessions where status='active') then raise exception 'A rehearsal is already active'; end if;
 select * into p from public.rehearsal_plans where id=p_plan_id for share;
 if not found or jsonb_array_length(p.steps) not between 1 and 500 then raise exception 'Invalid plan'; end if;
 for item in select value,ordinality from jsonb_array_elements(p.steps) with ordinality loop
  if jsonb_typeof(item.value->'text') is distinct from 'string'
    or char_length(btrim(item.value->>'text')) not between 1 and 20000 then raise exception 'Invalid step text'; end if;
  group_ids := '{}'; group_names := '{}';
  if item.value ? 'actor_ids' and jsonb_typeof(item.value->'actor_ids')='array' then
   if jsonb_array_length(item.value->'actor_ids') not between 1 and 100 then raise exception 'Invalid group'; end if;
   for actor_key in select jsonb_array_elements_text(item.value->'actor_ids') loop
    select auth_user_id,display_name into member from public.cast_members where id::text=actor_key and auth_user_id is not null and invite_status='active';
    if not found or member.auth_user_id=any(group_ids) then raise exception 'Invalid actor'; end if;
    group_ids := array_append(group_ids,member.auth_user_id);
    group_names := array_append(group_names,member.display_name);
   end loop;
  else
   select auth_user_id,display_name into member from public.cast_members where id::text=item.value->>'actor_id' and auth_user_id is not null and invite_status='active';
   if not found then raise exception 'Invalid actor'; end if;
   group_ids := array[member.auth_user_id]; group_names := array[member.display_name];
  end if;
  foreach actor_key in array group_ids::text[] loop
   if not actor_key::uuid=any(participants) then participants := array_append(participants,actor_key::uuid); end if;
  end loop;
  if item.ordinality=1 then first_ids:=group_ids; first_name:=array_to_string(group_names,', '); first_text:=item.value->>'text'; end if;
 end loop;
 insert into public.rehearsal_sessions(id,plan_id,title,status,total_steps,current_actor_user_id,current_actor_name,current_text,participant_user_ids,created_by,current_actor_user_ids)
 values(sid,p.id,p.title,'active',jsonb_array_length(p.steps),first_ids[1],first_name,first_text,participants,auth.uid(),first_ids);
 for item in select value,ordinality from jsonb_array_elements(p.steps) with ordinality loop
  group_ids := '{}'; group_names := '{}';
  if item.value ? 'actor_ids' and jsonb_typeof(item.value->'actor_ids')='array' then
   for actor_key in select jsonb_array_elements_text(item.value->'actor_ids') loop
    select auth_user_id,display_name into member from public.cast_members where id::text=actor_key;
    group_ids:=array_append(group_ids,member.auth_user_id); group_names:=array_append(group_names,member.display_name);
   end loop;
  else
   select auth_user_id,display_name into member from public.cast_members where id::text=item.value->>'actor_id';
   group_ids:=array[member.auth_user_id]; group_names:=array[member.display_name];
  end if;
  insert into masah_private.rehearsal_steps(session_id,step_index,actor_user_id,actor_name,line_text,actor_user_ids)
  values(sid,(item.ordinality-1)::integer,group_ids[1],array_to_string(group_names,', '),item.value->>'text',group_ids);
 end loop;
 return sid;
end $$;

create or replace function public.advance_masah_rehearsal(p_session_id uuid,p_expected_index integer,p_skip boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
declare s public.rehearsal_sessions%rowtype; n masah_private.rehearsal_steps%rowtype; done uuid[];
begin
 if auth.uid() is null then raise exception 'Not authorized'; end if;
 select * into s from public.rehearsal_sessions where id=p_session_id for update;
 if not found or s.status<>'active' then raise exception 'Rehearsal is not active'; end if;
 if p_expected_index is distinct from s.current_index then raise exception 'Turn already changed'; end if;
 if p_skip then
  if not public.masah_can_manage() then raise exception 'Not authorized'; end if;
 else
  if not auth.uid()=any(s.current_actor_user_ids) then raise exception 'It is not your turn'; end if;
  if auth.uid()=any(s.completed_actor_user_ids) then return; end if;
  done:=array_append(s.completed_actor_user_ids,auth.uid());
  if not s.current_actor_user_ids <@ done then
   update public.rehearsal_sessions set completed_actor_user_ids=done,updated_at=now() where id=s.id;
   return;
  end if;
 end if;
 if s.current_index+1>=s.total_steps then
  update public.rehearsal_sessions set status='completed',current_actor_user_id=null,current_actor_user_ids='{}',
   completed_actor_user_ids='{}',current_actor_name=null,current_text=null,updated_at=now() where id=s.id;
  return;
 end if;
 select * into strict n from masah_private.rehearsal_steps where session_id=s.id and step_index=s.current_index+1;
 update public.rehearsal_sessions set current_index=s.current_index+1,current_actor_user_id=n.actor_user_id,
  current_actor_user_ids=n.actor_user_ids,completed_actor_user_ids='{}',current_actor_name=n.actor_name,
  current_text=n.line_text,updated_at=now() where id=s.id;
end $$;
