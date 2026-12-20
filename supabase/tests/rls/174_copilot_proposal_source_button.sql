-- KlokShift Copilot, M4 passo 3: la bozza dal pulsante (source = 'button').
begin;

do $$
declare
  wk  date := public.local_now()::date + (8 - extract(isodow from public.local_now()::date)::int);  -- lunedì prossimo
  ok  jsonb := jsonb_build_object('assignments', '[]'::jsonb, 'uncovered', '[]'::jsonb);
  p1  uuid;
  p2  uuid;
  cnv uuid;
begin
  perform tests.login('Co');
  p1 := public.create_copilot_proposal(tests.id('V1'), wk, ok);
  perform tests.eq((select source from public.ai_proposals where id = p1), 'chat', 'senza p_source resta «chat»');

  p2 := public.create_copilot_proposal(tests.id('V1'), wk, ok, null, 'button');
  perform tests.eq((select source || '/' || version from public.ai_proposals where id = p2), 'button/2', 'dal pulsante, versione 2');
  perform tests.eq((select status from public.ai_proposals where id = p1), 'superseded', 'supera anche quella della chat');

  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L::jsonb, null, %L)', tests.id('V1'), wk, ok, 'routine'),
    'proposal_invalid', 'la routine non esiste più');
  cnv := public.create_copilot_conversation(tests.id('V1'));
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L::jsonb, %L, %L)', tests.id('V1'), wk, ok, cnv, 'button'),
    'proposal_invalid', 'dal pulsante non c''è una conversazione');
  perform tests.raises(format('select public.create_copilot_proposal(%L, %L, %L::jsonb, null, %L)', tests.id('V2'), wk, ok, 'button'),
    'not_allowed', 'i permessi valgono anche dal pulsante');
  perform tests.logout();
end $$;

rollback;
select 'copilot_proposal_source_button: ok' as result;
