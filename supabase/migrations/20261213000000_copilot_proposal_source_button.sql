-- KlokShift Copilot, M4 passo 3: la bozza nasce anche dal pulsante «Prepara con il Copilot».
--
-- La routine automatica del giovedì è stata scartata (M4 ridisegnato: i concorrenti
-- preparano la settimana su richiesta, non da soli). Al suo posto il pulsante in Turni:
-- stessa bozza, senza chat. `source` dice da dove arriva: 'chat' o 'button'.

alter table public.ai_proposals drop constraint ai_proposals_source_check;
alter table public.ai_proposals add constraint ai_proposals_source_check check (source in ('chat', 'button'));

-- Stessa funzione con un parametro in più (p_source, default 'chat'): le chiamate di oggi restano valide.
drop function public.create_copilot_proposal(uuid, date, jsonb, uuid);

create function public.create_copilot_proposal(
  p_venue uuid, p_week_start date, p_payload jsonb, p_conversation uuid default null, p_source text default 'chat')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me      uuid := (select auth.uid());
  v_version integer;
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'week_start_not_monday' using errcode = '22023';
  end if;
  -- Dal pulsante non c'è una conversazione.
  if p_source is null or p_source not in ('chat', 'button') or (p_source = 'button' and p_conversation is not null) then
    raise exception 'proposal_invalid' using errcode = '22023';
  end if;
  if not private.can(p_venue, 'shifts')
     or not exists (select 1 from public.venues v where v.id = p_venue and v.closed_at is null) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_conversation is not null and p_conversation not in (select private.my_copilot_conversation_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Ordine dei lock di KlokShift: azienda, poi il resto (qui la sede, che serializza le versioni).
  perform private.assert_workspace_operational(private.venue_workspace(p_venue));
  perform 1 from public.venues where id = p_venue for update;
  perform private.copilot_assert_payload(p_venue, p_week_start, p_payload);

  update public.ai_proposals
     set status = 'superseded', decided_at = now()
   where venue_id = p_venue and week_start = p_week_start and status = 'pending';

  select coalesce(max(version), 0) + 1 into v_version
    from public.ai_proposals where venue_id = p_venue and week_start = p_week_start;

  insert into public.ai_proposals (venue_id, week_start, version, source, conversation_id, payload, created_by)
  values (p_venue, p_week_start, v_version, p_source, p_conversation, p_payload, v_me)
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.create_copilot_proposal(uuid, date, jsonb, uuid, text) from public, anon;
grant execute on function public.create_copilot_proposal(uuid, date, jsonb, uuid, text) to authenticated;
