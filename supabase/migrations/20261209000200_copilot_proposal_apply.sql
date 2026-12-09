-- KlokShift Copilot, M3 passo 5b: approvare una bozza (ADR-0005, US-07).
--
-- Le regole bloccanti R1–R9 del validatore TypeScript (copilot/packages/planner) sono
-- ripetute qui, sui dati del momento dell'approvazione: tra la bozza e l'ok può essere
-- arrivata un'assenza, un altro turno, una chiusura. La scrittura passa da
-- private.assign_one, la stessa dell'app. O si scrive tutto, o niente.

-- Gli impegni di una persona (assegnazioni attive, turni non annullati) in tutte le sedi
-- dell'azienda, tra due date: per sovrapposizioni, riposo e ore.
create function private.copilot_member_spans(p_member uuid, p_workspace uuid, p_from date, p_to date)
returns table (shift_id uuid, date date, span tsrange)
language sql stable security definer set search_path = '' as $$
  select s.id, s.date,
         tsrange(s.date + s.start_time, public.shift_ends_at(s.date, s.start_time, s.end_time), '[)')
    from public.shift_assignments a
    join public.venue_members vm on vm.id = a.venue_member_id
    join public.shifts s on s.id = a.shift_id
   where vm.member_id = p_member and vm.workspace_id = p_workspace
     and a.status in ('assigned', 'confirmed') and s.status <> 'cancelled'
     and s.date between p_from and p_to;
$$;
revoke all on function private.copilot_member_spans(uuid, uuid, date, date) from public, anon, authenticated;

