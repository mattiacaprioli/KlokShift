-- KlokShift Copilot: la bozza salvata con la risposta che l'ha creata.
begin;

do $$
declare
  wk  date := public.local_now()::date + (8 - extract(isodow from public.local_now()::date)::int);  -- lunedì prossimo
  c1  uuid;
  m   uuid;
  p   uuid;
  p2  uuid;
begin
  perform tests.login('Co');
  c1 := public.create_copilot_conversation(tests.id('V1'));
  p := public.create_copilot_proposal(tests.id('V1'), wk,
    jsonb_build_object('assignments', '[]'::jsonb, 'uncovered', '[]'::jsonb), c1);

  m := public.add_copilot_message(c1, 'assistant', 'Ho preparato la bozza.', 'complete',
    jsonb_build_object('id', p, 'summary', '0 posti coperti'));
  perform tests.eq((select proposal ->> 'id' from public.ai_messages where id = m), p::text, 'la risposta ricorda la bozza');
  perform tests.eq((select proposal ->> 'summary' from public.ai_messages where id = m), '0 posti coperti', 'con il riepilogo');

  -- Le chiamate di prima (senza bozza) restano valide.
  perform public.add_copilot_message(c1, 'user', 'Grazie');

  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L, %L, %L::jsonb)', c1, 'user', 'x', 'complete',
    jsonb_build_object('id', p, 'summary', 's')), 'proposal_invalid', 'una domanda non porta bozze');
  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L, %L, %L::jsonb)', c1, 'assistant', 'x', 'complete',
    jsonb_build_object('id', gen_random_uuid(), 'summary', 's')), 'proposal_invalid', 'una bozza che non esiste');

  -- Una bozza di un'altra sede (la crea la titolare su V2): non si attacca a una chat di V1.
  perform tests.login('Ow');
  p2 := public.create_copilot_proposal(tests.id('V2'), wk,
    jsonb_build_object('assignments', '[]'::jsonb, 'uncovered', '[]'::jsonb));
  perform tests.login('Co');
  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L, %L, %L::jsonb)', c1, 'assistant', 'x', 'complete',
    jsonb_build_object('id', p2, 'summary', 's')), 'proposal_invalid', 'una bozza di un''altra sede');
  perform tests.logout();
end $$;

rollback;
select 'copilot_message_proposal: ok' as result;
