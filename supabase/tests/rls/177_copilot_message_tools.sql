-- KlokShift Copilot: gli strumenti di ogni risposta nel registro (US-12).
begin;

do $$
declare
  c1    uuid;
  m     uuid;
  -- Non «tools»: in plpgsql una variabile con il nome della colonna rende ambigue le query.
  v_tools constant jsonb := '[{"tool": "list_shifts", "ok": true, "ms": 120}, {"tool": "find_replacements", "ok": false, "ms": 10000}]';
begin
  perform tests.login('Co');
  c1 := public.create_copilot_conversation(tests.id('V1'));

  m := public.add_copilot_message(c1, 'assistant', 'Sabato lavorano Giulia e Luca.', 'complete', null, v_tools);
  perform tests.eq((select jsonb_array_length(tools) from public.ai_messages where id = m), 2, 'la risposta ricorda gli strumenti');
  perform tests.eq((select tools -> 1 ->> 'tool' from public.ai_messages where id = m), 'find_replacements', 'con il nome');
  perform tests.eq((select (tools -> 1 ->> 'ok')::boolean from public.ai_messages where id = m), false, 'e l''esito');

  -- Le chiamate di prima (senza strumenti) restano valide.
  perform public.add_copilot_message(c1, 'user', 'Grazie');
  perform public.add_copilot_message(c1, 'assistant', 'Prego.');

  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L, %L, null, %L::jsonb)', c1, 'user', 'x', 'complete', v_tools),
    'tools_invalid', 'una domanda non porta strumenti');
  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L, %L, null, %L::jsonb)', c1, 'assistant', 'x', 'complete',
    '[{"tool": "list_shifts", "ok": true, "ms": 1, "args": {"person": "Giulia"}}]'), 'tools_invalid', 'niente argomenti: solo nome, esito, tempo');
  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L, %L, null, %L::jsonb)', c1, 'assistant', 'x', 'complete',
    '[{"tool": "DROP TABLE", "ok": true, "ms": 1}]'), 'tools_invalid', 'un nome di strumento strano');
  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L, %L, null, %L::jsonb)', c1, 'assistant', 'x', 'complete',
    '{"tool": "list_shifts"}'), 'tools_invalid', 'non un elenco');
  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L, %L, null, %L::jsonb)', c1, 'assistant', 'x', 'complete', '[]'),
    'tools_invalid', 'un elenco vuoto: si passa null');
  perform tests.logout();
end $$;

rollback;
select 'copilot_message_tools: ok' as result;
