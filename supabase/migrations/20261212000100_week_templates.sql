-- KlokShift Copilot, M4 passo 2: i modelli di settimana.
--
-- Un modello di turno dice orari e ruoli, non i giorni. Un modello di SETTIMANA è una
-- settimana riuscita salvata con un nome («Settimana normale», «Estate»): i suoi turni
-- con il giorno della settimana, gli orari e i posti per ruolo. Niente persone: chi
-- lavora lo sceglie ogni volta il pianificatore, con le regole e le assenze di quel momento.
-- Il Copilot lo usa su richiesta («prepara la prossima settimana con il modello Estate»).
--
-- shifts: [{ weekday 1–7, title, startTime, endTime, breakMinutes, requireConfirmation,
--            roleTargets: [{ roleId, count }], positionsTotal }]

create table public.week_templates (
  id         uuid primary key default gen_random_uuid(),
  venue_id   uuid not null references public.venues (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  shifts     jsonb not null check (jsonb_typeof(shifts) = 'array' and jsonb_array_length(shifts) between 1 and 200),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Un nome per sede, senza distinguere maiuscole e spazi: risalvare «estate» aggiorna «Estate».
create unique index week_templates_venue_name_key on public.week_templates (venue_id, lower(btrim(name)));

alter table public.week_templates enable row level security;
grant select on public.week_templates to authenticated;

create policy "week_templates: shift managers read" on public.week_templates
  for select to authenticated
  using (venue_id in (select private.venues_where('shifts')));

create policy "commercial archive read" on public.week_templates as restrictive
  for select to authenticated
  using (venue_id in (select private.commercial_readable_venue_ids()));

-- Salva la settimana che parte da p_week_start (un lunedì) come modello. La costruisce il
-- database dai turni veri della sede: non annullati, non fuori turno, non registrati a
-- posteriori; ruoli solo attivi. Stesso nome → aggiorna quel modello. Al massimo 20 per sede.
create function public.save_week_template(p_venue uuid, p_name text, p_week_start date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_name   text := btrim(coalesce(p_name, ''));
  v_shifts jsonb;
  v_id     uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  perform private.assert_workspace_operational(private.venue_workspace(p_venue));
  if p_venue is null or not private.can(p_venue, 'shifts') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'name_required' using errcode = '23514';
  end if;
  if char_length(v_name) > 60 or p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'template_invalid' using errcode = '22023';
  end if;

  select jsonb_agg(jsonb_build_object(
           'weekday', extract(isodow from s.date)::int,
           'title', s.title,
           'startTime', to_char(s.start_time, 'HH24:MI'),
           'endTime', to_char(s.end_time, 'HH24:MI'),
           'breakMinutes', s.break_minutes,
           'requireConfirmation', s.require_confirmation,
           'positionsTotal', s.positions_total,
           'roleTargets', coalesce((
             select jsonb_agg(jsonb_build_object('roleId', q.role_id, 'count', q.count) order by r.name)
               from public.shift_role_requirements q
               join public.venue_roles r on r.id = q.role_id and r.archived_at is null
              where q.shift_id = s.id), '[]'::jsonb))
         order by s.date, s.start_time, s.title)
    into v_shifts
    from public.shifts s
   where s.venue_id = p_venue
     and s.date between p_week_start and p_week_start + 6
     and s.status <> 'cancelled' and not s.unplanned and s.recorded_at is null;
  if v_shifts is null then
    raise exception 'week_template_empty' using errcode = '23514';
  end if;
  if jsonb_array_length(v_shifts) > 200 then
    raise exception 'template_invalid' using errcode = '22023';
  end if;

  select t.id into v_id from public.week_templates t
   where t.venue_id = p_venue and lower(btrim(t.name)) = lower(v_name)
   for update;
  if v_id is not null then
    update public.week_templates set name = v_name, shifts = v_shifts, updated_at = now() where id = v_id;
    return v_id;
  end if;

  if (select count(*) from public.week_templates t where t.venue_id = p_venue) >= 20 then
    raise exception 'template_limit' using errcode = '23514';
  end if;
  insert into public.week_templates (venue_id, name, shifts, created_by)
  values (p_venue, v_name, v_shifts, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

-- Rinomina. Un nome già usato da un altro modello della sede: errore, non una fusione.
create function public.rename_week_template(p_template uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_venue uuid;
  v_name  text := btrim(coalesce(p_name, ''));
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select t.venue_id into v_venue from public.week_templates t where t.id = p_template;
  -- Inesistente o di un'altra azienda: lo stesso errore, per non dire che esiste.
  if v_venue is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform private.assert_workspace_operational(private.venue_workspace(v_venue));
  if not private.can(v_venue, 'shifts') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'name_required' using errcode = '23514';
  end if;
  if char_length(v_name) > 60 then
    raise exception 'template_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from public.week_templates t
              where t.venue_id = v_venue and t.id <> p_template and lower(btrim(t.name)) = lower(v_name)) then
    raise exception 'name_taken' using errcode = '23505';
  end if;
  update public.week_templates set name = v_name, updated_at = now() where id = p_template;
end;
$$;

-- Eliminare un modello non tocca i turni nati da lui: sono copie, non legami.
create function public.delete_week_template(p_template uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_venue uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select t.venue_id into v_venue from public.week_templates t where t.id = p_template;
  if v_venue is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform private.assert_workspace_operational(private.venue_workspace(v_venue));
  if not private.can(v_venue, 'shifts') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from public.week_templates where id = p_template;
end;
$$;

revoke execute on function
  public.save_week_template(uuid, text, date),
  public.rename_week_template(uuid, text),
  public.delete_week_template(uuid)
from public, anon;
grant execute on function
  public.save_week_template(uuid, text, date),
  public.rename_week_template(uuid, text),
  public.delete_week_template(uuid)
to authenticated;
