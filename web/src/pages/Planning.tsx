import { PlanningSkeleton } from "../ui/Skeleton";
import { PersonAvatar } from "../ui/PersonAvatar";
import { isActiveAssignment } from "@/features/assignments/status";
import type { AbsenceAvailability } from "@/features/absences/api";
import { absenceForShift } from "@/features/absences/conflicts";
import { useAbsenceAvailability } from "@/features/absences/hooks";
import { absenceWarning } from "@/features/absences/labels";
import {
  missingPeople,
  missingPeopleLabel,
  shiftCounts,
  shiftCoverage,
  shiftTone,
} from "@/features/assignments/coverage";
import {
  useMoveAssignment,
  useReassignShiftAssignment,
} from "@/features/assignments/hooks";
import {
  clockAttentionItems,
  clockAttentionLabel,
  type ClockAttentionKind,
} from "@/features/clock/attention";
import type { Shift, ShiftWithAssignees } from "@/features/shifts/api";
import {
  useMoveShiftToDate,
  useOwnerDrafts,
  useOwnerShiftsRange,
  useShift,
} from "@/features/shifts/hooks";
import {
  assigneesOf,
  hasMoveImpact,
  MOVE_IMPACT_LOADING,
  MOVE_IMPACT_UNAVAILABLE,
  moveHeadline,
  moveImpactCandidates,
  moveImpactLines,
  moveImpactWindow,
  shiftMoveImpact,
  type MoveImpact,
} from "@/features/shifts/moveImpact";
import {
  DRAFT_LABEL,
  DRAFT_SILENT_LINE,
  EXPIRED_DRAFT_LABEL,
  PUBLISH_CTA_HINT,
  isDraft,
  isExpiredDraft,
  otherDrafts,
  publishCta,
} from "@/features/shifts/drafts";
import {
  reassignNotifyPlan,
  type ReassignNotifyPlan,
} from "@/features/shifts/notify";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import { venueAccent } from "@/features/venues/venueColor";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { userErrorMessage } from "@/lib/errors";
import {
  formatDate,
  formatShiftRange,
  formatTime,
  isOvernightShift,
  isShiftOver,
  todayString,
} from "@/lib/format";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { operationsGate } from "@/features/workspace/access";
import {
  addDays,
  addMonths,
  dayLabel,
  isPastDay,
  isSameMonth,
  isToday,
  monthDays,
  monthGridDays,
  monthTitle,
  PAST_DAY_REASON,
  startOfMonth,
  startOfWeek,
  WEEKDAY_NAMES,
  weekDays,
  weekLabel,
} from "../lib/week";
import { ClockAttentionBanner } from "../shifts/ClockAttentionBanner";
import { useFirstSteps } from "@/features/onboarding/useFirstSteps";
import { emptyWeekGuide, firstWeekStart } from "@/features/onboarding/firstWeek";
import { EmptyWeekGuide } from "../onboarding/EmptyWeekGuide";
import {
  CoverageLegend,
  DRAG_HINT_DAYS,
  TONE_BORDER,
} from "../shifts/CoverageLegend";
import {
  dropClass,
  ShiftDragProvider,
  useShiftDrag,
  type MoveDragPayload,
  type PersonDragPayload,
  type ReassignTarget,
} from "../shifts/dragContext";
import { DuplicatePeriodDialog } from "../shifts/DuplicatePeriodDialog";
import { PrepareWeekDialog } from "../shifts/PrepareWeekDialog";
import { SaveWeekTemplateDialog } from "../shifts/SaveWeekTemplateDialog";
import { copilotApi } from "../copilot/client";
import { PublishDialog } from "../shifts/PublishDialog";
import { RecordPastShiftDialog } from "../shifts/RecordPastShiftDialog";
import {
  RECORD_ACTION,
  RECORD_NEEDS_HOURS,
} from "@/features/shifts/recorded";
import { MovePersonDialog } from "../shifts/MovePersonDialog";
import { PeopleWeek } from "../shifts/PeopleWeek";
import { ShiftPanel } from "../shifts/ShiftPanel";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { MoreMenu } from "../ui/MoreMenu";
import {
  Button,
  PageHeader,
  Pill,
  QueryError,
  Segmented,
  Select,
  STEP_CLASS,
  StepGroup,
} from "../ui/primitives";
import { useToast } from "../ui/Toast";
import { NoVenues } from "../venues/NoVenues";
import { RunOnMount } from "../ui/RunOnMount";
import { useVenueCalendar } from "@/features/venues/hooks";
import { dayClosureText } from "@/features/venues/closures";
import { CLOSED_DAY_STYLE } from "../venues/closedDay";

const VIEWS = ["settimana", "mese", "persone"] as const;
type View = (typeof VIEWS)[number];
const VIEW_KEY = "topwaitr.planning.view";
const VENUE_KEY = "topwaitr.planning.venue";

function storedView(): View {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    return VIEWS.find((v) => v === saved) ?? "settimana";
  } catch {
    // Private browsing / cookie bloccati: si riparte dal default.
    return "settimana";
  }
}

/** Il filtro per sede scelto l'ultima volta. `null` = tutte. */
function storedVenue(): string | null {
  try {
    return localStorage.getItem(VENUE_KEY);
  } catch {
    return null;
  }
}

/**
 * Planning. Tre viste sullo stesso dato, tutte da `useOwnerShiftsRange` — che
 * porta i turni di **tutte** le sedi del titolare: il planning non è più di una
 * sede, e ogni turno dice a quale appartiene.
 *
 * - **settimana** per lavorare (celle alte, si legge tutto);
 * - **mese** per vedere la forma del periodo e trovare i giorni scoperti;
 * - **persone** per la domanda che le altre due non pongono, «chi lavora
 *   quanto»: righe = organico, colonne = giorni, ore programmate a destra.
 *
 * Settimana e persone guardano lo stesso intervallo: cambia solo il pivot.
 */
