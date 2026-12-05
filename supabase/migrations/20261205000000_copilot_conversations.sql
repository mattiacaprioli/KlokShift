-- KlokShift Copilot (docs/COPILOT.md §9): lo storico delle chat del Copilot.
--
-- Regole:
-- * Una conversazione è PRIVATA di chi l'ha aperta: neanche il titolare legge le
--   domande di un suo responsabile.
-- * Si legge solo finché si gestisce ancora la sede: chi perde il ruolo perde anche
--   lo storico, perché le risposte contengono dati di quella sede.
-- * Scritture solo con RPC (ADR-0011): niente INSERT/UPDATE/DELETE da REST.
-- * I messaggi si cancellano dopo 90 giorni (minimizzazione, GDPR art. 5).

create table public.ai_conversations (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  venue_id        uuid not null references public.venues (id) on delete cascade,
  -- Dalla prima domanda, scritto da add_copilot_message.
  title           text check (char_length(title) <= 80),
  created_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create index ai_conversations_user_recent on public.ai_conversations (user_id, last_message_at desc);
create index ai_conversations_venue on public.ai_conversations (venue_id);

create table public.ai_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  role            text not null check (role in ('user', 'assistant')),
  content         text not null check (char_length(content) <= 20000),
  -- complete: risposta finita; error: il Copilot si è fermato; aborted: chat chiusa a metà.
  status          text not null default 'complete' check (status in ('complete', 'error', 'aborted')),
  created_at      timestamptz not null default now(),
  constraint ai_messages_user_not_empty check (role <> 'user' or char_length(btrim(content)) > 0),
  constraint ai_messages_user_complete check (role <> 'user' or status = 'complete')
);
create index ai_messages_conversation on public.ai_messages (conversation_id, created_at);
create index ai_messages_created on public.ai_messages (created_at);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

-- UNA regola per «le mie conversazioni», usata da policy e RPC: sono mie e gestisco
-- ancora la sede. Helper in `private` perché una policy che interroga direttamente
-- un'altra tabella rischia la ricorsione (42P17, vedi rls/050_surface.sql).
create function private.my_copilot_conversation_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select c.id from public.ai_conversations c
   where c.user_id = (select auth.uid()) and private.can(c.venue_id, 'any');
$$;
grant execute on function private.my_copilot_conversation_ids() to authenticated;

create policy ai_conversations_select on public.ai_conversations
  for select to authenticated
  using (id in (select private.my_copilot_conversation_ids()));

create policy ai_messages_select on public.ai_messages
  for select to authenticated
  using (conversation_id in (select private.my_copilot_conversation_ids()));

grant select on public.ai_conversations, public.ai_messages to authenticated;

-- Apre una conversazione su una sede che gestisco. Restituisce l'id.
create function public.create_copilot_conversation(p_venue uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
  v_id uuid;
begin
  if v_me is null or not private.can(p_venue, 'any') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Un'azienda in sola lettura (abbonamento scaduto) non apre chat nuove.
  perform private.assert_workspace_operational(private.venue_workspace(p_venue));

  insert into public.ai_conversations (user_id, venue_id)
  values (v_me, p_venue)
  returning id into v_id;
  return v_id;
end;
$$;

-- Aggiunge un messaggio a una MIA conversazione, su una sede che gestisco ancora.
-- Nota: anche la risposta del Copilot passa da qui, con il token dell'utente.
-- Un utente potrebbe quindi scrivere a mano una «risposta» nel proprio storico:
-- la vede solo lui e il modello ha comunque solo i suoi permessi.
create function public.add_copilot_message(
  p_conversation uuid, p_role text, p_content text, p_status text default 'complete')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_conversation is null or p_conversation not in (select private.my_copilot_conversation_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  insert into public.ai_messages (conversation_id, role, content, status)
  values (p_conversation, p_role, p_content, p_status)
  returning id into v_id;

  update public.ai_conversations
     set last_message_at = now(),
         title = coalesce(title, case when p_role = 'user'
                   then left(btrim(regexp_replace(p_content, '\s+', ' ', 'g')), 80) end)
   where id = p_conversation;
  return v_id;
end;
$$;

revoke execute on function public.create_copilot_conversation(uuid),
  public.add_copilot_message(uuid, text, text, text) from public, anon;
grant execute on function public.create_copilot_conversation(uuid),
  public.add_copilot_message(uuid, text, text, text) to authenticated;

-- 90 giorni: via i messaggi vecchi e le conversazioni ferme da allora.
create function private.purge_copilot_messages()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  delete from public.ai_messages where created_at < now() - interval '90 days';
  get diagnostics v_count = row_count;
  delete from public.ai_conversations where last_message_at < now() - interval '90 days';
  return v_count;
end;
$$;
revoke all on function private.purge_copilot_messages() from public, anon, authenticated;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('copilot-purge', '40 3 * * *', 'select private.purge_copilot_messages()');
exception when others then
  raise notice 'pg_cron non disponibile: pulizia dello storico del Copilot non programmata (%).', sqlerrm;
end $$;
