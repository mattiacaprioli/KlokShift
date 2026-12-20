-- KlokShift Copilot, M4 passo 1: un turno copiato senza ruoli tiene i suoi posti.
begin;

do $$
declare
  wk     date := public.local_now()::date + (8 - extract(isodow from public.local_now()::date)::int);  -- lunedì prossimo
  emp_v1 uuid;
  base   jsonb;
  p      uuid;
  res    jsonb;
begin
  select id into emp_v1 from public.venue_members where member_id = tests.id('M_Emp') and venue_id = tests.id('V1');
  -- Copia di un «Turno unico» con 3 posti e nessun ruolo, senza modello.
  base := jsonb_build_object('key', 'n1', 'templateId', null, 'date', wk + 1, 'title', 'Turno unico',
    'startTime', '10:00', 'endTime', '14:00', 'breakMinutes', 0, 'roleTargets', '[]'::jsonb, 'positionsTotal', 3);

  perform tests.login('Co');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L)', tests.id('V1'), wk,
    jsonb_build_object('newShifts', jsonb_build_array(base || '{"positionsTotal": 2.5}'), 'assignments', '[]'::jsonb, 'uncovered', '[]'::jsonb)),
    'proposal_invalid', 'posti non interi');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L)', tests.id('V1'), wk,
    jsonb_build_object('newShifts', jsonb_build_array(base || '{"positionsTotal": 0}'), 'assignments', '[]'::jsonb, 'uncovered', '[]'::jsonb)),
    'proposal_invalid', 'zero posti');

  p := public.create_copilot_proposal(tests.id('V1'), wk, jsonb_build_object(
    'newShifts', jsonb_build_array(base),
    'assignments', jsonb_build_array(
      jsonb_build_object('shiftKey', 'n1', 'venueMemberId', emp_v1, 'roleId', null, 'reason', 'Emma', 'warnings', '[]'::jsonb)),
    'uncovered', jsonb_build_array(jsonb_build_object('shiftKey', 'n1', 'roleId', null, 'missing', 2, 'reason', 'Nessuno libero'))));
  res := public.apply_copilot_proposal(p);
  perform tests.eq(res ->> 'status', 'approved', 'approvata');
  perform tests.eq((select positions_total from public.shifts where title = 'Turno unico'), 3, 'il turno copiato ha i suoi 3 posti');
  perform tests.eq((select published_at is null from public.shifts where title = 'Turno unico'), true, 'in bozza');
  perform tests.eq((select count(*)::int from public.shift_assignments a join public.shifts s on s.id = a.shift_id
                     where s.title = 'Turno unico'), 1, 'Emma in uno dei tre posti');
  perform tests.logout();
end $$;

rollback;
select 'copilot_copied_shift_positions: ok' as result;
