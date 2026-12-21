-- KlokShift Copilot, M3 passo 5b: approvare una bozza (ricontrollo, tutto o niente).
begin;

-- Approva e restituisce { message, detail } dell'errore, o null se è andata.
-- Il blocco con eccezione è un sotto-transazione: se fallisce non resta scritto niente.
create function pg_temp.try_apply(p_proposal uuid, p_indexes integer[] default null) returns jsonb language plpgsql as $$
declare v_msg text; v_detail text;
begin
  perform public.apply_copilot_proposal(p_proposal, p_indexes);
  return null;
exception when others then
  get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
  return jsonb_build_object('message', v_msg, 'detail', nullif(v_detail, '')::jsonb);
end $$;
grant execute on function pg_temp.try_apply(uuid, integer[]) to public;

create function pg_temp.assigned(p_shift uuid) returns bigint language sql as $$
  select count(*) from public.shift_assignments where shift_id = p_shift
$$;
grant execute on function pg_temp.assigned(uuid) to public;

do $$
declare
  wk      date := public.local_now()::date + (8 - extract(isodow from public.local_now()::date)::int);  -- lunedì prossimo
  emp_v1  uuid;
  ow_v1   uuid;
  mar     uuid;
  mer     uuid;
  payload jsonb;
  p       uuid;
  res     jsonb;
