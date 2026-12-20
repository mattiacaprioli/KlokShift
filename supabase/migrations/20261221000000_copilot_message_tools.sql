-- KlokShift Copilot: il registro (US-12) ricorda anche gli strumenti di ogni risposta.
--
-- Domande, risposte, bozze e approvazioni erano già nel database; gli strumenti chiamati
-- solo nei log del servizio. Ora la risposta salva quali strumenti ha usato, con l'esito
-- e quanto ci hanno messo: «il Copilot ha guardato i turni prima di rispondere?» si
-- vede dallo storico. Niente argomenti né risultati: contengono dati del team, e la
-- domanda del manager è già salvata.

alter table public.ai_messages
  add column tools jsonb
  constraint ai_messages_tools_ck check (
    tools is null or (jsonb_typeof(tools) = 'array' and jsonb_array_length(tools) between 1 and 16));

-- Stessa funzione con un parametro in più (p_tools, default null): le chiamate di oggi restano valide.
drop function public.add_copilot_message(uuid, text, text, text, jsonb);

create function public.add_copilot_message(
  p_conversation uuid, p_role text, p_content text, p_status text default 'complete',
  p_proposal jsonb default null, p_tools jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_conversation is null or p_conversation not in (select private.my_copilot_conversation_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- La bozza: solo su una risposta, e solo una bozza della sede della conversazione.
  if p_proposal is not null and (
       p_role <> 'assistant'
       or coalesce(p_proposal ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (
            select 1 from public.ai_proposals p
              join public.ai_conversations c on c.id = p_conversation
             where p.id = (p_proposal ->> 'id')::uuid and p.venue_id = c.venue_id)) then
    raise exception 'proposal_invalid' using errcode = '22023';
  end if;
  -- Gli strumenti: solo su una risposta; per ognuno nome, esito e millisecondi, nient'altro.
  -- Controlli in due passi (e con CASE): in SQL un OR non garantisce l'ordine di valutazione.
  if p_tools is not null then
    if p_role <> 'assistant' or jsonb_typeof(p_tools) <> 'array' then
      raise exception 'tools_invalid' using errcode = '22023';
    end if;
    if jsonb_array_length(p_tools) not between 1 and 16 then
      raise exception 'tools_invalid' using errcode = '22023';
    end if;
    if exists (
         select 1 from jsonb_array_elements(p_tools) t
          where case when jsonb_typeof(t) <> 'object' then true
                     else (select count(*) from jsonb_object_keys(t)) <> 3
                          or coalesce(t ->> 'tool', '') !~ '^[a-z_]{1,64}$'
                          or jsonb_typeof(t -> 'ok') is distinct from 'boolean'
                          or case when jsonb_typeof(t -> 'ms') = 'number'
                                  then (t ->> 'ms')::numeric not between 0 and 600000
                                  else true end
                end) then
      raise exception 'tools_invalid' using errcode = '22023';
    end if;
  end if;

  insert into public.ai_messages (conversation_id, role, content, status, proposal, tools)
  values (p_conversation, p_role, p_content, p_status, p_proposal, p_tools)
  returning id into v_id;

  update public.ai_conversations
     set last_message_at = now(),
         title = coalesce(title, case when p_role = 'user'
                   then left(btrim(regexp_replace(p_content, '\s+', ' ', 'g')), 80) end)
   where id = p_conversation;
  return v_id;
end;
$$;

revoke execute on function public.add_copilot_message(uuid, text, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.add_copilot_message(uuid, text, text, text, jsonb, jsonb) to authenticated;
