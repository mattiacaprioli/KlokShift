-- Guardia generica: un ruolo Postgres nuovo nasce SENZA permessi su tabelle e
-- funzioni di `public` e `private`. Se una migration concede qualcosa a PUBLIC,
-- qui il conteggio smette di essere zero. (Nato per il ruolo `copilot_worker`
-- della routine del giovedì, ADR-0003; la routine è stata scartata, ADR-0012.)
--
-- In produzione (verificato il 5/12/2026, sola lettura): nessuna delle 169
-- funzioni di `public` è eseguibile da PUBLIC, nessuna tabella dà permessi a
-- PUBLIC, `private` è chiuso. Se una migration futura concede qualcosa a
-- PUBLIC, qui il conteggio smette di essere zero.
begin;

-- Il ruolo vive solo dentro questa transazione.
create role t_new_role login noinherit;

do $$
begin
  perform tests.eq(
    (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'private') and c.relkind in ('r', 'v', 'm', 'p')
        and (has_table_privilege('t_new_role', c.oid, 'SELECT')
          or has_table_privilege('t_new_role', c.oid, 'INSERT')
          or has_table_privilege('t_new_role', c.oid, 'UPDATE')
          or has_table_privilege('t_new_role', c.oid, 'DELETE'))),
    0::bigint, 'un ruolo nuovo non legge né scrive nessuna tabella di public o private');

  perform tests.eq(
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private')
        and has_function_privilege('t_new_role', p.oid, 'EXECUTE')),
    0::bigint, 'un ruolo nuovo non esegue nessuna funzione di public o private');

  perform tests.ok(not has_schema_privilege('t_new_role', 'private', 'USAGE'),
    'lo schema private resta chiuso');
end $$;

rollback;
select 'new_role_no_grants: ok' as result;
