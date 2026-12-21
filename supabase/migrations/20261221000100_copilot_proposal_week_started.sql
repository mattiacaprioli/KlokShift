-- KlokShift Copilot: una bozza si approva anche a settimana iniziata.
--
-- Prima una bozza scadeva a mezzanotte del lunedì: il manager che il lunedì mattina
-- voleva approvare i turni di martedì–domenica non poteva più. Ora:
--
--   * scade quando la settimana è finita, o quando tutte le righe scelte sono di turni
--     già finiti (niente da applicare);
--   * a settimana in corso si applicano i turni non ancora finiti; quelli finiti si
--     saltano e lo dice il risultato (`skippedPast`): la bozza diventa «approvata in parte»;
--   * le regole si ricontrollano come sempre sui dati di adesso;
--   * la pulizia notturna segna scadute solo le bozze di settimane finite;
--   * le bozze scadute con la regola di prima, la cui settimana non è finita, tornano
--     da decidere.
--
-- apply_copilot_proposal è quella di 20261212000000 con solo queste aggiunte.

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
  v_left      integer;
  v_skipped   jsonb := '[]'::jsonb;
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

  -- Scade solo quando la settimana è finita (prima: appena iniziata). A settimana in
  -- corso si applicano i turni non ancora finiti; quelli finiti si saltano (il passato
  -- non si pianifica: create_shifts e assign_one li rifiutano).
  if public.local_now()::date > v_prop.week_start + 6 then
    update public.ai_proposals set status = 'expired', decided_at = now() where id = p_proposal;
    return jsonb_build_object('status', 'expired', 'applied', '[]'::jsonb);
  end if;

  v_total := jsonb_array_length(v_prop.payload -> 'assignments');
  if p_indexes is not null and (cardinality(p_indexes) = 0
       or exists (select 1 from unnest(p_indexes) i where i < 0 or i >= v_total)
       or cardinality(p_indexes) <> (select count(distinct i) from unnest(p_indexes) i)) then
    raise exception 'proposal_invalid' using errcode = '22023';
  end if;

  -- Quante righe scelte restano da applicare (turno non ancora finito). Nessuna: scaduta.
  select count(*) into v_left
    from jsonb_array_elements(v_prop.payload -> 'assignments') with ordinality as t(e, n)
    left join public.shifts s on s.id = (e ->> 'shiftId')::uuid
    left join lateral (
      select n2 as v from jsonb_array_elements(coalesce(v_prop.payload -> 'newShifts', '[]'::jsonb)) as n2
       where n2 ->> 'key' = e ->> 'shiftKey') ns on true
   where (p_indexes is null or (t.n - 1) = any (p_indexes))
     and case when e ->> 'shiftId' is not null
              then public.shift_ends_at(s.date, s.start_time, s.end_time) > public.local_now()
              else public.shift_ends_at((ns.v ->> 'date')::date, (ns.v ->> 'startTime')::time, (ns.v ->> 'endTime')::time)
                   > public.local_now() end;
  if v_left = 0 then
    update public.ai_proposals set status = 'expired', decided_at = now() where id = p_proposal;
    return jsonb_build_object('status', 'expired', 'applied', '[]'::jsonb);
  end if;

  -- I turni che esistono già: bloccati prima di leggerli.
  perform 1 from public.shifts
   where id in (select (e ->> 'shiftId')::uuid from jsonb_array_elements(v_prop.payload -> 'assignments') e
                 where e ->> 'shiftId' is not null)
   order by id for update;

  -- I turni nuovi, in bozza, con la funzione della dashboard.
  for v_new in select * from jsonb_array_elements(coalesce(v_prop.payload -> 'newShifts', '[]'::jsonb)) loop
    -- Un turno nuovo già finito non nasce: le sue righe si saltano.
    continue when public.shift_ends_at((v_new ->> 'date')::date, (v_new ->> 'startTime')::time, (v_new ->> 'endTime')::time)
                  <= public.local_now();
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
    -- Senza ruoli create_shifts dà 1 posto: un turno copiato ne può avere di più.
    if jsonb_array_length(coalesce(v_new -> 'roleTargets', '[]'::jsonb)) = 0 and v_new ? 'positionsTotal' then
      update public.shifts set positions_total = (v_new ->> 'positionsTotal')::integer where id = v_ids[1];
    end if;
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
    -- Turno già finito (o turno nuovo non nato perché finito): la riga si salta.
    if v_shift is null or exists (
         select 1 from public.shifts s
          where s.id = v_shift and public.shift_ends_at(s.date, s.start_time, s.end_time) <= public.local_now()) then
      v_skipped := v_skipped || to_jsonb(v_item.idx);
      continue;
    end if;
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

  v_status := case when (p_indexes is null or cardinality(p_indexes) = v_total) and jsonb_array_length(v_skipped) = 0
                   then 'approved' else 'partially_approved' end;
  update public.ai_proposals
     set status = v_status, decided_by = v_me, decided_at = now(), applied = v_applied,
         created_shifts = nullif(v_created, '{}'::jsonb)
   where id = p_proposal;
  return jsonb_build_object('status', v_status, 'applied', v_applied, 'createdShifts', v_created, 'skippedPast', v_skipped);
end;
$$;

create or replace function private.purge_copilot_proposals()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_deleted integer;
  v_old     integer;
begin
  -- Scadute solo le bozze di settimane finite (domenica passata, ora italiana).
  update public.ai_proposals
     set status = 'expired', decided_at = now()
   where status = 'pending' and week_start + 6 < public.local_now()::date;

  delete from public.ai_proposals
   where status in ('superseded', 'expired')
     and coalesce(decided_at, created_at) < now() - interval '30 days';
  get diagnostics v_deleted = row_count;

  delete from public.ai_proposals
   where status in ('approved', 'partially_approved', 'rejected')
     and coalesce(decided_at, created_at) < now() - interval '12 months';
  get diagnostics v_old = row_count;

  return v_deleted + v_old;
end;
$$;
revoke all on function private.purge_copilot_proposals() from public, anon, authenticated;

-- Le bozze scadute da sole (nessuno le ha decise) con la regola di prima, la cui
-- settimana non è finita: tornano da decidere. Una sola per sede e settimana (la più
-- recente), come vuole l'unicità delle bozze da decidere.
update public.ai_proposals p
   set status = 'pending', decided_at = null
 where p.status = 'expired' and p.decided_by is null
   and p.week_start + 6 >= public.local_now()::date
   and not exists (select 1 from public.ai_proposals o
                    where o.venue_id = p.venue_id and o.week_start = p.week_start and o.status = 'pending')
   and p.id = (select o.id from public.ai_proposals o
                where o.venue_id = p.venue_id and o.week_start = p.week_start and o.status = 'expired' and o.decided_by is null
                order by o.created_at desc limit 1);