export function PlanningPage() {
  const { venues, venueIds, isMultiVenue, can, canAny, canUseOperations, access, accessPending, isOwner } =
    useOwnerVenues();
  const navigate = useNavigate();
  // Chi gestisce può essere in turno: il trigger non avvisa chi sta spostando,
  // e la finestra di conferma non deve promettere un avviso in più.
  const { session } = useAuth();
  // Duplicare un periodo crea turni: stesso permesso che serve a crearne uno
  // (`ShiftPanel` filtra già le sedi con `venuesWith("can_manage_shifts")`).
  const canCreateShift = canUseOperations && canAny("can_manage_shifts");
  // Pubblicare è una scrittura di turni, come duplicare: solo le sedi dove si
  // gestiscono i turni.
  const publishVenueIds = useMemo(
    () => venueIds.filter((id) => can(id, "can_manage_shifts")),
    [venueIds, can],
  );
  /** La sede di un turno: nome e colore. `undefined` con una sede sola. */
  const venueOf = useCallback(
    (venueId: string) => {
      if (!isMultiVenue) return undefined;
      const i = venues.findIndex((v) => v.id === venueId);
      return i < 0
        ? undefined
        : { name: venues[i].name, accent: venueAccent(i) };
    },
    [venues, isMultiVenue],
  );
  const [view, setView] = useState<View>(storedView);
  /** Il posto nell'intestazione dove PeopleWeek mette totale e legenda. */
  const [legendEl, setLegendEl] = useState<HTMLElement | null>(null);
  const [venueFilter, setVenueFilter] = useState<string | null>(storedVenue);
  // Il filtro salvato può puntare a una sede chiusa, o a quella di un altro
  // account sullo stesso browser: si valida contro le sedi vere, altrimenti il
  // planning resterebbe vuoto senza dire perché.
  const activeVenueId =
    venueFilter && venues.some((v) => v.id === venueFilter)
      ? venueFilter
      : null;
  const activeVenueName = venues.find((v) => v.id === activeVenueId)?.name;
  /** Le sedi da interrogare: una sola se il filtro è attivo, sennò tutte. */
  const scopedIds = useMemo(
    () => (activeVenueId ? [activeVenueId] : venueIds),
    [activeVenueId, venueIds],
  );
  // I giorni di chiusura delle sedi mostrate, detti sul giorno della griglia.
  const { calendar: venueCalendar } = useVenueCalendar(venueIds);
  const closureOf = useCallback(
    (day: string) =>
      dayClosureText(
        venueCalendar,
        venues.filter((v) => scopedIds.includes(v.id)),
        day
      ),
    [venueCalendar, venues, scopedIds]
  );
  const [monday, setMonday] = useState(() => startOfWeek(new Date()));
  // Senza nessun turno la prima settimana è quella da preparare, con dentro il
  // passo che manca (`firstWeek.ts`): si decide una volta, quando i dati ci sono.
  const firstSteps = useFirstSteps(true);
  const firstStepsKnown = firstSteps.visible && firstSteps.ready;
  const noShiftsYet =
    firstStepsKnown && firstSteps.steps.find((s) => s.id === "shift")?.status !== "done";
  const weekGuide = firstStepsKnown ? emptyWeekGuide(firstSteps.steps) : null;
  const [firstWeekSet, setFirstWeekSet] = useState(false);
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [panel, setPanel] = useState<{
    date: string;
    shift?: Shift;
    /** Preselezione in creazione (id di persona), dalla vista per persona. */
    personIds?: string[];
  } | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  /** «Turno già fatto»: aperto dal «+» di un giorno passato. */
  const [recording, setRecording] = useState<{
    date: string;
    personIds?: string[];
  } | null>(null);

  const [params, setParams] = useSearchParams();
  const deepLinkId = params.get("shift");
  // `?nuovo=oggi`: arriva dalla checklist «Primi passi» e apre il form.
  const createToday = params.get("nuovo") === "oggi";
  // `?giorno=2026-11-10`: arriva dall'avviso delle bozze in Home, apre il
  // periodo di quel giorno.
  const jumpDay = params.get("giorno");
  // `?sede=…` insieme a `giorno`: arriva da una bozza del Copilot, apre quella sede.
  const jumpVenue = params.get("sede");

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      // Preferenza non memorizzabile: pazienza, la vista resta per la sessione.
    }
  }, [view]);

  useEffect(() => {
    try {
      if (venueFilter) localStorage.setItem(VENUE_KEY, venueFilter);
      else localStorage.removeItem(VENUE_KEY);
    } catch {
      // Preferenza non memorizzabile: il filtro resta per la sessione.
    }
  }, [venueFilter]);

  const isWeekly = view !== "mese";
  const days = useMemo(
    () => (isWeekly ? weekDays(monday) : monthGridDays(month)),
    [isWeekly, monday, month],
  );
  // Il giorno da cui parte «Nuovo turno»: oggi se è nel periodo che si sta
  // guardando, il primo giorno se il periodo è futuro, oggi se è tutto passato
  // (un turno nuovo non nasce nel passato).
  const periodDays = isWeekly ? weekDays(monday) : monthDays(month);
  const createDay =
    periodDays[0] > todayString() ? periodDays[0] : todayString();

  // Il filtro per sede è **del server**: cambia l'insieme di `venue_id`
  // interrogato, non nasconde righe già scaricate. Con dieci sedi e un mese
  // aperto la differenza è tutto il payload.
  const { data, isPending, isError, error } = useOwnerShiftsRange(
    days[0],
    days[days.length - 1],
    scopedIds,
  );

  // Il calendario continua a mostrare soltanto `days` e lo scope selezionato.
  // Questa seconda lettura è invisibile: allarga di un giorno entrambi i bordi
  // e include tutte le sedi gestite, così gli avvisi vedono anche i notturni.
  const impactRange = {
    from: moveImpactWindow(days[0]).from,
    to: moveImpactWindow(days[days.length - 1]).to,
  };
  const impactShiftsQuery = useOwnerShiftsRange(
    impactRange.from,
    impactRange.to,
  );

  const byDay = useMemo(() => {
    const map = new Map<string, ShiftWithAssignees[]>();
    for (const day of days) map.set(day, []);
    for (const shift of data ?? []) map.get(shift.date)?.push(shift);
    return map;
  }, [data, days]);

  const byId = useMemo(
    () => new Map((data ?? []).map((s) => [s.id, s])),
    [data],
  );

  // Pubblica il periodo che si ha davanti: la settimana sulle viste settimanali,
  // il mese sulla vista mese. Le bozze già finite non si pubblicano più.
  const publishFrom = periodDays[0];
  const publishTo = periodDays[periodDays.length - 1];
  const publishVenues = useMemo(
    () =>
      activeVenueId
        ? publishVenueIds.filter((id) => id === activeVenueId)
        : publishVenueIds,
    [activeVenueId, publishVenueIds],
  );
  // Quante bozze escono premendo «Pubblica»: il pulsante le conta, e da solo
  // fa da avviso (prima c'era anche una fascia sopra la griglia che diceva la
  // stessa cosa).
  const periodDraftCount = useMemo(
    () =>
      (data ?? []).filter(
        (s) =>
          s.date >= publishFrom &&
          s.date <= publishTo &&
          s.status !== "cancelled" &&
          isDraft(s) &&
          !isExpiredDraft(s) &&
          publishVenues.includes(s.venue_id),
      ).length,
    [data, publishFrom, publishTo, publishVenues],
  );
  // Le bozze che «Pubblica» non tocca: altri periodi e quelle già finite. Una
  // riga accanto alle date, che porta alla prima.
  const allDrafts = useOwnerDrafts();
  const otherDraftsLine = useMemo(
    () =>
      otherDrafts(allDrafts.data ?? [], {
        from: publishFrom,
        to: publishTo,
        venueIds: publishVenues,
      }),
    [allDrafts.data, publishVenues, publishFrom, publishTo],
  );

  // Quante persone mancano sul periodo che si ha davanti. Era il sottotitolo di
  // una pagina "Copertura" a parte, che però ripeteva questa stessa griglia: il
  // numero vale di più qui, sopra i turni a cui si riferisce. I dati sono già
  // caricati — `getOwnerShiftsRange` porta con sé fabbisogni e assegnazioni.
  // Solo i turni non ancora finiti, come nell'app: un posto vuoto in un turno
  // passato non si copre più, e l'avviso sarebbe rimasto lì per sempre.
  const missing = useMemo(
    () => missingPeople((data ?? []).filter((s) => !isShiftOver(s))),
    [data],
  );

  const clockItems = useMemo(
    () =>
      clockAttentionItems(data ?? [], venues).filter(
        (item) =>
          can(item.shift.venue_id, "can_view_hours") &&
          (isWeekly || isSameMonth(item.shift.date, month)),
      ),
    [data, venues, can, isWeekly, month],
  );
  const clockKindsByShift = useMemo(() => {
    const map = new Map<string, ClockAttentionKind[]>();
    for (const item of clockItems) {
      const kinds = map.get(item.shift.id);
      if (kinds) kinds.push(item.kind);
      else map.set(item.shift.id, [item.kind]);
    }
    return map;
  }, [clockItems]);
  const clockKindByAssignment = useMemo(
    () =>
      new Map(
        clockItems.map((item) => [item.assignmentId, item.kind] as const),
      ),
    [clockItems],
  );

  /**
   * Cosa si duplica. Sulla vista mese **non** è tutto `data`: la griglia mensile
   * è fatta di settimane intere, quindi contiene la coda del mese prima e la
   * testa di quello dopo — copiarle vorrebbe dire duplicare turni che l'utente
   * vede in grigio e non considera suoi.
   */
  const duplicable = useMemo(
    () =>
      isWeekly
        ? (data ?? [])
        : (data ?? []).filter((s) => isSameMonth(s.date, month)),
    [data, isWeekly, month],
  );

  // Chi non c'è nel periodo visibile, senza il perché. Serve alla vista per
  // persona e all'avviso quando si passa un turno a qualcuno assente.
  const impactAbsencesQuery = useAbsenceAvailability(
    impactRange.from,
    impactRange.to,
  );
  const absences = impactAbsencesQuery.data ?? [];

  const toast = useToast();

  /**
   * Ogni «+ Turno» passa da qui. Con l'azienda non operativa il server
   * rifiuterebbe il salvataggio dopo che il form è stato compilato: meglio
   * dirlo al tocco, e al titolare in preparazione portare dritto alla prova.
   *
   * Un giorno passato non si pianifica: il «+» apre «Turno già fatto», che è
   * lavoro di chi ha «Ore». Fino al 26/10/2026 apriva il form del turno, che
   * poi rifiutava la data senza dire dove andare.
   */
  const openCreate = (date: string, personIds?: string[]) => {
    const past = isPastDay(date);
    if (past && !canAny("can_view_hours")) {
      toast.show(RECORD_NEEDS_HOURS, "error");
      return;
    }
    const open = () =>
      past ? setRecording({ date, personIds }) : setPanel({ date, personIds });
    if (canUseOperations) {
      open();
      return;
    }
    const gate = operationsGate(access, { isOwner });
    if (gate.allowed) open();
    else if (gate.canStartTrial) navigate("/prova");
    else toast.show(gate.reason, "error");
  };

  const move = useMoveShiftToDate();
  const reassign = useReassignShiftAssignment();
  const movePerson = useMoveAssignment();
  const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null);
  const busy = move.isPending || reassign.isPending || movePerson.isPending;

  // Un solo punto di esecuzione per ciascuna azione, condiviso fra il percorso
  // diretto e quello che passa dalla conferma: se fossero due, prima o poi
  // direbbero cose diverse.
  function runMove(payload: MoveDragPayload, toDate: string) {
    setPendingDrop(null);
    move.mutate(
      { shiftId: payload.shiftId, date: toDate },
      {
        onSuccess: () => toast.show(`Turno spostato a ${formatDate(toDate)}`),
        onError: (e) => toast.show(userErrorMessage(e), "error"),
      },
    );
  }

  function requestMove(payload: MoveDragPayload, toDate: string) {
    if (busy) return;
    if (impactShiftsQuery.isPending || impactAbsencesQuery.isPending) {
      toast.show(MOVE_IMPACT_LOADING);
      return;
    }
    if (impactShiftsQuery.isError || impactAbsencesQuery.isError) {
      toast.show(MOVE_IMPACT_UNAVAILABLE, "error");
      return;
    }
    const shift = byId.get(payload.shiftId);
    if (!shift) return;
    // Le conseguenze si dicono prima e per intero: chi lo saprà, chi dovrà
    // riconfermare, chi quel giorno non c'è, chi si ritroverebbe due turni
    // addosso. Stesso calcolo del pannello e del form dell'app.
    const impact = shiftMoveImpact({
      shiftId: shift.id,
      cancelled: shift.status === "cancelled",
      draft: isDraft(shift),
      assignees: assigneesOf(shift),
      to: {
        date: toDate,
        start_time: shift.start_time,
        end_time: shift.end_time,
      },
      myWaiterId: session?.user.id,
      absences,
      dayShifts: moveImpactCandidates(impactShiftsQuery.data ?? [], toDate),
    });
    if (!hasMoveImpact(impact)) {
      runMove(payload, toDate);
      return;
    }
    setPendingDrop({ kind: "move", payload, toDate, impact });
  }

  function runReassign(payload: PersonDragPayload, to: ReassignTarget) {
    setPendingDrop(null);
    reassign.mutate(
      {
        assignmentId: payload.assignmentId,
        shiftId: payload.shiftId,
        toStaffMember: {
          id: to.id,
          person_id: to.person_id,
          display_name: to.display_name,
          // Le sue mansioni **in quella sede**: la patch ottimistica riproduce
          // con queste la regola che il server applica per il ruolo di chi entra.
          roles: to.roles,
        },
      },
      {
        onSuccess: () => toast.show(`Turno passato a ${to.display_name}`),
        onError: (e) => toast.show(userErrorMessage(e), "error"),
      },
    );
  }

  function requestReassign(payload: PersonDragPayload, to: ReassignTarget) {
    if (busy) return;
    // `unique (shift_id, venue_member_id)`: è l'unico rifiuto che vale la pena
    // spiegare, perché guardando la griglia non si deduce.
    if (payload.busyStaffIds.includes(to.id)) {
      toast.show(`${to.display_name} è già su questo turno.`, "error");
      return;
    }
    const shift = byId.get(payload.shiftId);
    const from = shift?.shift_assignments.find(
      (a) => a.id === payload.assignmentId,
    );
    const plan = reassignNotifyPlan({
      shiftDate: payload.date,
      shiftCancelled: shift?.status === "cancelled",
      // Cambiare persona resta nello stesso turno: parte e arrivo sono lo stesso.
      shiftDraft: shift ? isDraft(shift) : false,
      toDraft: shift ? isDraft(shift) : false,
      from: {
        status: from?.status ?? "assigned",
        waiterId: from?.staff_member?.waiter_id ?? null,
      },
      toWaiterId: to.waiter_id,
    });
    // Chi riceve il turno è assente: si chiede conferma anche se nessuno
    // verrebbe avvisato. Avviso, non blocco.
    const absence = shift
      ? absenceForShift(
          shift,
          absences.filter((a) => a.member_id === to.person_id),
        )
      : null;
    if (!plan.notifiesFrom && !plan.notifiesTo && !absence) {
      runReassign(payload, to);
      return;
    }
    setPendingDrop({ kind: "reassign", payload, to, plan, absence });
  }

  /**
   * Il gesto orizzontale della vista per persona: la stessa persona, un altro
   * giorno. Si apre sempre la finestra — c'è una scelta da fare (quale turno
   * del giorno d'arrivo, o un turno nuovo), non solo una conferma.
   */
  function requestMovePerson(payload: PersonDragPayload, toDate: string) {
    if (busy) return;
    const from = byId.get(payload.shiftId);
    if (!from) return;
    setPendingDrop({
      kind: "movePerson",
      payload,
      toDate,
      // I turni di quel giorno in cui la persona può davvero entrare: fuori
      // quelli annullati e i fuori turno (`assign_one` li rifiuta), quelli dove
      // è già assegnata (`unique (shift_id, venue_member_id)`) e quelli di una
      // sede dove non lavora (`not_in_roster`). Offrirli sarebbe offrire un errore.
      candidates: (byDay.get(toDate) ?? []).filter(
        (s) =>
          s.status !== "cancelled" &&
          !s.unplanned &&
          payload.personVenueIds.includes(s.venue_id) &&
          !s.shift_assignments.some(
            (a) => a.staff_member?.person_id === payload.personId,
          ),
      ),
      absences: absences.filter((a) => a.member_id === payload.personId),
    });
  }

  function runMovePerson(
    payload: PersonDragPayload,
    to: { shiftId: string } | { date: string },
    toDate: string,
  ) {
    setPendingDrop(null);
    movePerson.mutate(
      { assignmentId: payload.assignmentId, fromShiftId: payload.shiftId, to },
      {
        onSuccess: () =>
          toast.show(
            `${payload.fromStaffName}: turno spostato a ${formatDate(toDate)}`,
          ),
        onError: (e) => toast.show(userErrorMessage(e), "error"),
      },
    );
  }

  function goToDay(date: string) {
    const d = new Date(`${date}T00:00:00`);
    setMonday(startOfWeek(d));
    setMonth(startOfMonth(d));
  }

  function goToday() {
    setMonday(startOfWeek(new Date()));
    setMonth(startOfMonth(new Date()));
  }

  if (venues.length === 0) {
    return (
      <>
        <PageHeader title="Turni" />
        <NoVenues detail="Ti serve una sede prima di programmare i turni." />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Turni"
        singleRow
        subtitle={
          <>
            {isWeekly ? weekLabel(monday) : monthTitle(month)}
            {/* Solo sul foglio: a schermo la sede la dice già il filtro, ma i
                comandi non si stampano, e senza questo un turnario filtrato
                sembrerebbe l'agenda di tutta l'azienda. */}
            {activeVenueName ? (
              <span className="hidden print:inline"> · {activeVenueName}</span>
            ) : null}
            {/* Le bozze che «Pubblica» non tocca: una riga discreta che porta
                alla prima, invece di una fascia sopra la griglia. */}
            {canCreateShift && otherDraftsLine.text && otherDraftsLine.target ? (
              <span className="print:hidden">
                {" · "}
                <button
                  type="button"
                  onClick={() => goToDay(otherDraftsLine.target!)}
                  className="focus-gold rounded text-t2 underline-offset-2 hover:text-gold hover:underline"
                >
                  {otherDraftsLine.text} →
                </button>
              </span>
            ) : null}
          </>
        }
        badge={
          <>
            {missing > 0 ? (
              <span
                className="rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-xs font-semibold text-warning"
                title={isWeekly ? "In questa settimana" : "In questo mese"}
              >
                {missingPeopleLabel(missing)}
              </span>
            ) : null}
            {/* Pubblica sta accanto al periodo che pubblica, non in mezzo agli
                strumenti: compare solo se in questo periodo ci sono bozze, e
                dice quante. Il giallo pieno resta a «Nuovo turno». */}
            {canCreateShift && periodDraftCount > 0 ? (
              <button
                type="button"
                onClick={() => setPublishing(true)}
                title={PUBLISH_CTA_HINT}
                className="focus-gold rounded-full border border-gold/60 bg-gold/10 px-3 py-1 text-xs font-semibold text-gold transition hover:bg-gold/20 print:hidden"
              >
                {publishCta(periodDraftCount)}
              </button>
            ) : null}
          </>
        }
        actions={
          <>
            {/* Il filtro per sede ha senso solo se le sedi sono più d'una. */}
            {isMultiVenue ? (
              <Select
                aria-label="Filtra per sede"
                value={activeVenueId ?? ""}
                onChange={(e) => setVenueFilter(e.target.value || null)}
                className="w-auto max-w-44 truncate"
              >
                <option value="">Tutte le sedi</option>
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </Select>
            ) : null}
            <Segmented
              label="Vista"
              options={VIEWS.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))}
              value={view}
              onChange={setView}
            />
            {/* Indietro, oggi, avanti: un gruppo solo, come la scelta della
                vista accanto. Tre pulsanti sciolti erano tre cose in più da
                leggere in una barra già piena. */}
            <StepGroup>
              <button
                type="button"
                aria-label={isWeekly ? "Settimana precedente" : "Mese precedente"}
                onClick={() =>
                  isWeekly
                    ? setMonday((m) => addDays(m, -7))
                    : setMonth((m) => addMonths(m, -1))
                }
                className={STEP_CLASS}
              >
                ←
              </button>
              <button
                type="button"
                onClick={goToday}
                className={STEP_CLASS}
              >
                Oggi
              </button>
              <button
                type="button"
                aria-label={isWeekly ? "Settimana successiva" : "Mese successivo"}
                onClick={() =>
                  isWeekly
                    ? setMonday((m) => addDays(m, 7))
                    : setMonth((m) => addMonths(m, 1))
                }
                className={STEP_CLASS}
              >
                →
              </button>
            </StepGroup>
            {/* Le azioni di ogni tanto. Si duplica il periodo che si ha davanti
                (settimana o mese): il dialogo dice quanti turni prima di
                procedere. La stampa la fa il browser sulla vista aperta, con i
                token ribaltati su bianco. */}
            <MoreMenu
              items={[
                ...(canCreateShift
                  ? [
                      {
                        label: isWeekly ? "Duplica la settimana" : "Duplica il mese",
                        onSelect: () => setDuplicating(true),
                      },
                      // Il modello di settimana (M4): il Copilot lo ripete su richiesta.
                      ...(isWeekly
                        ? [{ label: "Salva come modello di settimana", onSelect: () => setSavingTemplate(true) }]
                        : []),
                    ]
                  : []),
                { label: "Stampa", onSelect: () => window.print() },
              ]}
            />
            {/* Il «+» di ogni giorno resta; questo è il comando che si vede
                subito, senza sapere dove cercare. Stessa porta (`openCreate`),
                quindi anche lui spiega perché un'azienda non operativa non
                può ancora creare turni. */}
            {/* M4: la bozza della settimana in un clic, senza chat (solo se il
                Copilot è configurato e si guarda una settimana). */}
            {copilotApi && isWeekly && canCreateShift ? (
              <Button onClick={() => setPreparing(true)}>Prepara con il Copilot</Button>
            ) : null}
            {canAny("can_manage_shifts") ? (
              <Button
                variant="gold"
                onClick={() => openCreate(createDay)}
              >
                Nuovo turno
              </Button>
            ) : null}
          </>
        }
      />

      {/* Totale e legenda della vista per persona, attaccati al periodo: li
          scrive PeopleWeek. Fuori dall'intestazione, perché lì dentro
          allargherebbero il titolo e manderebbero a capo i comandi. */}
      {view === "persone" ? (
        <div ref={setLegendEl} className="mb-5 print:-mt-2" />
      ) : null}

      {isError || impactShiftsQuery.isError || impactAbsencesQuery.isError ? (
        <QueryError
          error={error ?? impactShiftsQuery.error ?? impactAbsencesQuery.error}
        />
      ) : null}

      <ClockAttentionBanner
        items={clockItems}
        onOpen={(item) =>
          setPanel({ date: item.shift.date, shift: item.shift })
        }
      />

      {noShiftsYet && !firstWeekSet && !jumpDay && !deepLinkId ? (
        <RunOnMount
          run={() => {
            setMonday(new Date(`${firstWeekStart(todayString())}T00:00:00`));
            setFirstWeekSet(true);
          }}
        />
      ) : null}

      {weekGuide && !isPending ? (
        <EmptyWeekGuide guide={weekGuide} onCreate={() => openCreate(createDay)} />
      ) : null}

      {isPending ? (
        <PlanningSkeleton view={view} days={days.length} />
      ) : (
        <ShiftDragProvider>
          {view === "settimana" ? (
            <WeekGrid
              days={days}
              closureOf={closureOf}
              byDay={byDay}
              clockKindsByShift={clockKindsByShift}
              venueOf={venueOf}
              onCreate={(day) => openCreate(day)}
              onOpen={(day, shift) => setPanel({ date: day, shift })}
              onMove={requestMove}
            />
          ) : view === "persone" ? (
            <PeopleWeek
              days={days}
              closureOf={closureOf}
              shifts={data ?? []}
              clockKindByAssignment={clockKindByAssignment}
              venueIds={scopedIds}
              absences={absences}
              onOpen={(shift) => setPanel({ date: shift.date, shift })}
              onCreate={(day, personId) => openCreate(day, [personId])}
              onReassign={requestReassign}
              onMovePerson={requestMovePerson}
              legendTarget={legendEl}
            />
          ) : (
            <MonthGrid
              days={days}
              closureOf={closureOf}
              month={month}
              byDay={byDay}
              clockKindsByShift={clockKindsByShift}
              venueOf={venueOf}
              onCreate={(day) => openCreate(day)}
              onOpen={(day, shift) => setPanel({ date: day, shift })}
              onOpenDay={(day) => {
                setMonday(startOfWeek(new Date(`${day}T00:00:00`)));
                setView("settimana");
              }}
              onMove={requestMove}
            />
          )}
        </ShiftDragProvider>
      )}

      {/* Aspetta lo stato dell'azienda: deciderlo prima vorrebbe dire
          scartare il collegamento senza aprire niente. */}
      {createToday && !accessPending ? (
        <RunOnMount
          run={() => {
            if (canCreateShift) setPanel({ date: todayString() });
            setParams({}, { replace: true });
          }}
        />
      ) : null}

      {jumpDay ? (
        <RunOnMount
          run={() => {
            goToDay(jumpDay);
            if (jumpVenue && venues.some((v) => v.id === jumpVenue)) {
              setVenueFilter(jumpVenue);
              setView((v) => (v === "mese" ? "settimana" : v));
            }
            setParams({}, { replace: true });
          }}
        />
      ) : null}

      {deepLinkId ? (
        <DeepLinkedShift
          id={deepLinkId}
          onResolved={(shift) => {
            const d = new Date(`${shift.date}T00:00:00`);
            setMonday(startOfWeek(d));
            setMonth(startOfMonth(d));
            setPanel({ date: shift.date, shift });
            setParams({}, { replace: true });
          }}
        />
      ) : null}

      {duplicating ? (
        <DuplicatePeriodDialog
          period={isWeekly ? "week" : "month"}
          anchor={isWeekly ? monday : month}
          shifts={duplicable}
          // Stesso perimetro della griglia che si sta guardando: si copia quel
          // che si vede, e il conteggio del periodo di destinazione deve contare
          // le stesse sedi, sennò avviserebbe per turni non copiabili.
          venueIds={scopedIds}
          onClose={() => setDuplicating(false)}
        />
      ) : null}

      {preparing && copilotApi ? (
        <PrepareWeekDialog
          api={copilotApi}
          venues={activeVenueId ? venues.filter((v) => v.id === activeVenueId) : venues}
          viewMonday={weekDays(monday)[0]!}
          onClose={() => setPreparing(false)}
        />
      ) : null}

      {savingTemplate ? (
        <SaveWeekTemplateDialog
          venues={activeVenueId ? venues.filter((v) => v.id === activeVenueId) : venues}
          weekStart={weekDays(monday)[0]!}
          weekLabel={weekLabel(monday)}
          onClose={() => setSavingTemplate(false)}
        />
      ) : null}

      {publishing ? (
        <PublishDialog
          venueIds={publishVenues}
          from={publishFrom}
          to={publishTo}
          period={isWeekly ? "week" : "month"}
          periodLabel={isWeekly ? weekLabel(monday) : monthTitle(month)}
          onClose={() => setPublishing(false)}
        />
      ) : null}

      {recording ? (
        <RecordPastShiftDialog
          date={recording.date}
          initialPersonIds={recording.personIds}
          defaultVenueId={activeVenueId}
          onClose={() => setRecording(null)}
        />
      ) : null}

      {panel ? (
        <ShiftPanel
          date={panel.date}
          shift={panel.shift}
          initialPersonIds={panel.personIds}
          defaultVenueId={activeVenueId}
          onRecordInstead={
            canAny("can_view_hours")
              ? (date) => {
                  setPanel(null);
                  setRecording({ date });
                }
              : undefined
          }
          onClose={() => setPanel(null)}
        />
      ) : null}

      {/* Spostare un turno è anche una notifica sul telefono di qualcuno: lo si
          dice prima, con i numeri veri, non dopo. Le stesse frasi le usano il
          pannello e il form dell'app — `moveImpactLines`. */}
      {pendingDrop?.kind === "move" ? (
        <ConfirmDialog
          title="Sposta il turno"
          message={[
            moveHeadline(
              pendingDrop.payload.title,
              {
                ...byId.get(pendingDrop.payload.shiftId)!,
                date: pendingDrop.payload.sourceDate,
              },
              {
                ...byId.get(pendingDrop.payload.shiftId)!,
                date: pendingDrop.toDate,
              },
            ),
            ...moveImpactLines(pendingDrop.impact),
          ].join(" ")}
          confirmLabel={
            pendingDrop.impact.notify.total > 0 ? "Sposta e avvisa" : "Sposta"
          }
          pending={busy}
          onConfirm={() => runMove(pendingDrop.payload, pendingDrop.toDate)}
          onCancel={() => setPendingDrop(null)}
        />
      ) : null}

      {/* Spostare una persona è una scelta, non solo una conferma: su quale
          turno del giorno d'arrivo la si mette, o se ne serve uno nuovo. */}
      {pendingDrop?.kind === "movePerson" ? (
        <MovePersonDialog
          who={pendingDrop.payload.fromStaffName}
          from={byId.get(pendingDrop.payload.shiftId)!}
          assignmentId={pendingDrop.payload.assignmentId}
          toDate={pendingDrop.toDate}
          candidates={pendingDrop.candidates}
          absences={pendingDrop.absences}
          venueOf={venueOf}
          pending={busy}
          onConfirm={(to) =>
            runMovePerson(pendingDrop.payload, to, pendingDrop.toDate)
          }
          onCancel={() => setPendingDrop(null)}
        />
      ) : null}

      {pendingDrop?.kind === "reassign" ? (
        <ConfirmDialog
          title="Cambia persona"
          message={[
            pendingDrop.absence
              ? absenceWarning(pendingDrop.to.display_name, pendingDrop.absence)
              : null,
            reassignMessage(
              pendingDrop.payload,
              pendingDrop.to,
              pendingDrop.plan,
            ),
          ]
            .filter(Boolean)
            .join(" ")}
          confirmLabel={
            pendingDrop.plan.notifiesFrom || pendingDrop.plan.notifiesTo
              ? "Riassegna e avvisa"
              : "Riassegna comunque"
          }
          pending={busy}
          onConfirm={() => runReassign(pendingDrop.payload, pendingDrop.to)}
          onCancel={() => setPendingDrop(null)}
        />
      ) : null}
    </>
  );
}

