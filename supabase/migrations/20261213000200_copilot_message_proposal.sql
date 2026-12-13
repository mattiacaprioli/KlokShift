-- KlokShift Copilot: la bozza resta attaccata alla risposta che l'ha creata.
--
-- Riaprendo una chat, il riquadro «Bozza dei turni pronta · Apri e decidi» spariva:
-- arrivava solo come evento dello stream. Ora la risposta salva anche quale bozza
-- ha creato (id e riepilogo), e lo storico la mostra di nuovo.

alter table public.ai_messages
  add column proposal jsonb
  constraint ai_messages_proposal_ck check (
    proposal is null or (
      jsonb_typeof(proposal) = 'object'
      and proposal ->> 'id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and char_length(coalesce(proposal ->> 'summary', '')) between 1 and 200));

-- Stessa funzione con un parametro in più (p_proposal, default null): le chiamate di oggi restano valide.
drop function public.add_copilot_message(uuid, text, text, text);

create function public.add_copilot_message(
  p_conversation uuid, p_role text, p_content text, p_status text default 'complete', p_proposal jsonb default null)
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

  insert into public.ai_messages (conversation_id, role, content, status, proposal)
  values (p_conversation, p_role, p_content, p_status, p_proposal)
  returning id into v_id;

  update public.ai_conversations
     set last_message_at = now(),
         title = coalesce(title, case when p_role = 'user'
                   then left(btrim(regexp_replace(p_content, '\s+', ' ', 'g')), 80) end)
   where id = p_conversation;
  return v_id;
end;
$$;

revoke execute on function public.add_copilot_message(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.add_copilot_message(uuid, text, text, text, jsonb) to authenticated;
