-- Approvazione di una bozza del Copilot sotto concorrenza (ADR-0005, «Come lo verifichiamo»).
-- Come in 100_publish_shifts.sql: dblink apre due vere sessioni e un trigger test-only
-- ferma la prima a metà (mentre scrive l'assegnazione, con il lock della bozza preso);
-- la seconda deve mettersi in attesa di un lock, poi il cancello si apre.
--   approve_approve  due manager approvano la stessa bozza: una riesce, l'altra
--                    riceve proposal_not_pending; un'assegnazione sola;
--   approve_reject   uno approva mentre l'altro rifiuta: vince chi è arrivato
--                    prima, l'altro riceve proposal_not_pending.
-- Da `pending` si esce una volta sola: lo garantisce il lock della riga della bozza.
\set ON_ERROR_STOP on

drop extension if exists dblink cascade;
create extension dblink with schema tests;
set search_path = tests, public, pg_catalog;

drop table if exists tests.c110_ids;
create table tests.c110_ids (name text primary key, id uuid not null);
drop table if exists tests.c110_workers;
create table tests.c110_workers (connection text primary key, pid integer not null);
drop table if exists tests.c110_result;
create table tests.c110_result (scenario text not null, ok boolean not null, error text);

create or replace function tests.c110_id(p_name text) returns uuid
language sql stable as $$ select id from tests.c110_ids where name = p_name $$;

create or replace function tests.c110_barrier()
returns trigger language plpgsql as $$
begin
  perform pg_advisory_lock(202612090110);
  perform pg_advisory_unlock(202612090110);
  return new;
end;
$$;

drop trigger if exists c110_barrier_assignment on public.shift_assignments;
create trigger c110_barrier_assignment
  before insert on public.shift_assignments
  for each row execute function tests.c110_barrier();

-- Una bozza di turno lontana nel futuro e una bozza del Copilot che ci mette Emma.
-- Committate prima dello scenario.
create or replace function tests.c110_prepare(p_day integer)
returns void language plpgsql as $$
declare
  v_vm    uuid;
  v_date  date := current_date + p_day;
  v_week  date := v_date - (extract(isodow from v_date)::int - 1);
  v_ids   uuid[];
  v_prop  uuid;
begin
  select id into v_vm from public.venue_members
   where member_id = tests.id('M_Emp') and venue_id = tests.id('V1');
  perform tests.login('Ow');
  v_ids := public.create_shifts(jsonb_build_array(jsonb_build_object(
    'venue_id', tests.id('V1'), 'title', 'C110 bozza', 'draft', true,
    'date', v_date::text, 'start_time', '09:00', 'end_time', '13:00', 'staff', '[]'::jsonb)));
  perform tests.login('Co');
  v_prop := public.create_copilot_proposal(tests.id('V1'), v_week, jsonb_build_object(
    'uncovered', '[]'::jsonb,
    'assignments', jsonb_build_array(jsonb_build_object(
      'shiftId', v_ids[1], 'venueMemberId', v_vm, 'roleId', null, 'reason', 'Emma', 'warnings', '[]'::jsonb))));
  perform tests.logout();
  execute 'reset role';
  delete from tests.c110_ids;
  insert into tests.c110_ids values ('S', v_ids[1]), ('P', v_prop);
end;
$$;

create or replace function tests.c110_approve(p_actor text, p_proposal uuid) returns text
language plpgsql as $$
declare r jsonb;
begin
  perform tests.login(p_actor);
  r := public.apply_copilot_proposal(p_proposal);
  perform tests.logout();
  execute 'reset role';
  return r::text;
exception when others then
  perform tests.logout();
  execute 'reset role';
  raise;
end;
$$;

create or replace function tests.c110_reject(p_actor text, p_proposal uuid) returns text
language plpgsql as $$
begin
  perform tests.login(p_actor);
  perform public.reject_copilot_proposal(p_proposal, 'no');
  perform tests.logout();
  execute 'reset role';
  return 'rejected';
exception when others then
  perform tests.logout();
  execute 'reset role';
  raise;
end;
$$;

create or replace function tests.c110_connect(p_name text)
returns void language plpgsql as $$
declare v_pid integer;
begin
  perform dblink_connect_u(p_name, 'dbname=postgres user=postgres');
  perform dblink_exec(p_name, format('set application_name = %L', p_name));
  perform dblink_exec(p_name, 'set statement_timeout = ''20s''');
  select pid into v_pid from dblink(p_name, 'select pg_backend_pid()') as t(pid integer);
  insert into tests.c110_workers (connection, pid) values (p_name, v_pid)
  on conflict (connection) do update set pid = excluded.pid;
end;
$$;

create or replace function tests.c110_disconnect(p_name text)
returns void language plpgsql as $$
begin
  if p_name = any(coalesce(dblink_get_connections(), '{}'::text[])) then
    perform dblink_disconnect(p_name);
  end if;
exception when others then
  null;
end;
$$;

create or replace function tests.c110_collect(p_name text, out value text, out error text)
returns record language plpgsql as $$
begin
  select r.value into value from dblink_get_result(p_name, false) as r(value text);
  error := dblink_error_message(p_name);
  perform * from dblink_get_result(p_name, false) as r(value text);
end;
$$;

create or replace function tests.c110_wait_workers(p_connections text[], p_expected integer)
returns void language plpgsql as $$
begin
  for v_attempt in 1..500 loop
    perform pg_stat_clear_snapshot();
    if (
      select count(*) from pg_stat_activity a
      join tests.c110_workers w on w.pid = a.pid
       where w.connection = any(p_connections) and a.wait_event_type = 'Lock'
    ) = p_expected then
      return;
    end if;
    perform pg_sleep(0.01);
  end loop;
  raise exception 'C110: timeout aspettando % worker bloccati (%)', p_expected, p_connections;
end;
$$;

-- Lancia A, aspetta che sia fermo al cancello, lancia B, aspetta che aspetti,
-- apre il cancello e raccoglie A poi B.
create or replace function tests.c110_race(p_a_sql text, p_b_sql text,
  out a_value text, out a_error text, out b_value text, out b_error text)
returns record language plpgsql as $$
begin
  perform pg_advisory_lock(202612090110);
  perform tests.c110_connect('c110_a');
  perform tests.c110_connect('c110_b');
  perform dblink_send_query('c110_a', p_a_sql);
  perform tests.c110_wait_workers(array['c110_a'], 1);
  perform dblink_send_query('c110_b', p_b_sql);
  perform tests.c110_wait_workers(array['c110_a', 'c110_b'], 2);
  perform pg_advisory_unlock(202612090110);
  select value, error into a_value, a_error from tests.c110_collect('c110_a');
  select value, error into b_value, b_error from tests.c110_collect('c110_b');
  perform tests.c110_disconnect('c110_a');
  perform tests.c110_disconnect('c110_b');
end;
$$;

create or replace function tests.c110_run(p_scenario text)
returns void language plpgsql as $$
declare
  v_s uuid := tests.c110_id('S');
  v_p uuid := tests.c110_id('P');
  x record;
  v_error text;
begin
  begin
    if p_scenario = 'approve_approve' then
      select * into x from tests.c110_race(
        format('select tests.c110_approve(%L, %L)', 'Co', v_p),
        format('select tests.c110_approve(%L, %L)', 'Ow', v_p));
      perform tests.ok(x.a_error = 'OK', format('la prima approvazione riesce (A=%s)', x.a_error));
      perform tests.ok(x.b_error like '%proposal_not_pending%',
        format('la seconda riceve proposal_not_pending (B=%s)', x.b_error));
      perform tests.eq((select status from public.ai_proposals where id = v_p), 'approved', 'la bozza è approvata');
      perform tests.eq((select decided_by from public.ai_proposals where id = v_p), tests.id('Co'), 'da chi è arrivato prima');
    end if;

    if p_scenario = 'approve_reject' then
      select * into x from tests.c110_race(
        format('select tests.c110_approve(%L, %L)', 'Co', v_p),
        format('select tests.c110_reject(%L, %L)', 'Ow', v_p));
      perform tests.ok(x.a_error = 'OK', format('l''approvazione riesce (A=%s)', x.a_error));
      perform tests.ok(x.b_error like '%proposal_not_pending%',
        format('il rifiuto arriva tardi: proposal_not_pending (B=%s)', x.b_error));
      perform tests.eq((select status from public.ai_proposals where id = v_p), 'approved', 'resta approvata');
    end if;

    perform tests.eq((select count(*) from public.shift_assignments where shift_id = v_s), 1::bigint,
      'Emma è nel turno una volta sola');
  exception when others then
    v_error := sqlerrm;
  end;

  perform pg_advisory_unlock_all();
  perform tests.c110_disconnect('c110_a');
  perform tests.c110_disconnect('c110_b');
  insert into tests.c110_result values (p_scenario, v_error is null, v_error);
end;
$$;

select tests.c110_prepare(430);
select tests.c110_run('approve_approve');
\connect postgres
set search_path = tests, public, pg_catalog;
select tests.c110_prepare(440);
select tests.c110_run('approve_reject');

-- Pulizia: bozze, turni e assegnazioni dei due scenari, poi gli strumenti di test.
drop trigger if exists c110_barrier_assignment on public.shift_assignments;
delete from public.ai_proposals where venue_id = tests.id('V1') and week_start >= current_date + 420;
delete from public.notifications
 where related_id in (select id from public.shifts where title = 'C110 bozza' and date >= current_date + 420);
delete from public.shift_assignments
 where shift_id in (select id from public.shifts where title = 'C110 bozza' and date >= current_date + 420);
delete from public.shifts where title = 'C110 bozza' and date >= current_date + 420;

drop function if exists tests.c110_barrier() cascade;
drop function if exists tests.c110_prepare(integer);
drop function if exists tests.c110_approve(text, uuid);
drop function if exists tests.c110_reject(text, uuid);
drop function if exists tests.c110_connect(text);
drop function if exists tests.c110_disconnect(text);
drop function if exists tests.c110_collect(text);
drop function if exists tests.c110_wait_workers(text[], integer);
drop function if exists tests.c110_race(text, text);
drop function if exists tests.c110_run(text);
drop function if exists tests.c110_id(text);
drop extension dblink cascade;

do $$
declare
  v_scenario text;
  v_error text;
begin
  select scenario, error into v_scenario, v_error
    from tests.c110_result where not ok order by scenario limit 1;
  if v_error is not null then
    raise exception 'FAIL: C110 concorrenza approvazione Copilot (%) — %', v_scenario, v_error;
  end if;
  perform tests.eq((select count(*) from tests.c110_result), 2::bigint,
    'sono stati eseguiti tutti e due gli scenari concorrenti');
end;
$$;
drop table tests.c110_ids;
drop table tests.c110_workers;
drop table tests.c110_result;
select 'copilot approve concurrency: ok' as result;
