-- KlokShift Copilot: pulizia delle bozze (scadute, sostituite, vecchie decisioni).
begin;

do $$
declare
  this_monday date := public.local_now()::date - (extract(isodow from public.local_now()::date)::int - 1);
  next_monday date := this_monday + 7;
  empty       constant jsonb := '{"assignments": [], "uncovered": []}';
  n           integer;
begin
  -- Fixture diretta (da superuser): una bozza per ogni caso, tutte in V1.
  insert into public.ai_proposals (venue_id, week_start, version, status, payload, created_at, decided_at) values
    (tests.id('V1'), this_monday - 7,   1, 'pending',            empty, now() - interval '9 days',   null),                         -- settimana finita: scade
    (tests.id('V1'), this_monday,       1, 'pending',            empty, now() - interval '3 days',   null),                         -- settimana in corso: resta
    (tests.id('V1'), next_monday,       1, 'pending',            empty, now(),                       null),                         -- futura: resta viva
    (tests.id('V1'), this_monday - 70,  1, 'superseded',         empty, now() - interval '40 days',  now() - interval '40 days'),   -- via
    (tests.id('V1'), this_monday - 14,  2, 'expired',            empty, now() - interval '10 days',  now() - interval '10 days'),   -- recente: resta
    (tests.id('V1'), this_monday - 399, 1, 'approved',           empty, now() - interval '13 months', now() - interval '13 months'), -- via
    (tests.id('V1'), this_monday - 63,  1, 'partially_approved', empty, now() - interval '2 months', now() - interval '2 months'),  -- resta
    (tests.id('V1'), this_monday - 420, 2, 'rejected',           empty, now() - interval '14 months', now() - interval '14 months'); -- via

  n := private.purge_copilot_proposals();
  perform tests.eq(n, 3, 'cancellate: la sostituita vecchia, l''approvata e la rifiutata di più di un anno');

  perform tests.eq((select status from public.ai_proposals where week_start = this_monday - 7),
    'expired', 'la bozza della settimana finita è scaduta');
  perform tests.eq((select status from public.ai_proposals where week_start = this_monday),
    'pending', 'quella della settimana in corso si può ancora approvare');
  perform tests.eq((select status from public.ai_proposals where week_start = next_monday),
    'pending', 'quella della settimana prossima resta da decidere');
  perform tests.eq((select count(*)::int from public.ai_proposals), 5, 'restano le recenti e le decisioni dell''ultimo anno');

  -- Appena scaduta non si cancella: ha 30 giorni come le altre.
  perform tests.eq(private.purge_copilot_proposals(), 0, 'una seconda notte non cancella altro');

  perform tests.ok(not has_function_privilege('authenticated', 'private.purge_copilot_proposals()', 'execute'),
    'la pulizia non si chiama dall''app');
end $$;

rollback;
select 'copilot_proposals_retention: ok' as result;
