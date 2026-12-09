-- KlokShift Copilot: le bozze non si accumulano per sempre.
--
-- Ogni notte:
-- 1. una bozza ancora «da decidere» di una settimana già iniziata diventa «scaduta»
--    (prima restava viva finché qualcuno provava ad approvarla);
-- 2. le bozze sostituite e scadute si cancellano dopo 30 giorni: non servono a nessuno;
-- 3. quelle approvate (anche in parte) e rifiutate restano 12 mesi: dicono chi ha deciso
--    cosa e quando. Le assegnazioni e i turni scritti restano: sono dati dei turni, non della bozza.
-- Con la routine settimanale (M4) nasce una bozza a settimana per sede: senza pulizia
-- la tabella crescerebbe senza fine.

create function private.purge_copilot_proposals()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_deleted integer;
  v_old     integer;
begin
  update public.ai_proposals
     set status = 'expired', decided_at = now()
   where status = 'pending' and week_start <= public.local_now()::date;

  delete from public.ai_proposals
   where status in ('superseded', 'expired')
     and coalesce(decided_at, created_at) < now() - interval '30 days';
  get diagnostics v_deleted = row_count;

  delete from public.ai_proposals
   where status in ('approved', 'partially_approved', 'rejected')
     and coalesce(decided_at, created_at) < now() - interval '12 months';
  get diagnostics v_old = row_count;

  return v_deleted + v_old;
end;
$$;
revoke all on function private.purge_copilot_proposals() from public, anon, authenticated;

-- L'elenco della dashboard scorre tutte le sedi dalla più recente, a pagine (keyset).
create index ai_proposals_recent on public.ai_proposals (created_at desc, id desc);

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('copilot-proposals-purge', '50 3 * * *', 'select private.purge_copilot_proposals()');
exception when others then
  raise notice 'pg_cron non disponibile: pulizia delle bozze del Copilot non programmata (%).', sqlerrm;
end $$;
