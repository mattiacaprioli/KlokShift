-- KlokShift Copilot, ADR-0003 (copilot/docs/adr/0003-identita-della-routine.md):
-- la routine del giovedì usa il ruolo Postgres `copilot_worker`. Il ruolo vale
-- solo se nasce SENZA permessi: potrà fare unicamente ciò che gli si concede in
-- modo esplicito (in M4: tre funzioni). Questo test lo garantisce sul banco.
--
-- In produzione (verificato il 5/12/2026, sola lettura): nessuna delle 169
-- funzioni di `public` è eseguibile da PUBLIC, nessuna tabella dà permessi a
-- PUBLIC, `private` è chiuso. Se una migration futura concede qualcosa a
-- PUBLIC, qui il conteggio smette di essere zero.
begin;

-- Il ruolo vive solo dentro questa transazione. In produzione nascerà con una
-- migration, senza password: la password si imposta a parte e sta in Secrets Manager.
create role copilot_worker login noinherit;

do $$
begin
  perform tests.eq(
    (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'private') and c.relkind in ('r', 'v', 'm', 'p')
        and (has_table_privilege('copilot_worker', c.oid, 'SELECT')
          or has_table_privilege('copilot_worker', c.oid, 'INSERT')
          or has_table_privilege('copilot_worker', c.oid, 'UPDATE')
          or has_table_privilege('copilot_worker', c.oid, 'DELETE'))),
    0::bigint, 'un ruolo nuovo non legge né scrive nessuna tabella di public o private');

  perform tests.eq(
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private')
        and has_function_privilege('copilot_worker', p.oid, 'EXECUTE')),
    0::bigint, 'un ruolo nuovo non esegue nessuna funzione di public o private');

  perform tests.ok(not has_schema_privilege('copilot_worker', 'private', 'USAGE'),
    'lo schema private resta chiuso');
end $$;

rollback;
select 'copilot_worker_role: ok' as result;
