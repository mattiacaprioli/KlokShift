-- KlokShift Copilot, M3 passo 2: lo snapshot di pianificazione.
begin;

do $$
declare
  wk     date := public.local_now()::date + (8 - extract(isodow from public.local_now()::date)::int);  -- lunedì prossimo
  sala   uuid;
  emp_v1 uuid;
  emp_v2 uuid;
  snap   jsonb;
  draft  jsonb;
begin
  -- Fixture: un ruolo in V1, Emma (dipendente) con quel ruolo, anche in V2, con un contratto.
  perform tests.login('Ow');
  insert into public.venue_roles (venue_id, name) values (tests.id('V1'), 'Sala') returning id into sala;
  perform tests.logout();
  select id into emp_v1 from public.venue_members where member_id = tests.id('M_Emp') and venue_id = tests.id('V1');
  insert into public.venue_member_roles (venue_member_id, venue_id, role_id) values (emp_v1, tests.id('V1'), sala);
  insert into public.venue_members (member_id, venue_id, workspace_id, employment_type)
  values (tests.id('M_Emp'), tests.id('V2'), tests.id('W1'), 'fisso') returning id into emp_v2;
  insert into public.member_hr (member_id, contract_hours, contract_period) values (tests.id('M_Emp'), 40, 'week');

  perform tests.login('Ow');
  -- Bozze in V1: martedì sera con 2 posti in Sala (Emma già dentro) e sabato a cavallo della mezzanotte.
  perform public.create_shifts(jsonb_build_array(
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Cena', 'date', wk + 1,
      'start_time', '18:00', 'end_time', '23:00', 'draft', true,
      'role_targets', jsonb_build_array(jsonb_build_object('role_id', sala, 'count', 2)),
      'staff', jsonb_build_array(jsonb_build_object('venue_member_id', emp_v1, 'role_id', sala))),
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Notte', 'date', wk + 5,
      'start_time', '22:00', 'end_time', '02:00', 'draft', true, 'staff', '[]'::jsonb),
    -- Pubblicato: non è da riempire, quindi non è nei turni dello snapshot.
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Pubblicato', 'date', wk + 3,
      'start_time', '12:00', 'end_time', '15:00', 'staff', '[]'::jsonb)));
  -- Emma lavora anche in V2 martedì a pranzo: un impegno in un'altra sede.
  perform public.create_shifts(jsonb_build_array(
    jsonb_build_object('venue_id', tests.id('V2'), 'title', 'Pranzo V2', 'date', wk + 1,
      'start_time', '11:00', 'end_time', '15:00',
      'staff', jsonb_build_array(jsonb_build_object('venue_member_id', emp_v2)))));
  -- Chiusure: riposo la domenica, patrono il mercoledì (ogni anno, salvato l'anno scorso).
  perform public.set_venue_rest_days(tests.id('V1'), array[7]::smallint[]);
  perform public.save_venue_closure(tests.id('V1'), (wk + 2 - interval '1 year')::date, (wk + 2 - interval '1 year')::date, 'Patrono', true);
  -- Assenze di Emma: ferie giovedì (approvate dalla titolare).
  perform public.record_absence(tests.id('M_Emp'), 'ferie', wk + 3, wk + 3);
  perform tests.logout();
  insert into public.staff_absences (member_id, kind, start_date, end_date, status)
  values (tests.id('M_Emp'), 'ferie', wk + 4, wk + 4, 'pending'),
         (tests.id('M_Emp'), 'ferie', wk + 4, wk + 4, 'rejected');

  -- ---------------------------------------------------------------------------
  -- Chi può chiederlo.
  -- ---------------------------------------------------------------------------
  perform tests.login('Co');
  snap := public.copilot_planning_snapshot(tests.id('V1'), wk);
  perform tests.raises(format('select public.copilot_planning_snapshot(%L, %L)', tests.id('V2'), wk),
    'not_allowed', 'Co ha ambito solo V1');
  perform tests.raises(format('select public.copilot_planning_snapshot(%L, %L)', tests.id('V1'), wk + 1),
    'week_start_not_monday', 'la settimana parte di lunedì');
  perform tests.login('Co2');
  perform tests.raises(format('select public.copilot_planning_snapshot(%L, %L)', tests.id('V1'), wk),
    'not_allowed', 'Co2 ha solo «Ore»: non prepara turni');
  perform tests.login('Emp');
  perform tests.raises(format('select public.copilot_planning_snapshot(%L, %L)', tests.id('V1'), wk),
    'not_allowed', 'un dipendente no');
  perform tests.login('Str');
  perform tests.raises(format('select public.copilot_planning_snapshot(%L, %L)', tests.id('V1'), wk),
    'not_allowed', 'un estraneo no');

  -- ---------------------------------------------------------------------------
  -- Cosa contiene (visto da Co).
  -- ---------------------------------------------------------------------------
  perform tests.eq(snap #>> '{week,from}', wk::text, 'la settimana da lunedì');
  perform tests.eq(snap #>> '{week,to}', (wk + 6)::text, 'a domenica');
  perform tests.eq(snap #>> '{venue,rules,minRestMinutes}', '0', 'le regole della sede');

  perform tests.eq(jsonb_array_length(snap -> 'shifts'), 2, 'solo le bozze aperte della sede: non il pubblicato');
  select s into draft from jsonb_array_elements(snap -> 'shifts') s where s ->> 'title' = 'Cena';
  perform tests.eq(draft #>> '{requirements,0,count}', '2', '2 posti in Sala');
  perform tests.eq(draft #>> '{assignments,0,venueMemberId}', emp_v1::text, 'Emma è già dentro');
  perform tests.eq((select s ->> 'endsAt' from jsonb_array_elements(snap -> 'shifts') s where s ->> 'title' = 'Notte'),
    to_char(wk + 6, 'YYYY-MM-DD') || 'T02:00:00', 'il turno di notte finisce il giorno dopo');

  perform tests.ok(exists (select 1 from jsonb_array_elements(snap -> 'people') p
                            where p ->> 'venueMemberId' = emp_v1::text and p -> 'roleIds' ? sala::text),
    'Emma è nelle persone della sede, con il ruolo Sala');
  perform tests.ok((select p -> 'contract' from jsonb_array_elements(snap -> 'people') p
                     where p ->> 'venueMemberId' = emp_v1::text) = 'null'::jsonb,
    'Co non ha «Team»: niente contratto');

  perform tests.ok(exists (select 1 from jsonb_array_elements(snap -> 'commitments') c
                            where c ->> 'memberId' = tests.id('M_Emp')::text and c ->> 'venueId' = tests.id('V2')::text),
    'l''impegno di Emma in V2 c''è, anche se V2 è fuori dall''ambito di Co');
  perform tests.ok(not (snap -> 'commitments')::text like '%"name"%', 'ma senza il nome della sede');

  perform tests.eq(snap -> 'closedDates', jsonb_build_array(wk + 2, wk + 6),
    'chiusa mercoledì (patrono, ogni anno) e domenica (riposo)');

  perform tests.eq(jsonb_array_length(snap -> 'absences'), 2, 'approvata e in attesa, non la rifiutata');
  perform tests.ok(not exists (select 1 from jsonb_array_elements(snap -> 'absences') a where a ? 'kind' or a ? 'note'),
    'mai il tipo né la nota');

  -- La titolare ha «Team»: vede il contratto.
  perform tests.login('Ow');
  snap := public.copilot_planning_snapshot(tests.id('V1'), wk);
  perform tests.eq((select p -> 'contract' from jsonb_array_elements(snap -> 'people') p
                     where p ->> 'venueMemberId' = emp_v1::text), '{"hours": 40, "period": "week"}'::jsonb,
    'con «Team» c''è il contratto');
  perform tests.logout();
end $$;

rollback;
select 'copilot_planning_snapshot: ok' as result;
