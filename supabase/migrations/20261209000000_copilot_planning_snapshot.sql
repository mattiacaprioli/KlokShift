-- KlokShift Copilot, M3 passo 2: lo snapshot di pianificazione (docs/COPILOT.md §9).
--
-- Il validatore e il pianificatore sono funzioni TypeScript pure (packages/planner):
-- non leggono il database. Questa RPC fotografa in UNA lettura coerente tutto quello
-- che serve per una sede e una settimana. Permesso e perimetro si controllano qui,
-- in un punto solo.
--
-- Tempi: ogni turno ha `startsAt`/`endsAt` già calcolati (public.shift_ends_at),
-- così il TypeScript non ragiona mai sulla mezzanotte.
-- Privacy: delle assenze solo date, orari e stato, mai il tipo né la nota; il
-- contratto solo a chi ha il permesso «Team» (come member_hr); degli impegni in
-- altre sedi solo gli orari, mai il nome della sede.

-- La sede è chiusa in quella data? Riposo settimanale (`rest_days`) o chiusura,
-- anche quelle che si ripetono ogni anno (anche a cavallo di Capodanno).
-- Servirà anche all'approvazione (regola R4).
create function private.venue_closed_on(p_venue uuid, p_date date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
           select 1 from public.venues v
            where v.id = p_venue and extract(isodow from p_date)::smallint = any (v.rest_days))
      or exists (
           select 1 from public.venue_closures c
            where c.venue_id = p_venue and not c.repeat_yearly
              and p_date between c.start_date and c.end_date)
      or exists (
           select 1 from public.venue_closures c,
                  lateral (values (extract(year from p_date)::int), (extract(year from p_date)::int - 1)) y(year)
            where c.venue_id = p_venue and c.repeat_yearly
              and p_date between c.start_date + make_interval(years => y.year - extract(year from c.start_date)::int)
                             and c.end_date   + make_interval(years => y.year - extract(year from c.start_date)::int));
$$;
revoke all on function private.venue_closed_on(uuid, date) from public, anon, authenticated;

