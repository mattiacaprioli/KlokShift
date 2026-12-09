-- KlokShift Copilot, M3b passo 1: la bozza crea anche i turni, dai modelli (US-13).
--
-- Finora la bozza metteva persone nei turni in bozza già creati. Ora può portare anche
-- turni NUOVI (newShifts), presi dai modelli della sede con i giorni che il manager ha
-- detto in chat. All'approvazione, nella stessa transazione: si creano i turni in bozza
-- con public.create_shifts (la stessa della dashboard: pause, passato, ruoli), poi si
-- assegnano le persone con i controlli R1–R9. Un conflitto annulla tutto, turni compresi.
--
-- Payload:
--   newShifts:   [{ key, templateId, date, title, startTime, endTime, breakMinutes,
--                   requireConfirmation, roleTargets: [{ roleId, count }] }]
--   assignments: [{ shiftId | shiftKey, venueMemberId, roleId, reason, warnings }]
--   uncovered:   [{ shiftId | shiftKey, roleId, missing, reason }]
-- `shiftKey` punta a un turno di newShifts; `shiftId` a un turno in bozza che esiste già.

-- I turni creati all'approvazione: { key: shiftId }. Serve a ritrovarli dopo.
alter table public.ai_proposals add column created_shifts jsonb;

-- Forma e perimetro della bozza, ora anche dei turni nuovi.
create or replace function private.copilot_assert_payload(p_venue uuid, p_week_start date, p_payload jsonb)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_item   jsonb;
  v_target jsonb;
  v_keys   text[] := '{}';
  v_uuid   constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_time   constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
  v_new    jsonb := coalesce(p_payload -> 'newShifts', '[]'::jsonb);
