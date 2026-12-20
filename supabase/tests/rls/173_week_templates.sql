-- KlokShift Copilot, M4 passo 2: i modelli di settimana.
begin;

do $$
declare
  wk     date := public.local_now()::date + (8 - extract(isodow from public.local_now()::date)::int);  -- lunedì prossimo
  sala   uuid;
  old    uuid;
  t      uuid;
  shifts jsonb;
begin
  -- Fixture: una settimana di V1 con due turni veri, uno annullato e uno con un ruolo archiviato.
  perform tests.login('Ow');
  insert into public.venue_roles (venue_id, name) values (tests.id('V1'), 'Sala') returning id into sala;
  insert into public.venue_roles (venue_id, name) values (tests.id('V1'), 'Vecchio') returning id into old;
  perform public.create_shifts(jsonb_build_array(
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Cena', 'date', wk + 4, 'start_time', '18:00', 'end_time', '23:00',
      'draft', true, 'break_minutes', 30, 'staff', '[]'::jsonb,
      'role_targets', jsonb_build_array(jsonb_build_object('role_id', sala, 'count', 2), jsonb_build_object('role_id', old, 'count', 1))),
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Pranzo', 'date', wk + 1, 'start_time', '11:00', 'end_time', '15:00',
      'draft', true, 'staff', '[]'::jsonb),
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Annullato', 'date', wk + 2, 'start_time', '11:00', 'end_time', '15:00',
      'draft', true, 'staff', '[]'::jsonb)));
  perform tests.logout();
  update public.shifts set status = 'cancelled' where title = 'Annullato';
  update public.venue_roles set archived_at = now() where id = old;

  -- ---------------------------------------------------------------------------
  -- Salvare: dai turni veri della settimana, in ordine, senza persone.
  -- ---------------------------------------------------------------------------
  perform tests.login('Co2');
  perform tests.raises(format('select public.save_week_template(%L, %L, %L)', tests.id('V1'), 'Normale', wk),
    'not_allowed', 'chi ha solo «Ore» non salva modelli');
  perform tests.login('Co');
  perform tests.raises(format('select public.save_week_template(%L, %L, %L)', tests.id('V1'), '  ', wk), 'name_required', 'serve un nome');
  perform tests.raises(format('select public.save_week_template(%L, %L, %L)', tests.id('V1'), 'Normale', wk + 1), 'template_invalid', 'serve un lunedì');
  perform tests.raises(format('select public.save_week_template(%L, %L, %L)', tests.id('V1'), 'Vuota', wk + 7), 'week_template_empty', 'una settimana senza turni');

  t := public.save_week_template(tests.id('V1'), 'Normale', wk);
  select w.shifts into shifts from public.week_templates w where w.id = t;
  perform tests.eq(jsonb_array_length(shifts), 2, 'due turni: l''annullato resta fuori');
  perform tests.eq(shifts -> 0 ->> 'title', 'Pranzo', 'in ordine di giorno: prima il martedì');
  perform tests.eq((shifts -> 0 ->> 'weekday')::int, 2, 'martedì = 2');
  perform tests.eq(shifts -> 1 ->> 'startTime', '18:00', 'orari come HH:MM');
  perform tests.eq((shifts -> 1 ->> 'breakMinutes')::int, 30, 'con la pausa');
  perform tests.eq(jsonb_array_length(shifts -> 1 -> 'roleTargets'), 1, 'il ruolo archiviato non passa');
  perform tests.ok(not (shifts::text ilike '%venue_member%'), 'nessuna persona nel modello');

  -- Stesso nome (maiuscole e spazi diversi): aggiorna, non duplica.
  perform tests.eq(public.save_week_template(tests.id('V1'), ' normale ', wk), t, 'stesso modello');
  perform tests.eq((select count(*)::int from public.week_templates where venue_id = tests.id('V1')), 1, 'uno solo');

  -- ---------------------------------------------------------------------------
  -- Rinominare ed eliminare.
  -- ---------------------------------------------------------------------------
  perform public.save_week_template(tests.id('V1'), 'Estate', wk);
  perform tests.raises(format('select public.rename_week_template(%L, %L)', t, 'ESTATE'), 'name_taken', 'nome già usato');
  perform public.rename_week_template(t, 'Inverno');
  perform tests.eq((select name from public.week_templates where id = t), 'Inverno', 'rinominato');

  perform tests.login('Co2');
  perform tests.raises(format('select public.delete_week_template(%L)', t), 'not_allowed', 'chi non prepara i turni non elimina');
  perform tests.eq((select count(*)::int from public.week_templates), 0, 'e non li vede');
  perform tests.login('Co');
  perform public.delete_week_template(t);
  perform tests.eq((select count(*)::int from public.week_templates where venue_id = tests.id('V1')), 1, 'eliminato, resta Estate');
  perform tests.eq((select count(*)::int from public.shifts where venue_id = tests.id('V1') and title in ('Pranzo', 'Cena')), 2,
    'i turni della settimana restano');
  perform tests.logout();
end $$;

rollback;
select 'week_templates: ok' as result;
