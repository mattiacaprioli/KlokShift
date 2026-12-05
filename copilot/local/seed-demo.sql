-- Dati demo per provare il Copilot sullo stack locale (copilot/local).
--
-- Passa SOLO dalle RPC dell'app, impersonando l'utente come fa il banco di test:
-- gli stessi controlli di permessi, limiti e date della dashboard.
-- I dati vanno nell'azienda che l'utente gestisce già (la dashboard ne mostra una
-- sola per account): la sua prima sede fa da sede principale, si aggiunge «Centro».
-- Se non ha ancora un'azienda, lo script crea «Osteria del Porto» con la sede «Porto».
-- Poi: ruoli, 6 persone nel team, turni da oggi alla prossima settimana (quelli
-- della prossima in bozza), ore lavorate di questo mese e un'assenza.
--
-- Uso (dalla root del repo, stack locale acceso, utente già registrato):
--   docker exec -i supabase_db_klokshift-copilot-local psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -v email=tua@email.it < copilot/local/seed-demo.sql
--
-- Solo in locale: in produzione non c'è un utente postgres da cui impersonare.

\set QUIET on
select set_config('demo.email', :'email', false);
\set QUIET off

begin;

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.act_as_admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
grant execute on function pg_temp.act_as(uuid), pg_temp.act_as_admin() to public;

do $$
declare
  v_email text := current_setting('demo.email');
  v_user  uuid;
  v_legal text := private.current_legal_version();
  w uuid; porto uuid; centro uuid;
  r_sala uuid; r_cucina uuid; r_bar uuid; c_sala uuid; c_cucina uuid;
  giulia uuid; luca uuid; sara uuid; marco uuid; anna uuid; paolo uuid;   -- venue_member
  m_sara uuid;                                                             -- workspace_member
  r jsonb;
  today date := current_date;
  sat date := current_date + (6 - extract(isodow from current_date)::int);  -- sabato di questa settimana
  d date;