begin
  if p_payload is null or jsonb_typeof(p_payload -> 'assignments') <> 'array'
     or jsonb_typeof(p_payload -> 'uncovered') <> 'array'
     or jsonb_typeof(v_new) <> 'array'
     or jsonb_array_length(p_payload -> 'assignments') > 500
     or jsonb_array_length(v_new) > 100 then
    raise exception 'proposal_invalid' using errcode = '22023';
  end if;

  -- Turni nuovi: nella settimana, orari validi, ruoli e modello di QUESTA sede.
  for v_item in select * from jsonb_array_elements(v_new) loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item ->> 'key', '') !~ '^[a-z0-9_-]{1,20}$'
       or (v_item ->> 'key') = any (v_keys)
       or coalesce(v_item ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
       or (v_item ->> 'date')::date not between p_week_start and p_week_start + 6
       or char_length(btrim(coalesce(v_item ->> 'title', ''))) not between 1 and 60
       or coalesce(v_item ->> 'startTime', '') !~ v_time
       or coalesce(v_item ->> 'endTime', '') !~ v_time
       or jsonb_typeof(coalesce(v_item -> 'breakMinutes', '0')) <> 'number'
       or coalesce((v_item ->> 'breakMinutes')::numeric, 0) not between 0 and 240
       or jsonb_typeof(coalesce(v_item -> 'roleTargets', '[]')) <> 'array'
       or jsonb_array_length(coalesce(v_item -> 'roleTargets', '[]')) > 20
       or (v_item ->> 'templateId' is not null and (
            v_item ->> 'templateId' !~ v_uuid
            or not exists (select 1 from public.shift_templates t
                            where t.id = (v_item ->> 'templateId')::uuid and t.venue_id = p_venue))) then
      raise exception 'proposal_invalid' using errcode = '22023';
    end if;
    for v_target in select * from jsonb_array_elements(coalesce(v_item -> 'roleTargets', '[]')) loop
      if coalesce(v_target ->> 'roleId', '') !~ v_uuid
         or jsonb_typeof(v_target -> 'count') <> 'number'
         or (v_target ->> 'count')::numeric not between 1 and 99
         or not exists (select 1 from public.venue_roles r
                         where r.id = (v_target ->> 'roleId')::uuid and r.venue_id = p_venue and r.archived_at is null) then
        raise exception 'proposal_invalid' using errcode = '22023';
      end if;
    end loop;
    v_keys := v_keys || (v_item ->> 'key');
  end loop;

  -- Assegnazioni: a un turno in bozza di questa sede e settimana, o a un turno nuovo.
  for v_item in select * from jsonb_array_elements(p_payload -> 'assignments') loop
    if jsonb_typeof(v_item) <> 'object'
       or ((v_item ->> 'shiftId') is null) = ((v_item ->> 'shiftKey') is null)  -- uno dei due, non entrambi
       or (v_item ->> 'shiftKey' is not null and not ((v_item ->> 'shiftKey') = any (v_keys)))
       or (v_item ->> 'shiftId' is not null and (
            v_item ->> 'shiftId' !~ v_uuid
            or not exists (
              select 1 from public.shifts s
               where s.id = (v_item ->> 'shiftId')::uuid and s.venue_id = p_venue
                 and s.date between p_week_start and p_week_start + 6
                 and s.published_at is null and s.status = 'open')))
       or coalesce(v_item ->> 'venueMemberId', '') !~ v_uuid
       or (v_item ->> 'roleId' is not null and v_item ->> 'roleId' !~ v_uuid)
       or char_length(coalesce(v_item ->> 'reason', '')) > 500
       or not exists (
            select 1 from public.venue_members vm
             where vm.id = (v_item ->> 'venueMemberId')::uuid and vm.venue_id = p_venue) then
      raise exception 'proposal_invalid' using errcode = '22023';
    end if;
  end loop;
-- Postgres non promette l'ordine dei controlli in un OR: una data come 2026-13-45
-- passa la regex e fallisce il cast. Ogni dato malformato è la stessa risposta.
exception when data_exception then
  raise exception 'proposal_invalid' using errcode = '22023';
end;
$$;

-- Approva: crea i turni nuovi (sempre tutti: sono la struttura della settimana), poi
-- le assegnazioni scelte. Conflitti → eccezione con l'elenco, ognuno con la sua
-- posizione (`index`) nella bozza: per i turni nuovi l'id non esiste più dopo l'annullamento.
create or replace function public.apply_copilot_proposal(p_proposal uuid, p_indexes integer[] default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me        uuid := (select auth.uid());
  v_prop      public.ai_proposals;
  v_total     integer;
  v_new       jsonb;
  v_created   jsonb := '{}'::jsonb;
  v_ids       uuid[];
  v_item      record;
  v_shift     uuid;
  v_conflicts jsonb := '[]'::jsonb;
  v_found     jsonb;
  v_applied   jsonb := '[]'::jsonb;
  v_id        uuid;
  v_status    text;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_prop from public.ai_proposals where id = p_proposal;
  if v_prop.id is null or not private.can(v_prop.venue_id, 'shifts') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  -- Lock nell'ordine di KlokShift: azienda → bozza → turni.
  perform private.assert_workspace_operational(private.venue_workspace(v_prop.venue_id));
  select * into v_prop from public.ai_proposals where id = p_proposal for update;
  if v_prop.status <> 'pending' then
    raise exception 'proposal_not_pending' using errcode = '55000';
  end if;

  -- Una bozza della settimana già iniziata non si approva più: si segna scaduta.
  if public.local_now()::date >= v_prop.week_start then
    update public.ai_proposals set status = 'expired', decided_at = now() where id = p_proposal;
    return jsonb_build_object('status', 'expired', 'applied', '[]'::jsonb);
  end if;

  v_total := jsonb_array_length(v_prop.payload -> 'assignments');
  if p_indexes is not null and (cardinality(p_indexes) = 0
       or exists (select 1 from unnest(p_indexes) i where i < 0 or i >= v_total)
       or cardinality(p_indexes) <> (select count(distinct i) from unnest(p_indexes) i)) then
    raise exception 'proposal_invalid' using errcode = '22023';
  end if;

  -- I turni che esistono già: bloccati prima di leggerli.
  perform 1 from public.shifts
   where id in (select (e ->> 'shiftId')::uuid from jsonb_array_elements(v_prop.payload -> 'assignments') e
                 where e ->> 'shiftId' is not null)
   order by id for update;

  -- I turni nuovi, in bozza, con la funzione della dashboard.
  for v_new in select * from jsonb_array_elements(coalesce(v_prop.payload -> 'newShifts', '[]'::jsonb)) loop
    v_ids := public.create_shifts(jsonb_build_array(jsonb_build_object(
      'venue_id', v_prop.venue_id,
      'title', v_new ->> 'title',
      'date', v_new ->> 'date',
      'start_time', v_new ->> 'startTime',
      'end_time', v_new ->> 'endTime',
      'break_minutes', coalesce((v_new ->> 'breakMinutes')::integer, 0),
      'require_confirmation', coalesce((v_new ->> 'requireConfirmation')::boolean, false),
      'role_targets', coalesce((
        select jsonb_agg(jsonb_build_object('role_id', t ->> 'roleId', 'count', (t ->> 'count')::integer))
          from jsonb_array_elements(coalesce(v_new -> 'roleTargets', '[]'::jsonb)) t), '[]'::jsonb),
      'draft', true,
      'staff', '[]'::jsonb)));
    v_created := v_created || jsonb_build_object(v_new ->> 'key', v_ids[1]);
  end loop;

  -- Una alla volta, nell'ordine della bozza: ogni scrittura vale per i controlli dopo.
  for v_item in
    select t.n - 1 as idx, e ->> 'shiftId' as shift_id, e ->> 'shiftKey' as shift_key,
           e ->> 'venueMemberId' as vm_id, e ->> 'roleId' as role_id
      from jsonb_array_elements(v_prop.payload -> 'assignments') with ordinality as t(e, n)
     where p_indexes is null or (t.n - 1) = any (p_indexes)
     order by t.n
  loop
    v_shift := coalesce(v_item.shift_id::uuid, (v_created ->> v_item.shift_key)::uuid);
    v_found := private.copilot_assignment_conflicts(
      v_prop.venue_id, v_prop.week_start, v_shift, v_item.vm_id::uuid, v_item.role_id::uuid);
    if jsonb_array_length(v_found) = 0 then
      begin
        v_id := private.assign_one(v_shift, v_item.vm_id::uuid, v_item.role_id::uuid);
        v_applied := v_applied || jsonb_build_object(
          'index', v_item.idx, 'shiftId', v_shift, 'venueMemberId', v_item.vm_id, 'assignmentId', v_id);
      exception when others then
        v_found := jsonb_build_array(jsonb_build_object('rule', 'R1', 'message', 'Non è stato possibile assegnare la persona al turno.'));
      end;
    end if;
    if jsonb_array_length(v_found) > 0 then
      v_conflicts := v_conflicts || (
        select jsonb_agg(c || jsonb_build_object(
                 'index', v_item.idx, 'shiftId', coalesce(v_item.shift_id, v_item.shift_key), 'venueMemberId', v_item.vm_id))
          from jsonb_array_elements(v_found) c);
    end if;
  end loop;

  if jsonb_array_length(v_conflicts) > 0 then
    -- Tutto annullato, turni nuovi compresi: la bozza resta viva, il manager vede i conflitti.
    raise exception 'proposal_conflicts' using errcode = 'P0001', detail = v_conflicts::text;
  end if;

  v_status := case when p_indexes is null or cardinality(p_indexes) = v_total then 'approved' else 'partially_approved' end;
  update public.ai_proposals
     set status = v_status, decided_by = v_me, decided_at = now(), applied = v_applied,
         created_shifts = nullif(v_created, '{}'::jsonb)
   where id = p_proposal;
  return jsonb_build_object('status', v_status, 'applied', v_applied, 'createdShifts', v_created);
end;
$$;
