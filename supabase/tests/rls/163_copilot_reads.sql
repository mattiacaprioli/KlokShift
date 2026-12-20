-- KlokShift Copilot (docs/COPILOT.md): le letture su cui si appoggia il server MCP.
-- Il Copilot legge con il token dell'utente: qui si verifica che il database dia a
-- ciascuno solo quello che gli spetta, e perché il Copilot limita comunque tutto
-- alle sedi che l'utente GESTISCE (copilot/packages/db/src/context.ts).
begin;

create function pg_temp.ctx_venue(p_venue text) returns jsonb language sql as $$
  select v from jsonb_array_elements(public.get_my_context() -> 'memberships') m,
                jsonb_array_elements(m -> 'venues') v
   where v ->> 'id' = tests.id(p_venue)::text
$$;
grant execute on function pg_temp.ctx_venue(text) to public;

do $$
declare
  d1 date := public.local_now()::date + 10;
  d2 date := public.local_now()::date + 12;
begin
  -- Un'assenza di Emma (dipendente di V1), registrata dalla titolare.
  perform tests.login('Ow');
  perform public.record_absence(tests.id('M_Emp'), 'ferie', d1, d2);

  -- ---------------------------------------------------------------------------
  -- Il perimetro (list_venues): get_my_context dice quali sedi gestisco e con cosa.
  -- ---------------------------------------------------------------------------
  perform tests.login('Co');
  perform tests.ok(pg_temp.ctx_venue('V1') -> 'perms' ? 'shifts', 'Co gestisce i turni di V1');
  perform tests.ok(pg_temp.ctx_venue('V2') is null, 'Co ha ambito solo V1: V2 non è nel suo perimetro');
  perform tests.ok(not (pg_temp.ctx_venue('V1') -> 'perms' ? 'staff'), 'Co non ha «Team» su V1');

  perform tests.login('Emp');
  perform tests.eq(
    (select m ->> 'authority' from jsonb_array_elements(public.get_my_context() -> 'memberships') m
      where m ->> 'workspace_id' = tests.id('W1')::text),
    'none', 'in W1 Emma è solo dipendente: il Copilot non deve trattare V1 come sede gestita');
  perform tests.ok(pg_temp.ctx_venue('V3') -> 'perms' ? 'shifts', 'in W2 Emma è titolare: V3 è nel suo perimetro');

  perform tests.login('Str');
  perform tests.eq(jsonb_array_length(public.get_my_context() -> 'memberships'), 0, 'un estraneo non gestisce nulla');

  -- ---------------------------------------------------------------------------
  -- Assenze (list_absences): chi fa solo i turni le vede dalla RPC del planning,
  -- non dalla tabella, e senza il tipo.
  -- ---------------------------------------------------------------------------
  perform tests.login('Co');
  perform tests.eq((select count(*) from public.staff_absences), 0::bigint, 'Co (senza «Team») non legge staff_absences');
  perform tests.eq(
    (select count(*) from public.get_absence_availability(d1, d2) where member_id = tests.id('M_Emp')),
    1::bigint, 'ma vede che Emma è assente, dalla RPC del planning');
  perform tests.ok(
    not exists (select 1 from information_schema.routines r
                  join information_schema.parameters p on p.specific_name = r.specific_name
                 where r.routine_schema = 'public' and r.routine_name = 'get_absence_availability'
                   and p.parameter_mode = 'OUT' and p.parameter_name = 'kind'),
    'la RPC del planning non restituisce il tipo di assenza');

  perform tests.login('Str');
  perform tests.eq((select count(*) from public.get_absence_availability(d1, d2)), 0::bigint, 'un estraneo non vede assenze');

  -- ---------------------------------------------------------------------------
  -- Team e contratti (list_staff): le ore da contratto sono dati di «Team».
  -- ---------------------------------------------------------------------------
  perform tests.login('Co');
  perform tests.eq((select count(*) from public.member_hr where member_id = tests.id('M_Emp')), 0::bigint,
    'Co (senza «Team») non legge il contratto di Emma');

  perform tests.login('Str');
  perform tests.eq((select count(*) from public.venue_members where venue_id = tests.id('V1')), 0::bigint,
    'un estraneo non vede il team di V1');

  -- ---------------------------------------------------------------------------
  -- Ore (get_worked_hours): la RPC della schermata Ore filtra per «Ore» da sé.
  -- ---------------------------------------------------------------------------
  perform tests.login('Co');
  perform tests.eq((select count(*) from public.get_workspace_hours_summary(tests.id('W1'), public.local_now()::date - 60, public.local_now()::date + 1)),
    0::bigint, 'Co (senza «Ore») non riceve ore');

  perform tests.login('Str');
  perform tests.eq((select count(*) from public.get_workspace_hours_summary(tests.id('W1'), public.local_now()::date - 60, public.local_now()::date + 1)),
    0::bigint, 'un estraneo non riceve ore di W1');

  perform tests.logout();
end $$;

rollback;
select 'copilot_reads: ok' as result;
