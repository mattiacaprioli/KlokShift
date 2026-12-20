-- KlokShift Copilot, M3b passo 1: la bozza crea anche i turni, dai modelli.
begin;

create function pg_temp.try_apply(p_proposal uuid, p_indexes integer[] default null) returns jsonb language plpgsql as $$
declare v_msg text; v_detail text;
begin
  perform public.apply_copilot_proposal(p_proposal, p_indexes);
  return null;
exception when others then
  get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
  return jsonb_build_object('message', v_msg, 'detail', nullif(v_detail, '')::jsonb);
end $$;
grant execute on function pg_temp.try_apply(uuid, integer[]) to public;

create function pg_temp.pranzi() returns bigint language sql as $$
  select count(*) from public.shifts where venue_id = tests.id('V1') and title = 'Pranzo'
$$;
grant execute on function pg_temp.pranzi() to public;

do $$
declare
  wk        date := public.local_now()::date + (8 - extract(isodow from public.local_now()::date)::int);  -- lunedì prossimo
  sala      uuid;
  sala_v2   uuid;
  tpl       uuid;
  emp_v1    uuid;
  base      jsonb;
  payload   jsonb;
  p         uuid;
  res       jsonb;
  n1        uuid;
begin
  -- Fixture: ruolo Sala in V1 (Emma ce l'ha), un ruolo in V2, il modello «Pranzo» di V1.
  perform tests.login('Ow');
  insert into public.venue_roles (venue_id, name) values (tests.id('V1'), 'Sala') returning id into sala;
  insert into public.venue_roles (venue_id, name) values (tests.id('V2'), 'Sala V2') returning id into sala_v2;
  perform tests.logout();
  select id into emp_v1 from public.venue_members where member_id = tests.id('M_Emp') and venue_id = tests.id('V1');
  insert into public.venue_member_roles (venue_member_id, venue_id, role_id) values (emp_v1, tests.id('V1'), sala);
  insert into public.shift_templates (venue_id, name, start_time, end_time, role_targets)
  values (tests.id('V1'), 'Pranzo', '11:00', '15:00', jsonb_build_array(jsonb_build_object('role_id', sala, 'count', 1)))
  returning id into tpl;

  -- Due pranzi nuovi (martedì e mercoledì), Emma in entrambi.
  base := jsonb_build_object('key', 'n1', 'templateId', tpl, 'date', wk + 1, 'title', 'Pranzo',
    'startTime', '11:00', 'endTime', '15:00', 'breakMinutes', 0,
    'roleTargets', jsonb_build_array(jsonb_build_object('roleId', sala, 'count', 1)));
  payload := jsonb_build_object(
    'newShifts', jsonb_build_array(base, base || jsonb_build_object('key', 'n2', 'date', wk + 2)),
    'assignments', jsonb_build_array(
      jsonb_build_object('shiftKey', 'n1', 'venueMemberId', emp_v1, 'roleId', sala, 'reason', 'Emma', 'warnings', '[]'::jsonb),
      jsonb_build_object('shiftKey', 'n2', 'venueMemberId', emp_v1, 'roleId', sala, 'reason', 'Emma', 'warnings', '[]'::jsonb)),
    'uncovered', '[]'::jsonb);

  -- ---------------------------------------------------------------------------
  -- Forma e perimetro: ogni turno nuovo e ogni riferimento si controllano.
  -- ---------------------------------------------------------------------------
  perform tests.login('Co');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L)', tests.id('V1'), wk,
    jsonb_set(payload, '{assignments,0,shiftKey}', '"n9"')), 'proposal_invalid', 'un turno nuovo che non c''è');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L)', tests.id('V1'), wk,
    jsonb_set(payload, '{newShifts,0,date}', to_jsonb(wk + 7))), 'proposal_invalid', 'fuori dalla settimana');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L)', tests.id('V1'), wk,
    jsonb_set(payload, '{newShifts,0,date}', '"2026-13-45"')), 'proposal_invalid', 'una data che non esiste');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L)', tests.id('V1'), wk,
    jsonb_set(payload, '{newShifts,0,roleTargets,0,roleId}', to_jsonb(sala_v2))), 'proposal_invalid', 'un ruolo di un''altra sede');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L)', tests.id('V1'), wk,
    jsonb_set(payload, '{newShifts,1,key}', '"n1"')), 'proposal_invalid', 'due turni nuovi con la stessa chiave');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L)', tests.id('V1'), wk,
    jsonb_set(payload, '{newShifts,0,endTime}', '"25:00"')), 'proposal_invalid', 'un orario che non esiste');
  perform tests.eq(pg_temp.pranzi(), 0::bigint, 'creare la bozza non crea turni');

  -- ---------------------------------------------------------------------------
  -- Approvata in parte: i turni nuovi nascono tutti (in bozza), le persone solo dove scelto.
  -- ---------------------------------------------------------------------------
  p := public.create_copilot_proposal(tests.id('V1'), wk, payload);
  res := public.apply_copilot_proposal(p, array[0]);
  perform tests.eq(res ->> 'status', 'partially_approved', 'approvata in parte');
  perform tests.eq(pg_temp.pranzi(), 2::bigint, 'nati i due pranzi');
  perform tests.ok((select bool_and(published_at is null) from public.shifts where title = 'Pranzo'), 'in bozza, nessuno avvisato');
  n1 := (res -> 'createdShifts' ->> 'n1')::uuid;
  perform tests.eq((select count(*) from public.shift_assignments where shift_id = n1), 1::bigint, 'Emma nel pranzo di martedì');
  perform tests.eq((select count(*) from public.shift_assignments a join public.shifts s on s.id = a.shift_id
                     where s.title = 'Pranzo' and s.date = wk + 2), 0::bigint, 'mercoledì senza persone');
  perform tests.eq((select count(*) from public.shift_role_requirements where shift_id = n1), 1::bigint, 'il posto in Sala del modello');
  perform tests.eq((res -> 'applied' -> 0 ->> 'index')::int, 0, 'ogni scrittura dice la sua riga');
  perform tests.ok((select created_shifts ? 'n2' from public.ai_proposals where id = p), 'si ritrovano i turni creati');

  -- ---------------------------------------------------------------------------
  -- Un conflitto su un turno nuovo annulla tutto, anche i turni: la sede chiude giovedì.
  -- ---------------------------------------------------------------------------
  perform tests.login('Ow');
  perform public.save_venue_closure(tests.id('V1'), wk + 3, wk + 3, 'Lavori');
  perform tests.login('Co');
  p := public.create_copilot_proposal(tests.id('V1'), wk, jsonb_build_object(
    'newShifts', jsonb_build_array(base || jsonb_build_object('key', 'n3', 'date', wk + 3)),
    'assignments', jsonb_build_array(
      jsonb_build_object('shiftKey', 'n3', 'venueMemberId', emp_v1, 'roleId', sala, 'reason', 'Emma', 'warnings', '[]'::jsonb)),
    'uncovered', '[]'::jsonb));
  res := pg_temp.try_apply(p);
  perform tests.eq(res ->> 'message', 'proposal_conflicts', 'conflitto');
  perform tests.eq(res -> 'detail' -> 0 ->> 'rule', 'R4', 'sede chiusa');
  perform tests.eq((res -> 'detail' -> 0 ->> 'index')::int, 0, 'con la riga della bozza');
  perform tests.eq(res -> 'detail' -> 0 ->> 'shiftId', 'n3', 'e il turno nuovo per chiave');
  perform tests.eq(pg_temp.pranzi(), 2::bigint, 'il pranzo di giovedì non è nato');
  perform tests.eq((select status from public.ai_proposals where id = p), 'pending', 'la bozza resta viva');
  perform tests.logout();
end $$;

rollback;
select 'copilot_proposal_new_shifts: ok' as result;