/** Il drop in attesa di conferma: il carico va copiato qui, perché `dragend` lo
 *  azzera prima che l'utente decida. */
type PendingDrop =
  | {
      kind: "move";
      payload: MoveDragPayload;
      toDate: string;
      impact: MoveImpact;
    }
  | {
      kind: "reassign";
      payload: PersonDragPayload;
      to: ReassignTarget;
      plan: ReassignNotifyPlan;
      /** Chi riceve il turno è assente quel giorno (o l'ha chiesto). */
      absence: AbsenceAvailability | null;
    }
  | {
      kind: "movePerson";
      payload: PersonDragPayload;
      toDate: string;
      /** I turni del giorno d'arrivo dove la persona può entrare. */
      candidates: ShiftWithAssignees[];
      /** Le assenze della sola persona che si sposta. */
      absences: AbsenceAvailability[];
    };

const SKIP_REASON: Record<
  NonNullable<ReassignNotifyPlan["fromSkip"]>,
  string
> = {
  declined: "aveva già rifiutato il turno",
  "no-account": "non ha un account collegato",
  past: "il turno è già passato",
  cancelled: "il turno è annullato",
  draft: "il turno è una bozza",
};

function reassignMessage(
  payload: PersonDragPayload,
  to: ReassignTarget,
  plan: ReassignNotifyPlan,
): string {
  const head = `«${payload.title}» del ${formatDate(payload.date)} passa da ${payload.fromStaffName} a ${to.display_name}.`;
  // Una bozza non avvisa nessuno: lo si dice, non si tace.
  if (plan.fromSkip === "draft") return `${head} ${DRAFT_SILENT_LINE}`;
  // Si arriva qui senza nessuno da avvisare solo per l'avviso di assenza.
  if (!plan.notifiesFrom && !plan.notifiesTo) return head;
  if (plan.notifiesFrom && plan.notifiesTo) {
    return `${head} ${payload.fromStaffName} riceverà «Turno revocato», ${to.display_name} «Nuovo turno assegnato».`;
  }
  if (plan.notifiesTo) {
    return `${head} ${to.display_name} riceverà «Nuovo turno assegnato». ${payload.fromStaffName} non riceverà la notifica: ${SKIP_REASON[plan.fromSkip ?? "no-account"]}.`;
  }
  return `${head} ${payload.fromStaffName} riceverà «Turno revocato». ${to.display_name} non ha un account collegato, quindi non riceverà nulla.`;
}