create function public.copilot_planning_snapshot(p_venue uuid, p_week_start date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_venue  public.venues;
  v_access jsonb;
  v_from   date := p_week_start;
  v_to     date := p_week_start + 6;
  v_staff  boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'week_start_not_monday' using errcode = '22023';
  end if;
  -- Chi prepara i turni: permesso «Turni» su quella sede (ambito compreso).
  if not private.can(p_venue, 'shifts') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_venue from public.venues where id = p_venue and closed_at is null;
  if v_venue.id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Un'azienda in sola lettura non prepara bozze (lettura: niente lock commerciale).
  v_access := private.workspace_access_at(v_venue.workspace_id, clock_timestamp());
  if v_access->>'state' <> 'migration_pending' and not (v_access->>'can_operate')::boolean then
    raise exception 'workspace_read_only' using errcode = '42501';
  end if;
  v_staff := private.can(p_venue, 'staff');

  return jsonb_build_object(
    'venue', jsonb_build_object(
      'id', v_venue.id,
      'workspaceId', v_venue.workspace_id,
      'name', v_venue.name,
      'rules', jsonb_build_object(
        'minRestMinutes', v_venue.min_rest_minutes,
        'maxDailyMinutes', v_venue.max_daily_minutes,
        'maxWeeklyMinutes', v_venue.max_weekly_minutes)),
    'week', jsonb_build_object('from', v_from, 'to', v_to),
    'closedDates', coalesce((
      select jsonb_agg(d::date order by d)
        from generate_series(v_from, v_to, interval '1 day') d
       where private.venue_closed_on(p_venue, d::date)), '[]'::jsonb),

    -- Chi lavora in questa sede: attivo nell'azienda e ancora nella sede.
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
               'venueMemberId', vm.id,
               'memberId', m.id,
               'name', m.display_name,
               'employmentType', vm.employment_type,
               'roleIds', coalesce((
                 select jsonb_agg(r.id order by r.sort_order, r.name)
                   from public.venue_member_roles vmr
                   join public.venue_roles r on r.id = vmr.role_id and r.archived_at is null
                  where vmr.venue_member_id = vm.id), '[]'::jsonb),
               'contract', case when v_staff then (
                 select jsonb_build_object('hours', hr.contract_hours, 'period', hr.contract_period)
                   from public.member_hr hr
                  where hr.member_id = m.id and hr.contract_hours is not null) end
             ) order by m.display_name, vm.id)
        from public.venue_members vm
        join public.workspace_members m on m.id = vm.member_id and m.status = 'active'
       where vm.venue_id = p_venue and vm.left_at is null), '[]'::jsonb),

    -- I turni da riempire: in bozza, aperti, di questa sede e settimana.
    'shifts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id,
               'title', s.title,
               'date', s.date,
               'startsAt', s.date + s.start_time,
               'endsAt', public.shift_ends_at(s.date, s.start_time, s.end_time),
               'positionsTotal', s.positions_total,
               'requirements', coalesce((
                 select jsonb_agg(jsonb_build_object('roleId', q.role_id, 'count', q.count) order by q.role_id)
                   from public.shift_role_requirements q where q.shift_id = s.id), '[]'::jsonb),
               'assignments', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'id', a.id, 'venueMemberId', a.venue_member_id, 'roleId', a.role_id, 'status', a.status)
                        order by a.created_at)
                   from public.shift_assignments a
                  where a.shift_id = s.id and a.status in ('assigned', 'confirmed')), '[]'::jsonb)
             ) order by s.date, s.start_time, s.id)
        from public.shifts s
       where s.venue_id = p_venue and s.date between v_from and v_to
         and s.published_at is null and s.status = 'open'), '[]'::jsonb),

    -- Ogni impegno di queste persone in TUTTE le sedi dell'azienda, dal giorno prima al
    -- giorno dopo la settimana: sovrapposizioni (R5), riposo dopo mezzanotte (R6), ore (R7).
    -- Bozze comprese. Della sede solo l'id: mai il nome di sedi fuori dall'ambito.
    'commitments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'memberId', vm.member_id,
               'shiftId', s.id,
               'venueId', s.venue_id,
               'startsAt', s.date + s.start_time,
               'endsAt', public.shift_ends_at(s.date, s.start_time, s.end_time),
               'draft', s.published_at is null
             ) order by s.date, s.start_time, s.id)
        from public.shift_assignments a
        join public.venue_members vm on vm.id = a.venue_member_id
        join public.shifts s on s.id = a.shift_id
       where vm.workspace_id = v_venue.workspace_id
         and vm.member_id in (select x.member_id from public.venue_members x
                               where x.venue_id = p_venue and x.left_at is null)
         and a.status in ('assigned', 'confirmed')
         and s.status <> 'cancelled'
         and s.date between v_from - 1 and v_to + 1), '[]'::jsonb),

    -- Assenze approvate (bloccano, R3) e in attesa (avviso, R11). Mai tipo né nota.
    'absences', coalesce((
      select jsonb_agg(jsonb_build_object(
               'memberId', sa.member_id,
               'startDate', sa.start_date,
               'endDate', sa.end_date,
               'startTime', sa.start_time,
               'endTime', sa.end_time,
               'status', sa.status
             ) order by sa.start_date, sa.id)
        from public.staff_absences sa
       where sa.member_id in (select x.member_id from public.venue_members x
                               where x.venue_id = p_venue and x.left_at is null)
         and sa.status in ('approved', 'pending')
         and sa.start_date <= v_to + 1 and sa.end_date >= v_from - 1), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.copilot_planning_snapshot(uuid, date) from public, anon;
grant execute on function public.copilot_planning_snapshot(uuid, date) to authenticated;