begin
  select id into v_user from auth.users where lower(email) = lower(v_email);
  if v_user is null then
    raise exception 'Nessun utente con email %: registrati prima dalla dashboard locale.', v_email;
  end if;

  -- Una versione precedente di questo script creava un'azienda a parte, che la
  -- dashboard non mostra: si archivia come fa l'app (deleted_at), niente DELETE.
  update public.workspaces set deleted_at = now()
   where created_by = v_user and name = 'Osteria del Porto' and deleted_at is null
     and exists (select 1 from public.workspaces o
                  where o.created_by = v_user and o.deleted_at is null and o.name <> 'Osteria del Porto');

  -- L'azienda che la dashboard mostra: la più vecchia che l'utente gestisce da titolare.
  select m.workspace_id into w
    from public.workspace_members m
    join public.workspaces ws on ws.id = m.workspace_id and ws.deleted_at is null
   where m.user_id = v_user and m.authority = 'owner' and m.status = 'active'
   order by ws.created_at
   limit 1;

  if w is null then
    -- Nessuna azienda: si crea (termini accettati nella stessa transazione, come il form).
    perform pg_temp.act_as(v_user);
    w := public.create_workspace('Osteria del Porto', v_legal);
  end if;

  -- Accesso gratuito locale con spazio per una sede in più (la prova ne permette meno).
  perform pg_temp.act_as_admin();
  perform public.grant_workspace_access(w, 'complimentary_lifetime', 'custom', 10, now(), null, 'Demo locale del Copilot');

  perform pg_temp.act_as(v_user);
  select v.id into porto from public.venues v where v.workspace_id = w and v.closed_at is null order by v.created_at limit 1;
  if porto is null then
    porto := public.create_venue(w, 'Porto', 'Calata Cattaneo 15', 'Genova');
  end if;
  if exists (select 1 from public.shifts where venue_id = porto and date = sat and title = 'Cena del sabato') then
    raise exception 'I dati demo ci sono già per %.', v_email;
  end if;
  centro := public.create_venue(w, 'Centro', 'Via San Lorenzo 8', 'Genova');

  insert into public.venue_roles (venue_id, name, sort_order) values (porto, 'Sala', 1)   returning id into r_sala;
  insert into public.venue_roles (venue_id, name, sort_order) values (porto, 'Cucina', 2) returning id into r_cucina;
  insert into public.venue_roles (venue_id, name, sort_order) values (porto, 'Bar', 3)    returning id into r_bar;
  insert into public.venue_roles (venue_id, name, sort_order) values (centro, 'Sala', 1)   returning id into c_sala;
  insert into public.venue_roles (venue_id, name, sort_order) values (centro, 'Cucina', 2) returning id into c_cucina;

  -- Team: persone senza account (nessun invito da accettare).
  r := public.add_member(w, '{"full_name":"Giulia Rossi"}', 'none', '{}', 'all', jsonb_build_array(jsonb_build_object('venue_id', porto, 'employment_type', 'fisso')));
  giulia := (r -> 'venue_member_ids' ->> 0)::uuid;
  r := public.add_member(w, '{"full_name":"Luca Bianchi"}', 'none', '{}', 'all', jsonb_build_array(jsonb_build_object('venue_id', porto, 'employment_type', 'fisso')));
  luca := (r -> 'venue_member_ids' ->> 0)::uuid;
  r := public.add_member(w, '{"full_name":"Sara Conti"}', 'none', '{}', 'all', jsonb_build_array(jsonb_build_object('venue_id', porto)));
  sara := (r -> 'venue_member_ids' ->> 0)::uuid;
  m_sara := (r ->> 'member_id')::uuid;
  r := public.add_member(w, '{"full_name":"Marco Gallo"}', 'none', '{}', 'all', jsonb_build_array(jsonb_build_object('venue_id', porto)));
  marco := (r -> 'venue_member_ids' ->> 0)::uuid;
  r := public.add_member(w, '{"full_name":"Anna Ferri"}', 'none', '{}', 'all', jsonb_build_array(jsonb_build_object('venue_id', centro, 'employment_type', 'fisso')));
  anna := (r -> 'venue_member_ids' ->> 0)::uuid;
  r := public.add_member(w, '{"full_name":"Paolo Neri"}', 'none', '{}', 'all', jsonb_build_array(jsonb_build_object('venue_id', centro)));
  paolo := (r -> 'venue_member_ids' ->> 0)::uuid;

  -- Ore lavorate di questo mese (dal giorno 1 a ieri): il passato si registra, non si pianifica.
  for d in select g::date from generate_series(greatest(date_trunc('month', today)::date, today - 6), today - 1, interval '1 day') g loop
    perform public.record_past_shift(porto, d, '18:30', '23:00', 0, 'Cena', null,
      jsonb_build_array(
        jsonb_build_object('venue_member_id', giulia, 'role_id', r_sala),
        jsonb_build_object('venue_member_id', luca, 'role_id', r_cucina),
        jsonb_build_object('venue_member_id', case when extract(dow from d)::int % 2 = 0 then sara else marco end, 'role_id', r_bar)));
    perform public.record_past_shift(centro, d, '12:00', '15:00', 0, 'Pranzo', null,
      jsonb_build_array(
        jsonb_build_object('venue_member_id', anna, 'role_id', c_sala),
        jsonb_build_object('venue_member_id', paolo, 'role_id', c_cucina)));
  end loop;

  -- Turni pubblicati: da oggi a sabato prossimo escluso.
  perform public.create_shifts(jsonb_build_array(
    jsonb_build_object('venue_id', porto, 'title', 'Cena del sabato', 'date', sat, 'start_time', '18:00', 'end_time', '23:30',
      'staff', jsonb_build_array(
        jsonb_build_object('venue_member_id', giulia, 'role_id', r_sala),
        jsonb_build_object('venue_member_id', marco, 'role_id', r_sala),
        jsonb_build_object('venue_member_id', luca, 'role_id', r_cucina),
        jsonb_build_object('venue_member_id', sara, 'role_id', r_bar))),
    jsonb_build_object('venue_id', porto, 'title', 'Pranzo della domenica', 'date', sat + 1, 'start_time', '11:30', 'end_time', '15:30',
      'staff', jsonb_build_array(
        jsonb_build_object('venue_member_id', giulia, 'role_id', r_sala),
        jsonb_build_object('venue_member_id', luca, 'role_id', r_cucina))),
    jsonb_build_object('venue_id', porto, 'title', 'Cena', 'dates', jsonb_build_array(sat + 3, sat + 4, sat + 5, sat + 6),
      'start_time', '18:30', 'end_time', '23:00',
      'staff', jsonb_build_array(
        jsonb_build_object('venue_member_id', marco, 'role_id', r_sala),
        jsonb_build_object('venue_member_id', luca, 'role_id', r_cucina))),
    jsonb_build_object('venue_id', centro, 'title', 'Pranzo', 'dates', jsonb_build_array(sat + 3, sat + 4, sat + 5, sat + 6),
      'start_time', '12:00', 'end_time', '15:00',
      'staff', jsonb_build_array(
        jsonb_build_object('venue_member_id', anna, 'role_id', c_sala),
        jsonb_build_object('venue_member_id', paolo, 'role_id', c_cucina)))
  ));

  -- Bozze del fine settimana dopo: ancora da pubblicare.
  perform public.create_shifts(jsonb_build_array(
    jsonb_build_object('venue_id', porto, 'title', 'Cena del sabato', 'date', sat + 7, 'start_time', '18:00', 'end_time', '23:30', 'draft', true,
      'staff', jsonb_build_array(
        jsonb_build_object('venue_member_id', giulia, 'role_id', r_sala),
        jsonb_build_object('venue_member_id', luca, 'role_id', r_cucina))),
    jsonb_build_object('venue_id', porto, 'title', 'Pranzo della domenica', 'date', sat + 8, 'start_time', '11:30', 'end_time', '15:30', 'draft', true,
      'staff', jsonb_build_array(jsonb_build_object('venue_member_id', marco, 'role_id', r_sala)))
  ));

  -- Sara in ferie da lunedì a mercoledì della prossima settimana.
  perform public.record_absence(m_sara, 'ferie', sat + 2, sat + 4);

  perform pg_temp.act_as_admin();
  raise notice 'Dati demo creati per % nella sua azienda: sede principale e sede Centro.', v_email;
end $$;

commit;