-- Le regole violate da UNA assegnazione, adesso. Array di { rule, message }; vuoto = ok.
-- I messaggi li legge il manager: mai il tipo di assenza, mai il nome di altre sedi.
create function private.copilot_assignment_conflicts(
  p_venue uuid, p_week_start date, p_shift uuid, p_venue_member uuid, p_role uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_out    jsonb := '[]'::jsonb;
  v_shift  public.shifts;
  v_venue  public.venues;
  v_member uuid;
  v_name   text;
  v_span   tsrange;
  v_reqs   boolean;
  v_day    numeric;
  v_week   numeric;
begin
  select * into v_shift from public.shifts where id = p_shift;
  -- R9: ancora una bozza aperta di questa sede e settimana.
  if v_shift.id is null or v_shift.venue_id <> p_venue or v_shift.status <> 'open'
     or v_shift.published_at is not null or v_shift.date not between p_week_start and p_week_start + 6 then
    return jsonb_build_array(jsonb_build_object('rule', 'R9', 'message', 'Il turno non è più una bozza aperta di questa settimana.'));
  end if;
  -- R1: ancora nella sede e attiva nell'azienda.
  select vm.member_id, m.display_name into v_member, v_name
    from public.venue_members vm
    join public.workspace_members m on m.id = vm.member_id and m.status = 'active'
   where vm.id = p_venue_member and vm.venue_id = p_venue and vm.left_at is null;
  if v_member is null then
    return jsonb_build_array(jsonb_build_object('rule', 'R1', 'message', 'La persona non lavora più in questa sede.'));
  end if;
  select * into v_venue from public.venues where id = p_venue;
  v_span := tsrange(v_shift.date + v_shift.start_time,
                    public.shift_ends_at(v_shift.date, v_shift.start_time, v_shift.end_time), '[)');

  -- R2: il ruolo (richiesto dal turno, posseduto, non archiviato).
  v_reqs := exists (select 1 from public.shift_role_requirements q where q.shift_id = p_shift);
  if v_reqs and (p_role is null or not exists (
       select 1 from public.shift_role_requirements q where q.shift_id = p_shift and q.role_id = p_role)) then
    v_out := v_out || jsonb_build_object('rule', 'R2', 'message', 'Il turno chiede ruoli precisi: il ruolo indicato non è tra quelli richiesti.');
  elsif p_role is not null and not exists (
       select 1 from public.venue_member_roles vmr
         join public.venue_roles r on r.id = vmr.role_id and r.archived_at is null
        where vmr.venue_member_id = p_venue_member and vmr.role_id = p_role) then
    v_out := v_out || jsonb_build_object('rule', 'R2', 'message', v_name || ' non ha più il ruolo richiesto.');
  end if;

  -- R3: assenza approvata che tocca il turno (giornate intere o poche ore).
  if exists (
       select 1 from public.staff_absences a
        where a.member_id = v_member and a.status = 'approved'
          and tsrange(a.start_date + coalesce(a.start_time, time '00:00'),
                      case when a.end_time is null then (a.end_date + 1)::timestamp else a.start_date + a.end_time end,
                      '[)') && v_span) then
    v_out := v_out || jsonb_build_object('rule', 'R3', 'message', v_name || ' è assente in quella data.');
  end if;

  -- R4: sede chiusa o giorno di riposo.
  if private.venue_closed_on(p_venue, v_shift.date) then
    v_out := v_out || jsonb_build_object('rule', 'R4', 'message', 'La sede è chiusa quel giorno.');
  end if;

  -- R5: già nel turno, o un turno che si sovrappone (in qualsiasi sede).
  if exists (select 1 from private.copilot_member_spans(v_member, v_venue.workspace_id, v_shift.date, v_shift.date) m
              where m.shift_id = p_shift) then
    v_out := v_out || jsonb_build_object('rule', 'R5', 'message', v_name || ' è già in questo turno.');
  end if;
  if exists (select 1 from private.copilot_member_spans(v_member, v_venue.workspace_id, v_shift.date - 1, v_shift.date + 1) m
              where m.shift_id <> p_shift and m.span && v_span) then
    v_out := v_out || jsonb_build_object('rule', 'R5', 'message', v_name || ' ha già un turno che si sovrappone.');
  end if;

  -- R6: riposo minimo (se impostato), anche dopo mezzanotte.
  if v_venue.min_rest_minutes > 0 and exists (
       select 1 from private.copilot_member_spans(v_member, v_venue.workspace_id, v_shift.date - 2, v_shift.date + 2) m
        where m.shift_id <> p_shift and not (m.span && v_span)
          and extract(epoch from greatest(lower(v_span) - upper(m.span), lower(m.span) - upper(v_span))) / 60
              < v_venue.min_rest_minutes) then
    v_out := v_out || jsonb_build_object('rule', 'R6', 'message',
      'Tra due turni di ' || v_name || ' non ci sarebbe il riposo minimo della sede.');
  end if;

  -- R7: ore massime del giorno e della settimana, con questo turno.
  select coalesce(sum(extract(epoch from upper(m.span) - lower(m.span)) / 60) filter (where m.date = v_shift.date), 0),
         coalesce(sum(extract(epoch from upper(m.span) - lower(m.span)) / 60), 0)
    into v_day, v_week
    from private.copilot_member_spans(v_member, v_venue.workspace_id, p_week_start, p_week_start + 6) m
   where m.shift_id <> p_shift;
  v_day := v_day + extract(epoch from upper(v_span) - lower(v_span)) / 60;
  v_week := v_week + extract(epoch from upper(v_span) - lower(v_span)) / 60;
  if v_venue.max_daily_minutes > 0 and v_day > v_venue.max_daily_minutes then
    v_out := v_out || jsonb_build_object('rule', 'R7', 'message', v_name || ' supererebbe le ore massime del giorno.');
  end if;
  if v_venue.max_weekly_minutes > 0 and v_week > v_venue.max_weekly_minutes then
    v_out := v_out || jsonb_build_object('rule', 'R7', 'message', v_name || ' supererebbe le ore massime della settimana.');
  end if;

  -- R8: posti per ruolo, o posti totali se il turno non chiede ruoli.
  if v_reqs and p_role is not null then
    if (select count(*) from public.shift_assignments a
         where a.shift_id = p_shift and a.role_id = p_role and a.status in ('assigned', 'confirmed'))
       >= coalesce((select q.count from public.shift_role_requirements q where q.shift_id = p_shift and q.role_id = p_role), 0) then
      v_out := v_out || jsonb_build_object('rule', 'R8', 'message', 'I posti per questo ruolo sono già coperti.');
    end if;
  elsif not v_reqs and (select count(*) from public.shift_assignments a
                         where a.shift_id = p_shift and a.status in ('assigned', 'confirmed')) >= v_shift.positions_total then
    v_out := v_out || jsonb_build_object('rule', 'R8', 'message', 'I posti del turno sono già coperti.');
  end if;

  return v_out;
end;
$$;
revoke all on function private.copilot_assignment_conflicts(uuid, date, uuid, uuid, uuid) from public, anon, authenticated;

-- Approva una bozza viva: tutta (p_indexes null) o solo alcune assegnazioni (posizioni
-- 0-based nell'elenco della bozza). Restituisce { status, applied }.
-- Conflitti → eccezione `proposal_conflicts` con l'elenco nel DETAIL: nessuna scrittura.
create function public.apply_copilot_proposal(p_proposal uuid, p_indexes integer[] default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me        uuid := (select auth.uid());
  v_prop      public.ai_proposals;
  v_total     integer;
  v_item      record;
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

  perform 1 from public.shifts
   where id in (select (e ->> 'shiftId')::uuid from jsonb_array_elements(v_prop.payload -> 'assignments') e)
   order by id for update;

  -- Una alla volta, nell'ordine della bozza: ogni scrittura vale per i controlli dopo.
  for v_item in
    select e ->> 'shiftId' as shift_id, e ->> 'venueMemberId' as vm_id, e ->> 'roleId' as role_id
      from jsonb_array_elements(v_prop.payload -> 'assignments') with ordinality as t(e, n)
     where p_indexes is null or (t.n - 1) = any (p_indexes)
     order by t.n
  loop
    v_found := private.copilot_assignment_conflicts(
      v_prop.venue_id, v_prop.week_start, v_item.shift_id::uuid, v_item.vm_id::uuid, v_item.role_id::uuid);
    if jsonb_array_length(v_found) = 0 then
      begin
        v_id := private.assign_one(v_item.shift_id::uuid, v_item.vm_id::uuid, v_item.role_id::uuid);
        v_applied := v_applied || jsonb_build_object(
          'shiftId', v_item.shift_id, 'venueMemberId', v_item.vm_id, 'assignmentId', v_id);
      exception when others then
        v_found := jsonb_build_array(jsonb_build_object('rule', 'R1', 'message', 'Non è stato possibile assegnare la persona al turno.'));
      end;
    end if;
    if jsonb_array_length(v_found) > 0 then
      v_conflicts := v_conflicts || (
        select jsonb_agg(c || jsonb_build_object('shiftId', v_item.shift_id, 'venueMemberId', v_item.vm_id))
          from jsonb_array_elements(v_found) c);
    end if;
  end loop;

  if jsonb_array_length(v_conflicts) > 0 then
    -- Tutto annullato: la bozza resta viva, il manager vede i conflitti e decide.
    raise exception 'proposal_conflicts' using errcode = 'P0001', detail = v_conflicts::text;
  end if;

  v_status := case when p_indexes is null or cardinality(p_indexes) = v_total then 'approved' else 'partially_approved' end;
  update public.ai_proposals
     set status = v_status, decided_by = v_me, decided_at = now(), applied = v_applied
   where id = p_proposal;
  return jsonb_build_object('status', v_status, 'applied', v_applied);
end;
$$;

revoke execute on function public.apply_copilot_proposal(uuid, integer[]) from public, anon;
grant execute on function public.apply_copilot_proposal(uuid, integer[]) to authenticated;
