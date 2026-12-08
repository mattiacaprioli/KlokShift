-- Regole di pianificazione della sede (migration venue_scheduling_rules).
begin;

create function pg_temp.rules(p_venue text) returns text language sql as $$
  select concat_ws('/', min_rest_minutes, max_daily_minutes, max_weekly_minutes)
    from public.venues where id = tests.id(p_venue)
$$;
grant execute on function pg_temp.rules(text) to public;

do $$
begin
  -- Una sede nuova non ha vincoli.
  perform tests.eq(pg_temp.rules('V1'), '0/0/0', 'di default nessun vincolo');

  -- La titolare le imposta.
  perform tests.login('Ow');
  perform public.set_venue_scheduling_rules(tests.id('V1'), 660, 600, 2400);
  perform tests.eq(pg_temp.rules('V1'), '660/600/2400', 'riposo 11 h, 10 h al giorno, 40 h a settimana');
  perform public.set_venue_scheduling_rules(tests.id('V1'), 0, 0, 0);
  perform tests.eq(pg_temp.rules('V1'), '0/0/0', 'e le può togliere');

  -- Valori senza senso.
  perform tests.raises(format('select public.set_venue_scheduling_rules(%L, -1, 0, 0)', tests.id('V1')),
    'scheduling_rules_invalid', 'riposo negativo');
  perform tests.raises(format('select public.set_venue_scheduling_rules(%L, 1441, 0, 0)', tests.id('V1')),
    'scheduling_rules_invalid', 'riposo oltre le 24 ore');
  perform tests.raises(format('select public.set_venue_scheduling_rules(%L, 0, 600, 480)', tests.id('V1')),
    'scheduling_rules_invalid', 'il limite del giorno supera quello della settimana');
  perform tests.raises(format('select public.set_venue_scheduling_rules(%L, null, 0, 0)', tests.id('V1')),
    'scheduling_rules_invalid', 'valori mancanti');

  -- Scrittura diretta: chiusa.
  perform tests.raises(format('update public.venues set min_rest_minutes = 60 where id = %L', tests.id('V1')),
    'permission denied', 'niente UPDATE da REST sulle colonne nuove');

  -- Chi non gestisce la sede («Sede») non le cambia.
  perform tests.login('Co');
  perform tests.raises(format('select public.set_venue_scheduling_rules(%L, 660, 0, 0)', tests.id('V1')),
    'not_allowed', 'Co ha «Turni» ma non «Sede»');
  perform tests.login('Emp');
  perform tests.raises(format('select public.set_venue_scheduling_rules(%L, 660, 0, 0)', tests.id('V1')),
    'not_allowed', 'un dipendente no');
  perform tests.login('Str');
  perform tests.raises(format('select public.set_venue_scheduling_rules(%L, 660, 0, 0)', tests.id('V1')),
    'not_allowed', 'un estraneo no');
  perform tests.logout();
  perform tests.eq(pg_temp.rules('V1'), '0/0/0', 'niente è cambiato');
end $$;

rollback;
select 'venue_scheduling_rules: ok' as result;
