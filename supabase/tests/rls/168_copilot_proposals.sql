-- KlokShift Copilot, M3 passo 5a: le bozze (ai_proposals), creazione e rifiuto.
begin;

create function pg_temp.count_proposals() returns bigint language sql as $$ select count(*) from public.ai_proposals $$;
grant execute on function pg_temp.count_proposals() to public;

do $$
declare
  wk     date := public.local_now()::date + (8 - extract(isodow from public.local_now()::date)::int);  -- lunedì prossimo
  emp_v1 uuid;
  draft  uuid;
  pub    uuid;
  later  uuid;
  p1     uuid;
  p2     uuid;
  ok     jsonb;
begin
  select id into emp_v1 from public.venue_members where member_id = tests.id('M_Emp') and venue_id = tests.id('V1');
  perform tests.login('Ow');
  perform public.create_shifts(jsonb_build_array(
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Bozza', 'date', wk + 1, 'start_time', '18:00', 'end_time', '23:00', 'draft', true, 'staff', '[]'::jsonb),
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Pubblicato', 'date', wk + 2, 'start_time', '18:00', 'end_time', '23:00', 'staff', '[]'::jsonb),
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Dopo', 'date', wk + 8, 'start_time', '18:00', 'end_time', '23:00', 'draft', true, 'staff', '[]'::jsonb)));
  select id into draft from public.shifts where title = 'Bozza';
  select id into pub from public.shifts where title = 'Pubblicato';
  select id into later from public.shifts where title = 'Dopo';
  ok := jsonb_build_object(
    'assignments', jsonb_build_array(jsonb_build_object('shiftId', draft, 'venueMemberId', emp_v1, 'roleId', null,
      'reason', 'Emma: non ha altri impegni in quell''orario.', 'warnings', '[]'::jsonb)),
    'uncovered', '[]'::jsonb);

  -- ---------------------------------------------------------------------------
  -- Creare: chi prepara i turni della sede.
  -- ---------------------------------------------------------------------------
  perform tests.login('Co');
  p1 := public.create_copilot_proposal(tests.id('V1'), wk, ok);
  perform tests.eq((select status || '/' || version from public.ai_proposals where id = p1), 'pending/1', 'nasce viva, versione 1');

  p2 := public.create_copilot_proposal(tests.id('V1'), wk, ok);
  perform tests.eq((select status from public.ai_proposals where id = p1), 'superseded', 'la nuova supera la precedente');
  perform tests.eq((select status || '/' || version from public.ai_proposals where id = p2), 'pending/2', 'versione 2');

  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L::jsonb)', tests.id('V2'), wk, ok),
    'not_allowed', 'Co ha ambito solo V1');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L::jsonb)', tests.id('V1'), wk + 1, ok),
    'week_start_not_monday', 'settimana da lunedì');

  -- La forma e il perimetro della bozza.
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L::jsonb)', tests.id('V1'), wk,
    jsonb_set(ok, '{assignments,0,shiftId}', to_jsonb(pub))), 'proposal_invalid', 'un turno già pubblicato');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L::jsonb)', tests.id('V1'), wk,
    jsonb_set(ok, '{assignments,0,shiftId}', to_jsonb(later))), 'proposal_invalid', 'un turno di un''altra settimana');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L::jsonb)', tests.id('V1'), wk,
    jsonb_set(ok, '{assignments,0,venueMemberId}', to_jsonb(gen_random_uuid()))), 'proposal_invalid', 'una persona fuori dalla sede');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L::jsonb)', tests.id('V1'), wk,
    '{"assignments": "tutti", "uncovered": []}'), 'proposal_invalid', 'una forma sbagliata');

  -- Scritture dirette: chiuse.
  perform tests.raises(format('update public.ai_proposals set status = %L where id = %L', 'approved', p2),
    'permission denied', 'niente UPDATE da REST');
  perform tests.raises(format('delete from public.ai_proposals where id = %L', p2),
    'permission denied', 'niente DELETE da REST');

  -- ---------------------------------------------------------------------------
  -- Chi le vede: tutti i manager con «Turni» sulla sede.
  -- ---------------------------------------------------------------------------
  perform tests.login('Ow');
  perform tests.eq(pg_temp.count_proposals(), 2::bigint, 'la titolare vede le bozze di Co');
  perform tests.login('Co2');
  perform tests.eq(pg_temp.count_proposals(), 0::bigint, 'chi ha solo «Ore» no');
  perform tests.login('Emp');
  perform tests.eq(pg_temp.count_proposals(), 0::bigint, 'un dipendente no');
  perform tests.login('Str');
  perform tests.eq(pg_temp.count_proposals(), 0::bigint, 'un estraneo no');

  -- ---------------------------------------------------------------------------
  -- Rifiutare: una volta sola, con una nota.
  -- ---------------------------------------------------------------------------
  perform tests.login('Str');
  perform tests.raises(format('select public.reject_copilot_proposal(%L)', p2), 'not_allowed', 'un estraneo non rifiuta');
  perform tests.login('Ow');
  perform public.reject_copilot_proposal(p2, '  Sabato teniamo Luca  ');
  perform tests.eq((select status || ' · ' || decision_note from public.ai_proposals where id = p2),
    'rejected · Sabato teniamo Luca', 'rifiutata con la nota');
  perform tests.ok((select decided_by = tests.id('Ow') and decided_at is not null from public.ai_proposals where id = p2),
    'si sa chi e quando');
  perform tests.raises(format('select public.reject_copilot_proposal(%L)', p2), 'proposal_not_pending', 'non si rifiuta due volte');
  perform tests.raises(format('select public.reject_copilot_proposal(%L)', p1), 'proposal_not_pending', 'né una superata');
  perform tests.logout();
end $$;

rollback;
select 'copilot_proposals: ok' as result;
