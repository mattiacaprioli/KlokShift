-- Regole di pianificazione della sede (docs/COPILOT.md §3, US-11).
--
-- Colonne di `venues`, come la pausa e i giorni di riposo: sono regole della sede,
-- utili anche senza Copilot (es. un avviso quando si crea un turno a mano). Le usa
-- il validatore del Copilot (R6, R7).
-- 0 = nessun vincolo: un'azienda che non le imposta non si ritrova regole inventate.
-- Si cambiano solo con la RPC: le colonne nuove non hanno GRANT di UPDATE
-- (rls/050_surface.sql elenca le colonne scrivibili da REST).

alter table public.venues
  add column min_rest_minutes integer not null default 0
    check (min_rest_minutes between 0 and 1440),
  add column max_daily_minutes integer not null default 0
    check (max_daily_minutes between 0 and 1440),
  add column max_weekly_minutes integer not null default 0
    check (max_weekly_minutes between 0 and 10080),
  -- Con entrambi i limiti impostati, quello del giorno non supera quello della settimana.
  add constraint venues_daily_within_weekly
    check (max_daily_minutes = 0 or max_weekly_minutes = 0 or max_daily_minutes <= max_weekly_minutes);

comment on column public.venues.min_rest_minutes is 'Riposo minimo tra due turni della stessa persona, in minuti (0 = nessun vincolo).';
comment on column public.venues.max_daily_minutes is 'Ore massime al giorno per persona, in minuti (0 = nessun vincolo).';
comment on column public.venues.max_weekly_minutes is 'Ore massime alla settimana per persona, in minuti (0 = nessun vincolo).';

-- Chi gestisce la sede («Sede») imposta le regole, come le altre impostazioni della sede.
create function public.set_venue_scheduling_rules(
  p_venue uuid, p_min_rest_minutes integer, p_max_daily_minutes integer, p_max_weekly_minutes integer)
returns public.venues language plpgsql security definer set search_path = '' as $$
declare v_row public.venues;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  perform private.assert_workspace_operational(private.venue_workspace(p_venue));
  if not private.can(p_venue, 'venue') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_min_rest_minutes is null or p_max_daily_minutes is null or p_max_weekly_minutes is null
     or p_min_rest_minutes not between 0 and 1440
     or p_max_daily_minutes not between 0 and 1440
     or p_max_weekly_minutes not between 0 and 10080
     or (p_max_daily_minutes > 0 and p_max_weekly_minutes > 0 and p_max_daily_minutes > p_max_weekly_minutes) then
    raise exception 'scheduling_rules_invalid' using errcode = '22023';
  end if;

  update public.venues
     set min_rest_minutes = p_min_rest_minutes,
         max_daily_minutes = p_max_daily_minutes,
         max_weekly_minutes = p_max_weekly_minutes
   where id = p_venue
  returning * into v_row;
  if v_row.id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return v_row;
end;
$$;

revoke execute on function public.set_venue_scheduling_rules(uuid, integer, integer, integer) from public, anon;
grant execute on function public.set_venue_scheduling_rules(uuid, integer, integer, integer) to authenticated;