/**
 * La settimana da lavorare: sette colonne alte, una per giorno. Ogni colonna è
 * anche un bersaglio del trascinamento — gli eventi bollono, quindi un rilascio
 * sopra una card o sopra "+ Turno" lo raccoglie comunque la sezione.
 */
function WeekGrid({
  days,
  closureOf,
  byDay,
  clockKindsByShift,
  onCreate,
  onOpen,
  onMove,
  venueOf,
}: {
  days: string[];
  /** «Chiusa · Ferragosto» se la sede è chiusa quel giorno. */
  closureOf: (day: string) => string | null;
  byDay: Map<string, ShiftWithAssignees[]>;
  clockKindsByShift: Map<string, ClockAttentionKind[]>;
  onCreate: (day: string) => void;
  onOpen: (day: string, shift: ShiftWithAssignees) => void;
  onMove: (payload: MoveDragPayload, toDate: string) => void;
  /** La sede di un turno, per il bordo colorato. Vuoto con una sede sola. */
  venueOf: (venueId: string) => { name: string; accent: string } | undefined;
}) {
  const dnd = useShiftDrag();

  return (
    <div>
      <div className="grid grid-cols-7 gap-3">
        {days.map((day) => {
          const { name, num } = dayLabel(day);
          const shifts = byDay.get(day) ?? [];
          const { state, reason, ...dropHandlers } = dnd.dropProps({
            key: `week:${day}`,
            accepts: (d) =>
              d.mode === "move" && d.sourceDate !== day && !isPastDay(day),
            // Il passato si rifiuta qui e non al ritorno del database: senza,
            // la card salta nella cella e rimbalza indietro con un errore.
            rejects: (d) =>
              d.mode === "move" && isPastDay(day) ? PAST_DAY_REASON : null,
            onDrop: (d) => {
              if (d.mode === "move") onMove(d, day);
            },
          });

          const closedText = closureOf(day);
          return (
            <section
              key={day}
              {...dropHandlers}
              title={reason ?? closedText ?? undefined}
              style={closedText ? CLOSED_DAY_STYLE : undefined}
              className={cn(
                "flex min-h-56 flex-col rounded-2xl border p-2 print:min-h-40 print:break-inside-avoid",
                closedText ? "bg-bg-1" : "bg-bg-card",
                isToday(day) ? "border-border-gold" : "border-border-2",
                dropClass(state),
              )}
            >
              <header className="mb-2 flex items-baseline justify-between px-1">
                <span
                  className={cn(
                    "text-xs font-semibold uppercase tracking-wider",
                    isToday(day) ? "text-gold" : "text-t3",
                  )}
                >
                  {name}
                </span>
                <span className="font-mono text-sm text-t2">{num}</span>
              </header>
              {closedText ? (
                <p className="mb-2 rounded-lg border border-border-2 bg-bg-3 px-2 py-1 text-xs leading-snug text-t2">
                  {closedText}
                </p>
              ) : null}

              <div className="flex flex-1 flex-col gap-1.5">
                {shifts.map((shift) => (
                  <ShiftCell
                    key={shift.id}
                    shift={shift}
                    clockKinds={clockKindsByShift.get(shift.id) ?? []}
                    accent={venueOf(shift.venue_id)?.accent}
                    venueName={venueOf(shift.venue_id)?.name}
                    onOpen={() => onOpen(day, shift)}
                  />
                ))}
              </div>

              <button
                onClick={() => {
                  if (dnd.swallowClick()) return;
                  onCreate(day);
                }}
                className="focus-gold mt-1.5 rounded-lg border border-dashed border-border-2 py-1.5 text-xs text-t4 transition hover:border-border-gold hover:text-gold print:hidden"
                title={isPastDay(day) ? RECORD_ACTION : undefined}
              >
                {isPastDay(day) ? "+ Già fatto" : "+ Turno"}
              </button>
            </section>
          );
        })}
      </div>
      <CoverageLegend dragHint={DRAG_HINT_DAYS} />
    </div>
  );
}

