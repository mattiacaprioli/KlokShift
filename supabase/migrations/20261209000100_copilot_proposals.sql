-- KlokShift Copilot, M3 passo 5a: le bozze del Copilot (ADR-0005, docs/COPILOT.md §9).
--
-- L'agente propone, il manager decide. La bozza non resta "in testa" all'agente: è
-- una riga con uno stato, che sopravvive a riavvii e che tutti i manager della sede
-- vedono. Stati: pending → approved · partially_approved · rejected · superseded · expired.
-- Una sola bozza viva (pending) per sede e settimana: una nuova versione supera la
-- precedente. L'approvazione (passo 5b) ricontrolla le regole e scrive in una transazione.

create table public.ai_proposals (
  id              uuid primary key default gen_random_uuid(),
  venue_id        uuid not null references public.venues (id) on delete cascade,
  week_start      date not null check (extract(isodow from week_start) = 1),
  version         integer not null check (version >= 1),
  status          text not null default 'pending'
                  check (status in ('pending', 'approved', 'partially_approved', 'rejected', 'superseded', 'expired')),
  source          text not null default 'chat' check (source in ('chat', 'routine')),
  conversation_id uuid references public.ai_conversations (id) on delete set null,
  -- { assignments: [{ shiftId, venueMemberId, roleId, reason, warnings }], uncovered: [...] }
  payload         jsonb not null,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  decided_by      uuid references auth.users (id) on delete set null,
  decided_at      timestamptz,
  decision_note   text check (char_length(decision_note) <= 500),
  -- Le assegnazioni scritte all'approvazione (ids di shift_assignments).
  applied         jsonb,
  constraint ai_proposals_version_uq unique (venue_id, week_start, version),
  constraint ai_proposals_payload_ck check (
    jsonb_typeof(payload -> 'assignments') = 'array' and jsonb_typeof(payload -> 'uncovered') = 'array')
);
-- Una sola bozza viva per sede e settimana (anche la routine di M4 riparte senza doppioni).
create unique index ai_proposals_one_pending on public.ai_proposals (venue_id, week_start) where status = 'pending';
create index ai_proposals_venue_recent on public.ai_proposals (venue_id, created_at desc);

alter table public.ai_proposals enable row level security;

-- Le vede chi prepara i turni della sede (tutti i manager con «Turni», non solo chi l'ha chiesta).
create policy ai_proposals_select on public.ai_proposals
  for select to authenticated
  using (private.can(venue_id, 'shifts'));

grant select on public.ai_proposals to authenticated;

-- La bozza che arriva dall'API è controllata nella forma e nel perimetro: turni in
-- bozza di QUESTA sede e settimana, persone di QUESTA sede. Le regole vere (R1–R9) si
-- ricontrollano all'approvazione, sui dati di quel momento.
create function private.copilot_assert_payload(p_venue uuid, p_week_start date, p_payload jsonb)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_item jsonb;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if p_payload is null or jsonb_typeof(p_payload -> 'assignments') <> 'array'
     or jsonb_typeof(p_payload -> 'uncovered') <> 'array'
     or jsonb_array_length(p_payload -> 'assignments') > 500 then
    raise exception 'proposal_invalid' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(p_payload -> 'assignments') loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item ->> 'shiftId', '') !~ v_uuid
       or coalesce(v_item ->> 'venueMemberId', '') !~ v_uuid
       or (v_item ->> 'roleId' is not null and v_item ->> 'roleId' !~ v_uuid)
       or char_length(coalesce(v_item ->> 'reason', '')) > 500
       or not exists (
            select 1 from public.shifts s
             where s.id = (v_item ->> 'shiftId')::uuid and s.venue_id = p_venue
               and s.date between p_week_start and p_week_start + 6
               and s.published_at is null and s.status = 'open')
       or not exists (
            select 1 from public.venue_members vm
             where vm.id = (v_item ->> 'venueMemberId')::uuid and vm.venue_id = p_venue) then
      raise exception 'proposal_invalid' using errcode = '22023';
    end if;
  end loop;
end;
$$;
revoke all on function private.copilot_assert_payload(uuid, date, jsonb) from public, anon, authenticated;

-- Salva una bozza nuova: la precedente ancora viva della stessa sede e settimana
-- diventa `superseded`. Restituisce l'id.
create function public.create_copilot_proposal(
  p_venue uuid, p_week_start date, p_payload jsonb, p_conversation uuid default null)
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
  values (p_venue, p_week_start, v_version, 'chat', p_conversation, p_payload, v_me)
  returning id into v_id;
  return v_id;
end;
$$;

-- Rifiuta una bozza viva, con una nota facoltativa. Nessuna scrittura sui turni.
create function public.reject_copilot_proposal(p_proposal uuid, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_venue  uuid;
  v_status text;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select venue_id into v_venue from public.ai_proposals where id = p_proposal;
  if v_venue is null or not private.can(v_venue, 'shifts') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'proposal_invalid' using errcode = '22023';
  end if;
  -- Da `pending` si esce una volta sola: il lock della riga mette in fila le decisioni.
  select status into v_status from public.ai_proposals where id = p_proposal for update;
  if v_status <> 'pending' then
    raise exception 'proposal_not_pending' using errcode = '55000';
  end if;
  update public.ai_proposals
     set status = 'rejected', decided_by = (select auth.uid()), decided_at = now(),
         decision_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_proposal;
end;
$$;

revoke execute on function public.create_copilot_proposal(uuid, date, jsonb, uuid),
  public.reject_copilot_proposal(uuid, text) from public, anon;
grant execute on function public.create_copilot_proposal(uuid, date, jsonb, uuid),
  public.reject_copilot_proposal(uuid, text) to authenticated;
