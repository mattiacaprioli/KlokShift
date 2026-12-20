-- KlokShift Copilot: eliminare una propria conversazione.
begin;

do $$
declare
  wk  date := public.local_now()::date + (8 - extract(isodow from public.local_now()::date)::int);  -- lunedì prossimo
  c1  uuid;
  c2  uuid;
  p   uuid;
begin
  perform tests.login('Co');
  c1 := public.create_copilot_conversation(tests.id('V1'));
  c2 := public.create_copilot_conversation(tests.id('V1'));
  perform public.add_copilot_message(c1, 'user', 'Chi lavora sabato?');
  perform public.add_copilot_message(c1, 'assistant', 'Emma e Luca.');
  p := public.create_copilot_proposal(tests.id('V1'), wk,
    jsonb_build_object('assignments', '[]'::jsonb, 'uncovered', '[]'::jsonb), c1);

  -- Solo le proprie: la titolare non elimina quella di Co, un estraneo neppure.
  perform tests.login('Ow');
  perform tests.raises(format('select public.delete_copilot_conversation(%L)', c1), 'not_found',
    'la titolare non elimina le chat di Co');
  perform tests.login('Str');
  perform tests.raises(format('select public.delete_copilot_conversation(%L)', c1), 'not_found',
    'un estraneo neppure');

  perform tests.login('Co');
  perform public.delete_copilot_conversation(c1);
  perform tests.eq((select count(*)::int from public.ai_conversations where id = c1), 0, 'eliminata');
  perform tests.eq((select count(*)::int from public.ai_messages where conversation_id = c1), 0, 'con i messaggi');
  perform tests.eq((select count(*)::int from public.ai_conversations where id = c2), 1, 'le altre restano');
  perform tests.ok((select conversation_id is null from public.ai_proposals where id = p),
    'la bozza nata dalla chat resta, senza conversazione');
  perform tests.raises(format('select public.delete_copilot_conversation(%L)', c1), 'not_found',
    'una seconda volta: non c''è più');
  perform tests.logout();
end $$;

rollback;
select 'copilot_delete_conversation: ok' as result;