function MonthGrid({
  days,
  closureOf,
  month,
  byDay,
  clockKindsByShift,
  onCreate,
  onOpen,
  onOpenDay,
  onMove,
  venueOf,
}: {
  days: string[];
  closureOf: (day: string) => string | null;
  month: Date;
  byDay: Map<string, ShiftWithAssignees[]>;
  clockKindsByShift: Map<string, ClockAttentionKind[]>;
  onCreate: (day: string) => void;
  onOpen: (day: string, shift: ShiftWithAssignees) => void;
  /** Il giorno è più fitto di quanto la cella regga: si passa alla settimana. */
  onOpenDay: (day: string) => void;
  onMove: (payload: MoveDragPayload, toDate: string) => void;
  /** La sede di un turno, per il bordo colorato. Vuoto con una sede sola. */
  venueOf: (venueId: string) => { name: string; accent: string } | undefined;
}) {
  const dnd = useShiftDrag();
  // Nel mese lo spazio per cella è poco: si mostrano i primi tre turni e si
  // conta il resto, invece di comprimerli fino a renderli illeggibili.
  const MAX_VISIBLE = 3;

  return (
    <div>
      <div className="mb-2 grid grid-cols-7 gap-2">
        {WEEKDAY_NAMES.map((n) => (
          <span
            key={n}
            className="px-1 text-xs font-semibold uppercase tracking-wider text-t4"
          >
            {n}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-2">
        {days.map((day) => {
          const shifts = byDay.get(day) ?? [];
          const inMonth = isSameMonth(day, month);
          const today = isToday(day);
          const visible = shifts.slice(0, MAX_VISIBLE);
          const hidden = shifts.length - visible.length;
          // Anche i giorni fuori mese accettano: sono date vere, e spostare un
          // turno a cavallo di mese è un gesto legittimo.
          const { state, reason, ...dropHandlers } = dnd.dropProps({
            key: `month:${day}`,
            accepts: (d) =>
              d.mode === "move" && d.sourceDate !== day && !isPastDay(day),
            rejects: (d) =>
              d.mode === "move" && isPastDay(day) ? PAST_DAY_REASON : null,
            onDrop: (d) => {
              if (d.mode === "move") onMove(d, day);
            },
          });

          const closedText = closureOf(day);
          return (
            <section
              key={day}
              {...dropHandlers}
              title={reason ?? closedText ?? undefined}
              style={closedText ? CLOSED_DAY_STYLE : undefined}
              className={cn(
                "group flex min-h-28 flex-col rounded-xl border p-1.5 print:break-inside-avoid",
                today ? "border-border-gold" : "border-border-2",
                closedText ? "bg-bg-1" : "bg-bg-card",
                // I giorni fuori mese restano visibili ma arretrano: servono a
                // completare le settimane, non a essere letti.
                !inMonth && "opacity-40",
                dropClass(state),
              )}
            >
              <header className="mb-1 flex items-center justify-between px-0.5">
                <span
                  className={cn(
                    "font-mono text-xs",
                    today ? "font-bold text-gold" : "text-t3",
                  )}
                >
                  {day.slice(8)}
                </span>
                <button
                  onClick={() => {
                    if (dnd.swallowClick()) return;
                    onCreate(day);
                  }}
                  aria-label={
                    isPastDay(day)
                      ? `${RECORD_ACTION} il ${day}`
                      : `Aggiungi turno il ${day}`
                  }
                  title={isPastDay(day) ? RECORD_ACTION : undefined}
                  // Sempre visibile, tenue: finché compariva solo al passaggio
                  // del mouse, dal mese non si sapeva come creare un turno.
                  className="focus-gold rounded px-1 text-xs text-t4 transition hover:text-gold group-hover:text-t2 print:hidden"
                >
                  +
                </button>
              </header>
              {closedText ? (
                <p className="mb-1 truncate rounded bg-bg-3 px-1 text-[11px] text-t2">
                  {closedText}
                </p>
              ) : null}

              <div className="flex flex-1 flex-col gap-1">
                {visible.map((shift) => {
                  const counts = shiftCounts(shift);
                  const cancelled = shift.status === "cancelled";
                  // Il fuori turno descrive lavoro già svolto: non si sposta.
                  const draggable = !cancelled && !shift.unplanned;
                  const tone = shiftTone(shift);
                  const clockKinds = clockKindsByShift.get(shift.id) ?? [];
                  return (
                    <button
                      key={shift.id}
                      onClick={() => {
                        if (dnd.swallowClick()) return;
                        onOpen(day, shift);
                      }}
                      {...(!draggable
                        ? {}
                        : dnd.dragProps(
                            {
                              mode: "move",
                              shiftId: shift.id,
                              title: shift.title,
                              sourceDate: shift.date,
                            },
                            shift.title,
                          ))}
                      title={
                        cancelled
                          ? `${shift.title} · annullato: riattivalo dal pannello per spostarlo`
                          : [
                              isDraft(shift)
                                ? isExpiredDraft(shift)
                                  ? EXPIRED_DRAFT_LABEL
                                  : DRAFT_LABEL
                                : undefined,
                              venueOf(shift.venue_id)?.name,
                              shift.title,
                              formatShiftRange(
                                shift.start_time,
                                shift.end_time,
                              ),
                              `${counts.filled}/${counts.total}`,
                            ]
                              .filter(Boolean)
                              .join(" · ")
                      }
                      className={cn(
                        "focus-gold flex items-center gap-1 rounded border-l-2 bg-bg-1 py-0.5 pl-1 pr-0.5 text-left transition hover:bg-bg-2",
                        TONE_BORDER[tone],
                        cancelled && "opacity-50",
                        isDraft(shift) &&
                          !cancelled &&
                          "bg-transparent outline outline-1 -outline-offset-1 outline-dotted outline-t4",
                        draggable && "cursor-grab active:cursor-grabbing",
                        dnd.isSource(shift.id) && "opacity-40",
                      )}
                    >
                      {/* Il bordo sinistro qui dice già la copertura: la sede
                          prende un pallino, che è l'unico spazio rimasto. Il
                          nome sta nel tooltip. */}
                      {venueOf(shift.venue_id) ? (
                        <span
                          aria-hidden
                          className="size-1.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: venueOf(shift.venue_id)!.accent,
                          }}
                        />
                      ) : null}
                      {clockKinds.length > 0 ? (
                        <span
                          aria-label={clockAttentionLabel(clockKinds) ?? undefined}
                          className="flex size-4 shrink-0 items-center justify-center rounded-full bg-warning/15 text-[10px] font-bold text-warning"
                        >
                          !
                        </span>
                      ) : null}
                      <span className="shrink-0 font-mono text-[10px] text-t4">
                        {formatTime(shift.start_time)}
                        {/* Qui c'è posto solo per l'ora d'inizio: senza questo,
                            un 22:00 che finisce alle 04:00 è identico a uno che
                            finisce alle 23:00, nella vista più fitta del prodotto. */}
                        {isOvernightShift(shift.start_time, shift.end_time) ? (
                          <span className="ml-0.5 text-gold">+1</span>
                        ) : null}
                      </span>
                      <span
                        className={cn(
                          "truncate text-[11px] text-t1",
                          cancelled && "line-through",
                        )}
                      >
                        {shift.title}
                      </span>
                    </button>
                  );
                })}
                {/* I turni oltre il terzo non esistono nel DOM: da qui non si
                    aprono e non si trascinano. Il conteggio porta alla settimana
                    di quel giorno, dove ci stanno tutti — finché è testo inerte
                    quei turni sono semplicemente irraggiungibili. */}
                {hidden > 0 ? (
                  <button
                    onClick={() => {
                      if (dnd.swallowClick()) return;
                      onOpenDay(day);
                    }}
                    className="focus-gold rounded pl-1 text-left text-[10px] text-t4 transition hover:text-gold print:hidden"
                  >
                    +{hidden} altr{hidden === 1 ? "o" : "i"}
                  </button>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>

      <CoverageLegend dragHint={DRAG_HINT_DAYS} />
    </div>
  );
}

function ShiftCell({
  shift,
  clockKinds,
  accent,
  venueName,
  onOpen,
}: {
  shift: ShiftWithAssignees;
  clockKinds: ClockAttentionKind[];
  /** Il colore della sede. Assente con una sede sola. */
  accent?: string;
  venueName?: string;
  onOpen: () => void;
}) {
  const dnd = useShiftDrag();
  const cancelled = shift.status === "cancelled";
  const draft = isDraft(shift);
  const expiredDraft = isExpiredDraft(shift);
  // Il fuori turno descrive lavoro già svolto: non si sposta (C06).
  const draggable = !cancelled && !shift.unplanned;
  const tone = shiftTone(shift);
  const { filled, total, short } = shiftCounts(shift);
  const people = shift.shift_assignments.filter((a) =>
    isActiveAssignment(a.status)
  );

  // Il dettaglio per ruolo sta nel tooltip: in una cella larga un settimo di
  // schermo non ci sta, ma è quello che dice *chi* manca — ed è l'unica cosa
  // che la vecchia pagina Copertura avesse in più di questa griglia.
  const roles = shiftCoverage(shift)
    .rows.map((r) => `${r.role} ${r.covered}/${r.required}`)
    .join(" · ");
  const hint = cancelled
    ? "Turno annullato: riattivalo dal pannello per spostarlo."
    : [venueName, roles].filter(Boolean).join(" · ") || undefined;

  return (
    <button
      onClick={() => {
        if (dnd.swallowClick()) return;
        onOpen();
      }}
      // Un turno annullato non si trascina: `notify_on_shift_change` salta i
      // turni cancellati, quindi spostarlo non avviserebbe nessuno — e chi lo
      // ha spostato non lo saprebbe.
      {...(!draggable
        ? {}
        : dnd.dragProps(
            {
              mode: "move",
              shiftId: shift.id,
              title: shift.title,
              sourceDate: shift.date,
            },
            shift.title,
          ))}
      title={hint}
      // Il bordo sinistro dice la **copertura**, come nella vista mese: è la cosa
      // che si cerca scorrendo una griglia, ed è l'unica che cambia il da farsi.
      // Fino al 14/09/2026 qui lo prendeva la sede, e lo stesso colore voleva
      // dire due cose diverse a seconda della vista aperta. La sede ha il suo
      // supporto sotto: pallino più nome.
      className={cn(
        // Niente bordo dorato al passaggio del mouse: colorerebbe **tutti** i
        // lati, compreso quello sinistro, cioè spegnerebbe il segnale della
        // copertura proprio mentre ci si sta lavorando. Basta il fondo.
        "focus-gold rounded-lg border border-l-[3px] p-2 text-left transition",
        cancelled
          ? "border-border bg-bg-1 opacity-50"
          : draft
            ? // La bozza è un turno «fantasma»: fondo vuoto e bordo a puntini.
              // Il tratteggio resta all'assenza.
              "border-dotted border-t4 bg-transparent hover:bg-bg-2"
            : "border-border-2 bg-bg-1 hover:bg-bg-2",
        draggable && "cursor-grab active:cursor-grabbing",
        // Dopo il colore di bordo generico, sennò `cn()` lo considera vinto.
        TONE_BORDER[tone],
        dnd.isSource(shift.id) && "opacity-40",
      )}
    >
      <p
        className={cn(
          "truncate text-xs font-semibold text-t1",
          cancelled && "line-through",
        )}
      >
        {shift.title}
      </p>
      <p className="mt-0.5 font-mono text-[11px] text-t3">
        {formatShiftRange(shift.start_time, shift.end_time)}
      </p>
      {/* La sede, da quando il bordo dice la copertura: pallino come appiglio e
          nome come verità, che è l'unica coppia che sopravvive alla stampa in
          bianco e nero. */}
      {venueName ? (
        <p className="mt-0.5 flex items-center gap-1">
          <span
            aria-hidden
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <span className="truncate text-[10px] text-t4">{venueName}</span>
        </p>
      ) : null}
      {!cancelled && people.length > 0 ? (
        <div className="mt-2 flex flex-col gap-1">
          {people.slice(0, 2).map((a) => (
            <span
              key={a.id}
              className="flex min-w-0 items-center gap-1.5"
              title={a.staff_member?.display_name}
            >
              <PersonAvatar
                personId={a.staff_member?.person_id}
                name={a.staff_member?.display_name ?? "Persona"}
                size={20}
              />
              <span className="truncate text-[11px] text-t2">
                {a.staff_member?.display_name ?? "Persona"}
              </span>
            </span>
          ))}
          {people.length > 2 ? (
            <span className="text-[10px] text-t4">
              +{people.length - 2}{" "}
              {people.length - 2 === 1 ? "altra persona" : "altre persone"}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {cancelled ? (
          <Pill tone="error">Annullato</Pill>
        ) : draft ? (
          <Pill tone={expiredDraft ? "error" : "neutral"}>
            {expiredDraft ? EXPIRED_DRAFT_LABEL : DRAFT_LABEL}
          </Pill>
        ) : short ? (
          // Chi manca lo dice, chi è a posto si limita a contare: il verde su
          // ogni cella della settimana copriva di rumore le due che servono.
          <Pill tone="warning">
            {total - filled === 1 ? "Manca 1" : `Mancano ${total - filled}`}
          </Pill>
        ) : (
          <Pill tone="neutral">
            {filled}/{total}
          </Pill>
        )}
        {clockKinds.length > 0 && !cancelled ? (
          <Pill tone="warning">{clockAttentionLabel(clockKinds)}</Pill>
        ) : null}
      </div>
    </button>
  );
}

/** Carica un turno per id e lo consegna una volta sola. Nessuna UI. */
function DeepLinkedShift({
  id,
  onResolved,
}: {
  id: string;
  onResolved: (shift: Shift) => void;
}) {
  const { data } = useShift(id);
  useEffect(() => {
    if (data) onResolved(data);
    // `onResolved` azzera il parametro che smonta questo componente: non serve
    // (né si vuole) rieseguire l'effetto se l'identità della callback cambia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  return null;
}

