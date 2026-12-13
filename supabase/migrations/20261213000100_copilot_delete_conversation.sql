-- KlokShift Copilot: il manager elimina una SUA conversazione (domande e risposte).
--
-- Sono dati suoi: si possono eliminare anche se l'azienda è in sola lettura o se non
-- gestisce più la sede (GDPR, diritto alla cancellazione). Le bozze nate dalla chat
-- restano: perdono solo il legame con la conversazione (on delete set null).

create function public.delete_copilot_conversation(p_conversation uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  delete from public.ai_conversations
   where id = p_conversation and user_id = (select auth.uid());
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.delete_copilot_conversation(uuid) from public, anon;
grant execute on function public.delete_copilot_conversation(uuid) to authenticated;