begin
  select id into emp_v1 from public.venue_members where member_id = tests.id('M_Emp') and venue_id = tests.id('V1');
  select id into ow_v1 from public.venue_members where member_id = tests.id('M_Ow') and venue_id = tests.id('V1');
  perform tests.login('Ow');
  perform public.create_shifts(jsonb_build_array(
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Mar', 'date', wk + 1, 'start_time', '18:00', 'end_time', '23:00', 'draft', true, 'staff', '[]'::jsonb),
    jsonb_build_object('venue_id', tests.id('V1'), 'title', 'Mer', 'date', wk + 2, 'start_time', '18:00', 'end_time', '23:00', 'draft', true, 'staff', '[]'::jsonb)));
  select id into mar from public.shifts where title = 'Mar';
  select id into mer from public.shifts where title = 'Mer';
  payload := jsonb_build_object('uncovered', '[]'::jsonb, 'assignments', jsonb_build_array(
    jsonb_build_object('shiftId', mar, 'venueMemberId', emp_v1, 'roleId', null, 'reason', 'Emma', 'warnings', '[]'::jsonb),
    jsonb_build_object('shiftId', mer, 'venueMemberId', emp_v1, 'roleId', null, 'reason', 'Emma', 'warnings', '[]'::jsonb)));

  -- ---------------------------------------------------------------------------
  -- Tutta: scrive le assegnazioni e chiude la bozza.
  -- ---------------------------------------------------------------------------
  perform tests.login('Co');
  p := public.create_copilot_proposal(tests.id('V1'), wk, payload);
  perform tests.login('Co2');
  perform tests.raises(format('select public.apply_copilot_proposal(%L)', p), 'not_allowed', 'chi ha solo «Ore» non approva');
  perform tests.login('Co');
  res := public.apply_copilot_proposal(p);
  perform tests.eq(res ->> 'status', 'approved', 'approvata tutta');
  perform tests.eq(jsonb_array_length(res -> 'applied'), 2, 'due assegnazioni scritte');
  perform tests.eq(pg_temp.assigned(mar) + pg_temp.assigned(mer), 2::bigint, 'Emma è nei due turni');
  perform tests.ok((select decided_by = tests.id('Co') and applied is not null from public.ai_proposals where id = p), 'si sa chi, quando e cosa');
  perform tests.eq(pg_temp.try_apply(p) ->> 'message', 'proposal_not_pending', 'non si approva due volte');

  -- ---------------------------------------------------------------------------
  -- In parte: solo la prima.
  -- ---------------------------------------------------------------------------
  perform tests.logout();
  delete from public.shift_assignments where shift_id in (mar, mer);
  perform tests.login('Co');
  p := public.create_copilot_proposal(tests.id('V1'), wk, payload);
  perform tests.eq(pg_temp.try_apply(p, array[5]) ->> 'message', 'proposal_invalid', 'una posizione che non esiste');
  res := public.apply_copilot_proposal(p, array[0]);
  perform tests.eq(res ->> 'status', 'partially_approved', 'approvata in parte');
  perform tests.eq(pg_temp.assigned(mar), 1::bigint, 'martedì scritto');
  perform tests.eq(pg_temp.assigned(mer), 0::bigint, 'mercoledì no');

  -- ---------------------------------------------------------------------------
  -- Conflitti nati dopo la bozza: niente scritto, la bozza resta viva, elenco dei conflitti.
  -- ---------------------------------------------------------------------------
  perform tests.logout();
  delete from public.shift_assignments where shift_id in (mar, mer);
  perform tests.login('Co');
  p := public.create_copilot_proposal(tests.id('V1'), wk, payload);
  -- Intanto: Emma prende le ferie mercoledì; la sede chiude martedì.
  perform tests.login('Ow');
  perform public.record_absence(tests.id('M_Emp'), 'ferie', wk + 2, wk + 2);
  perform public.save_venue_closure(tests.id('V1'), wk + 1, wk + 1, 'Lavori');
  perform tests.login('Co');
  res := pg_temp.try_apply(p);
  perform tests.eq(res ->> 'message', 'proposal_conflicts', 'conflitti');
  perform tests.eq((select string_agg(c ->> 'rule', ',' order by c ->> 'rule') from jsonb_array_elements(res -> 'detail') c),
    'R3,R4', 'sede chiusa martedì (R4), Emma assente mercoledì (R3)');
  perform tests.ok(not (res -> 'detail')::text ilike '%ferie%', 'mai il tipo di assenza');
  perform tests.eq(pg_temp.assigned(mar) + pg_temp.assigned(mer), 0::bigint, 'nessuna scrittura');
  perform tests.eq((select status from public.ai_proposals where id = p), 'pending', 'la bozza resta viva');

  -- ---------------------------------------------------------------------------
  -- Posti già coperti a mano nel frattempo (R8) e regole della sede (R7).
  -- ---------------------------------------------------------------------------
  perform tests.logout();
  delete from public.venue_closures where venue_id = tests.id('V1');
  delete from public.staff_absences where member_id = tests.id('M_Emp');
  update public.shifts set positions_total = 1 where id in (mar, mer);
  insert into public.shift_assignments (shift_id, venue_id, venue_member_id) values (mar, tests.id('V1'), ow_v1);
  perform tests.login('Ow');
  perform public.set_venue_scheduling_rules(tests.id('V1'), 0, 4 * 60, 0);  -- massimo 4 h al giorno
  perform tests.login('Co');
  res := pg_temp.try_apply(p);
  perform tests.eq((select string_agg(c ->> 'rule', ',' order by c ->> 'rule') from jsonb_array_elements(res -> 'detail') c),
    'R7,R7,R8', 'martedì pieno (R8); 5 h oltre le 4 h del giorno, martedì e mercoledì (R7)');

  -- ---------------------------------------------------------------------------
  -- Settimana finita: scade (a settimana in corso si approva ancora: test 178).
  -- ---------------------------------------------------------------------------
  perform tests.logout();
  update public.ai_proposals set week_start = public.local_now()::date - (extract(isodow from public.local_now()::date)::int - 1) - 7 where id = p;
  perform tests.login('Co');
  res := public.apply_copilot_proposal(p);
  perform tests.eq(res ->> 'status', 'expired', 'una bozza della settimana scorsa è scaduta');
  perform tests.eq((select status from public.ai_proposals where id = p), 'expired', 'e resta scaduta');
  perform tests.logout();
end $$;

rollback;
select 'copilot_proposal_apply: ok' as result;
