-- KlokShift Copilot: una bozza della settimana in corso si approva ancora (i turni già finiti si saltano).
begin;

do $$
declare
  today   date := public.local_now()::date;
  monday  date := today - (extract(isodow from today)::int - 1);
  emp_v1  uuid;
  fatto   uuid;
  futuro  uuid;
  p       uuid;
  res     jsonb;
begin
  select id into emp_v1 from public.venue_members where member_id = tests.id('M_Emp') and venue_id = tests.id('V1');
  -- Niente chiusure né assenze di prova che c'entrino: qui conta solo il tempo.
  delete from public.venue_closures where venue_id = tests.id('V1');
  delete from public.staff_absences where member_id = tests.id('M_Emp');
  update public.venues set rest_days = '{}' where id = tests.id('V1');

  -- Due turni in bozza di questa settimana, inseriti da superuser (create_shifts rifiuta quelli
  -- finiti): uno finito stamattina a mezzanotte e un minuto, uno domenica sera.
  -- (Unico caso limite: il test lanciato nel primo minuto di un giorno o nell'ultimo di domenica.)
  insert into public.shifts (venue_id, title, date, start_time, end_time, status, published_at)
  values (tests.id('V1'), 'Finito', today, '00:00', '00:01', 'open', null) returning id into fatto;
  insert into public.shifts (venue_id, title, date, start_time, end_time, status, published_at)
  values (tests.id('V1'), 'Futuro', monday + 6, '23:00', '23:59', 'open', null) returning id into futuro;

  perform tests.login('Co');
  p := public.create_copilot_proposal(tests.id('V1'), monday, jsonb_build_object('uncovered', '[]'::jsonb, 'assignments', jsonb_build_array(
    jsonb_build_object('shiftId', fatto, 'venueMemberId', emp_v1, 'roleId', null, 'reason', 'Emma', 'warnings', '[]'::jsonb),
    jsonb_build_object('shiftId', futuro, 'venueMemberId', emp_v1, 'roleId', null, 'reason', 'Emma', 'warnings', '[]'::jsonb))));

  res := public.apply_copilot_proposal(p);
  perform tests.eq(res ->> 'status', 'partially_approved', 'a settimana iniziata si approva ancora, in parte');
  perform tests.eq(jsonb_array_length(res -> 'applied'), 1, 'solo il turno non ancora finito');
  perform tests.eq(res -> 'skippedPast', '[0]'::jsonb, 'quello finito si salta, e lo dice');
  perform tests.ok(exists (select 1 from public.shift_assignments where shift_id = futuro and venue_member_id = emp_v1), 'Emma è nel turno di domenica');
  perform tests.ok(not exists (select 1 from public.shift_assignments where shift_id = fatto), 'il turno finito non cambia');

  -- Solo turni finiti: niente da applicare, la bozza scade.
  p := public.create_copilot_proposal(tests.id('V1'), monday, jsonb_build_object('uncovered', '[]'::jsonb, 'assignments', jsonb_build_array(
    jsonb_build_object('shiftId', fatto, 'venueMemberId', emp_v1, 'roleId', null, 'reason', 'Emma', 'warnings', '[]'::jsonb))));
  res := public.apply_copilot_proposal(p);
  perform tests.eq(res ->> 'status', 'expired', 'tutte le righe sono di turni finiti: scaduta');
  perform tests.eq((select status from public.ai_proposals where id = p), 'expired', 'e resta scaduta');
  perform tests.logout();
end $$;

rollback;
select 'copilot_proposal_week_started: ok' as result;
