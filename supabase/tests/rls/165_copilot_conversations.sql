-- KlokShift Copilot: lo storico delle chat (migration copilot_conversations).
-- Privato per utente, leggibile solo finché si gestisce la sede, scritto solo da RPC.
begin;

create function pg_temp.conv_count() returns bigint language sql as $$
  select count(*) from public.ai_conversations
$$;
grant execute on function pg_temp.conv_count() to public;

do $$
declare
  c1 uuid;
  c3 uuid;
begin
  -- ---------------------------------------------------------------------------
  -- Aprire una conversazione: solo su una sede che gestisco.
  -- ---------------------------------------------------------------------------
  perform tests.login('Co');
  c1 := public.create_copilot_conversation(tests.id('V1'));
  perform tests.ok(c1 is not null, 'Co apre una conversazione su V1');
  perform tests.raises(format('select public.create_copilot_conversation(%L)', tests.id('V2')),
    'not_allowed', 'Co non gestisce V2');

  perform tests.login('Emp');
  perform tests.raises(format('select public.create_copilot_conversation(%L)', tests.id('V1')),
    'not_allowed', 'in W1 Emma è solo dipendente');
  c3 := public.create_copilot_conversation(tests.id('V3'));
  perform tests.ok(c3 is not null, 'in W2 Emma è titolare: apre su V3');

  perform tests.login('Str');
  perform tests.raises(format('select public.create_copilot_conversation(%L)', tests.id('V1')),
    'not_allowed', 'un estraneo non apre conversazioni');

  -- ---------------------------------------------------------------------------
  -- Messaggi: il titolo arriva dalla prima domanda.
  -- ---------------------------------------------------------------------------
  perform tests.login('Co');
  perform public.add_copilot_message(c1, 'user', E'  Chi lavora   sabato\nsera?  ');
  perform public.add_copilot_message(c1, 'assistant', 'Sabato sera lavorano Emma e Luca.');
  perform public.add_copilot_message(c1, 'assistant', '', 'error');
  perform tests.eq((select title from public.ai_conversations where id = c1), 'Chi lavora sabato sera?',
    'il titolo è la prima domanda, ripulita');
  perform tests.eq((select count(*) from public.ai_messages where conversation_id = c1), 3::bigint,
    'Co legge i suoi messaggi');

  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L)', c1, 'user', '   '),
    'ai_messages_user_not_empty', 'una domanda vuota non si salva');
  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L)', c1, 'system', 'x'),
    'ai_messages_role_check', 'esistono solo user e assistant');

  -- Scritture dirette: chiuse.
  perform tests.raises(format('insert into public.ai_messages (conversation_id, role, content) values (%L, %L, %L)',
    c1, 'assistant', 'falso'), 'permission denied', 'niente INSERT da REST');
  perform tests.raises(format('update public.ai_messages set content = %L where conversation_id = %L', 'x', c1),
    'permission denied', 'niente UPDATE da REST');
  perform tests.raises(format('delete from public.ai_conversations where id = %L', c1),
    'permission denied', 'niente DELETE da REST');

  -- ---------------------------------------------------------------------------
  -- Privacy: la conversazione è di chi l'ha aperta.
  -- ---------------------------------------------------------------------------
  perform tests.login('Ow');
  perform tests.eq(pg_temp.conv_count(), 0::bigint, 'la titolare non legge le chat di Co');
  perform tests.eq((select count(*) from public.ai_messages), 0::bigint, 'né i suoi messaggi');
  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L)', c1, 'user', 'ciao'),
    'not_allowed', 'né scrive nella sua conversazione');

  perform tests.login('Emp');
  perform tests.eq(pg_temp.conv_count(), 1::bigint, 'Emma vede solo la sua (V3)');

  -- ---------------------------------------------------------------------------
  -- Chi smette di gestire la sede perde lo storico.
  -- ---------------------------------------------------------------------------
  perform tests.logout();
  update public.workspace_members set authority = 'none', can_shifts = false, can_staff = false,
         can_hours = false, can_documents = false, can_venue = false
   where id = tests.id('M_Co');
  perform tests.login('Co');
  perform tests.eq(pg_temp.conv_count(), 0::bigint, 'senza ruolo Co non legge più la conversazione');
  perform tests.raises(format('select public.add_copilot_message(%L, %L, %L)', c1, 'user', 'ciao'),
    'not_allowed', 'e non ci scrive più');

  -- ---------------------------------------------------------------------------
  -- 90 giorni.
  -- ---------------------------------------------------------------------------
  perform tests.logout();
  update public.ai_messages set created_at = now() - interval '91 days' where conversation_id = c1;
  update public.ai_conversations set last_message_at = now() - interval '91 days' where id = c1;
  perform tests.eq(private.purge_copilot_messages(), 3, 'la pulizia toglie i 3 messaggi vecchi');
  perform tests.ok(not exists (select 1 from public.ai_conversations where id = c1), 'e la conversazione ferma');
  perform tests.ok(exists (select 1 from public.ai_conversations where id = c3), 'quella recente resta');
end $$;

rollback;
select 'copilot_conversations: ok' as result;
