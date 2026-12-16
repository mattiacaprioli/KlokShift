import { useRef, useState, type ReactNode } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable, ScrollView, Text, View } from "@/tw";
import { Avatar } from "@/components/ui/Avatar";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { MoreRow } from "@/components/ui/MoreRow";
import { Card } from "@/components/ui/Card";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Icon, type IconName } from "@/components/ui/Icon";
import { InfoRow } from "@/components/ui/InfoRow";
import { EmptyState } from "@/components/ui/EmptyState";
import { GoldButton } from "@/components/ui/GoldButton";
import { Mono } from "@/components/ui/Mono";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { QueryError } from "@/components/ui/QueryError";
import { Pill } from "@/components/ui/Pill";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { useToast } from "@/providers/Toast";
import { cn } from "@/lib/cn";
import {
  formatBreakMinutes,
  formatDate,
  formatHours,
  formatShiftRange,
  isShiftOver,
  shiftStartsAt,
  shiftEndsAt,
  shiftCountedHours,
  toDateString,
  type ShiftBreak,
} from "@/lib/format";
import { userErrorMessage } from "@/lib/errors";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import {
  useDeleteShift,
  useShift,
  useUpdateShiftStatus,
} from "@/features/shifts/hooks";
import {
  DRAFT_DELETED_TOAST,
  DRAFT_DELETE_LABEL,
  DRAFT_DELETE_MESSAGE,
  DRAFT_DELETE_TITLE,
  DRAFT_EXPIRED_NOTE,
  DRAFT_LABEL,
  EXPIRED_DRAFT_LABEL,
  PUBLISH_ONE,
  PUBLISH_ONE_ERROR,
  PUBLISH_ONE_SKIPPED,
  PUBLISH_ONE_TITLE,
  RECORD_DRAFT,
  RECORD_DRAFT_DONE_TOAST,
  RECORD_DRAFT_MESSAGE,
  RECORD_DRAFT_TITLE,
  isDraft,
  isExpiredDraft,
  publishOneMessage,
  publishRecipients,
  publishedToast,
} from "@/features/shifts/drafts";
import { RECORDED_LABEL, isRecordedShift } from "@/features/shifts/recorded";
import { ADD_WORKER_LABEL } from "@/features/assignments/addWorker";
import { AddShiftWorkerModal } from "@/features/assignments/AddShiftWorkerModal";
import { useStartConversation } from "@/features/chat/hooks";
import {
  usePublishShifts,
  useRecordDraftAsDone,
  useSetAssignmentPresence,
  useShiftAssignments,
  useShiftRoleRequirements,
} from "@/features/assignments/hooks";
import { usePendingRequestsForShift } from "@/features/changeRequests/hooks";
import { isWorked } from "@/features/assignments/hours";
import { computeCoverage } from "@/features/assignments/coverage";
import { ASSIGNMENT_STATUS_LABEL } from "@/features/assignments/status";
import { useMyRosterIds } from "@/features/assignments/useMyRoster";
import { SaveTemplateModal } from "@/features/shiftTemplates/SaveTemplateModal";
import { templateFromShift } from "@/features/shiftTemplates/template";
import { ManagerClockReview } from "@/features/clock/ManagerClockReview";
import { useApproveClockRecords } from "@/features/clock/hooks";
import { LiveClockLine } from "@/features/clock/LiveClockLine";
import {
  liveClockStatusIn,
  type LiveClockStatus,
} from "@/features/clock/live";
import { useNow } from "@/lib/useNow";
import {
  effectiveClockTimes,
  hoursAreClocked,
  isRegularPendingClock,
  presenceToVerify,
} from "@/features/clock/hours";
import { effectiveClockMethod } from "@/features/clock/methods";
import type { AssignmentWithStaff } from "@/features/assignments/api";
import type { Enums } from "@/types/database";
import { useColors } from "@/lib/theme";

/** Stato a tutta pagina con back circolare + contenuto centrato (loading/errore/non trovato). */
function GuardScreen({ children }: { children: ReactNode }) {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-bg-0" style={{ paddingTop: insets.top + 8 }}>
      <View className="px-5">
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          className="h-12 w-12 items-center justify-center rounded-full border border-border-2 bg-bg-2"
        >
          <Icon name="chevL" size={22} color={colors.t1} />
        </Pressable>
      </View>
      <View className="flex-1 items-center justify-center px-6">{children}</View>
    </View>
  );
}

/** Cosa si sceglie nel «⋯» del turno; si apre a pannello chiuso. */
type MoreAction = "template" | "delete" | "cancel" | "reopen" | "restore";

const MORE_STATUS_ROW: Record<
  Exclude<MoreAction, "template">,
  { icon: IconName; title: string; subtitle: string; danger?: boolean }
> = {
  delete: {
    icon: "close",
    title: DRAFT_DELETE_LABEL,
    subtitle: "È una bozza: nessuno l'ha vista, quindi non parte nessun avviso.",
    danger: true,
  },
  cancel: {
    icon: "close",
    title: "Annulla turno",
    subtitle: "Chi è assegnato riceve un avviso. Potrai ripristinarlo.",
    danger: true,
  },
  reopen: {
    icon: "calendar",
    title: "Riapri turno",
    subtitle: "Torna aperto come prima.",
  },
  restore: {
    icon: "calendar",
    title: "Ripristina turno",
    subtitle: "Torna in agenda per chi era assegnato.",
  },
};

const SHIFT_STATUS_LABEL: Record<Enums<"shift_status">, string> = {
  open: "Aperto",
  closed: "Chiuso",
  cancelled: "Annullato",
};

/** Riga staff assegnato a un turno interno (vista ristoratore). */
function AssignedRow({
  assignment,
  onPress,
  onMessage,
  changeRequested,
  live,
}: {
  assignment: AssignmentWithStaff;
  onPress?: () => void;
  onMessage?: () => void;
  /** Tipo della richiesta aperta, se c'è: si legge e si decide in chat. */
  changeRequested?: Enums<"change_request_kind">;
  /** La timbratura dal vivo, a turno in corso. */
  live?: LiveClockStatus | null;
}) {
  const colors = useColors();
  const sm = assignment.staff_member;
  const name = sm?.display_name ?? "Persona";
  return (
    <Card className="rounded-3xl border-border-2 p-4" onPress={onPress}>
      <View className="flex-row items-center gap-3">
        <Avatar uri={sm?.waiter?.avatar_url ?? undefined} name={name} size={44} />
        <View className="flex-1">
          <View className="flex-row items-center gap-1.5">
            <Text className="text-base font-sans-bold text-t1">{name}</Text>
            {sm?.waiter_id ? (
              <Icon name="verified" size={15} color={colors.gold} />
            ) : null}
          </View>
          <Text className="text-xs text-t3">
            {assignment.role?.name ?? "Ruolo da assegnare"}
          </Text>
          {/* Il motivo facoltativo di «Non posso», finché la riga è rifiutata. */}
          {assignment.status === "declined" && assignment.decline_reason ? (
            <Text className="text-xs text-t3" numberOfLines={2}>
              «{assignment.decline_reason}»
            </Text>
          ) : null}
          {changeRequested ? (
            <Text className="text-xs font-sans-semibold text-gold">
              {changeRequested === "hours"
                ? "Ha chiesto un altro orario"
                : "Ha chiesto il cambio"}{" "}
              · rispondi in chat
            </Text>
          ) : null}
          {live ? <LiveClockLine status={live} /> : null}
        </View>
        <Pill
          label={ASSIGNMENT_STATUS_LABEL[assignment.status]}
          variant={assignment.status === "declined" ? "cancelled" : "neutral"}
        />
        {onMessage ? (
          <Pressable
            hitSlop={8}
            onPress={onMessage}
            className="h-10 w-10 items-center justify-center rounded-full border border-border-2 bg-bg-2"
          >
            <Icon name="message" size={16} color={colors.gold} />
          </Pressable>
        ) : null}
        {onPress ? <Icon name="chevR" size={18} color={colors.t3} /> : null}
      </View>
    </Card>
  );
}

/**
 * Riga presenza per un turno interno concluso: presente/assente + ore effettive.
 *
 * ⚠️ `locked` è la riga **propria** di un collaboratore. Il database non gli
 * lascia decidere di sé stesso (`record_attendance` solleva `not_allowed` su una
 * riga che è sua, se non è il titolare): senza questo ramo i bottoni ci sono, si
 * toccano e rispondono con un errore. Il titolare non è mai `locked` — le
 * proprie ore le scrive lui, nessun altro lo farà. Anche quando `locked` è
 * falso un rifiuto del DB si mostra: la UI non offre ciò che sa non funzionare,
 * ma non è lei a decidere.
 */
function PresenceRow({
  assignment,
  plannedHours,
  shiftBreak,
  shiftId,
  clocked,
  scheduledInAt,
  scheduledOutAt,
  locked,
  unplanned,
}: {
  assignment: AssignmentWithStaff;
  plannedHours: number;
  shiftBreak: ShiftBreak;
  shiftId: string;
  /**
   * Le ore passano dalla timbratura: si correggono entrata e uscita, non il
   * numero, che con la timbratura resterebbe fuori dal consuntivo.
   */
  clocked: boolean;
  scheduledInAt: Date;
  scheduledOutAt: Date;
  locked?: boolean;
  /** Turno nato da una timbratura senza turno. */
  unplanned?: boolean;
}) {
  const colors = useColors();
  const presence = useSetAssignmentPresence(shiftId);
  const toast = useToast();
  const sm = assignment.staff_member;
  const name = sm?.display_name ?? "Persona";
  const present = isWorked(assignment.status);
  // Doveva timbrare e non l'ha fatto: «Presente» sarebbe solo il valore
  // iniziale, e le ore non contano. Si decide nella card qui sotto.
  const toVerify = presenceToVerify(assignment, clocked);
  const effective = present ? (assignment.worked_hours ?? plannedHours) : 0;

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(plannedHours);

  function onError(e: unknown) {
    toast.show(userErrorMessage(e, "Impossibile salvare. Riprova."), "error");
  }
  function setPresent(p: boolean) {
    presence.mutate(
      { id: assignment.id, status: p ? "confirmed" : "no_show" },
      { onError }
    );
    if (!p) setEditing(false);
  }
  function step(delta: number) {
    setDraft((d) => Math.max(0, Math.min(24, Math.round((d + delta) * 2) / 2)));
  }
  function saveHours() {
    presence.mutate(
      { id: assignment.id, worked_hours: draft },
      { onSuccess: () => setEditing(false), onError }
    );
  }
  function resetPlanned() {
    presence.mutate(
      { id: assignment.id, worked_hours: null },
      { onSuccess: () => setEditing(false), onError }
    );
  }

  return (
    <Card className="rounded-3xl border-border-2 p-4">
      <View className="flex-row items-center gap-3">
        <Avatar uri={sm?.waiter?.avatar_url ?? undefined} name={name} size={44} />
        <View className="flex-1">
          <View className="flex-row items-center gap-1.5">
            <Text className="text-base font-sans-bold text-t1">{name}</Text>
            {locked ? <Pill label="Tu" variant="tag" /> : null}
          </View>
          <Text className="text-sm text-t3">
            {assignment.role?.name ?? "Ruolo da assegnare"}
          </Text>
        </View>
        {toVerify ? (
          <Pill label="Da verificare" variant="pending" />
        ) : locked ? (
          <Pill
            label={ASSIGNMENT_STATUS_LABEL[assignment.status]}
            variant={present ? "accepted" : "cancelled"}
          />
        ) : (
        <View className="flex-row overflow-hidden rounded-full border border-border">
          <Pressable
            disabled={presence.isPending}
            onPress={() => setPresent(true)}
            className={cn("px-3.5 py-2", present && "bg-gold-fill")}
          >
            <Text
              className={cn(
                "text-sm font-sans-semibold",
                present ? "text-gold-ink" : "text-t3"
              )}
            >
              Presente
            </Text>
          </Pressable>
          <Pressable
            disabled={presence.isPending}
            onPress={() => setPresent(false)}
            className={cn("px-3.5 py-2", !present && "bg-error")}
          >
            <Text
              className="text-sm font-sans-semibold"
              style={{ color: !present ? colors.white : colors.t3 }}
            >
              Assente
            </Text>
          </Pressable>
        </View>
        )}
      </View>

      <ManagerClockReview
        assignment={assignment}
        clocked={clocked}
        scheduledInAt={scheduledInAt}
        scheduledOutAt={scheduledOutAt}
        plannedHours={plannedHours}
        shiftBreak={shiftBreak}
        locked={locked}
        unplanned={unplanned}
        onMarkAbsent={() => setPresent(false)}
      />

      {locked ? (
        <View className="mt-3 border-t border-border pt-3">
          <View className="flex-row items-center gap-2">
            <Icon name="clock" size={15} color={colors.t3} />
            <Text className="text-sm text-t2">{assignment.worked_hours == null ? "Ore del turno" : "Ore corrette"}: {formatHours(effective)}</Text>
          </View>
          <Text className="mt-1.5 text-xs leading-4 text-t3">
            Le tue presenze e le tue ore le segna chi ha il permesso Ore su
            questa sede.
          </Text>
        </View>
      ) : null}

      {present && !locked && !clocked ? (
        <View className="mt-3 border-t border-border pt-3">
          {!editing ? (
            <Pressable
              onPress={() => {
                setDraft(effective);
                setEditing(true);
              }}
              className="flex-row items-center justify-between"
            >
              <View className="flex-row items-center gap-2">
                <Icon name="clock" size={15} color={colors.t3} />
                <Text className="text-sm text-t2">{assignment.worked_hours == null ? "Ore del turno" : "Ore corrette"}: {formatHours(effective)}</Text>
                {assignment.worked_hours != null ? (
                  <Text className="text-[11px] text-t4">· modificate</Text>
                ) : null}
              </View>
              <Text className="text-sm font-sans-semibold text-gold">Modifica</Text>
            </Pressable>
          ) : (
            <View className="gap-3">
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-t2">Ore effettive</Text>
                <View className="flex-row items-center gap-4">
                  <Pressable
                    onPress={() => step(-0.5)}
                    hitSlop={8}
                    className="h-9 w-9 items-center justify-center rounded-full border border-border-2 bg-bg-2"
                  >
                    <Text className="text-lg text-t1">−</Text>
                  </Pressable>
                  <Text className="w-16 text-center font-sans-semibold text-base text-t1">
                    {formatHours(draft)}
                  </Text>
                  <Pressable
                    onPress={() => step(0.5)}
                    hitSlop={8}
                    className="h-9 w-9 items-center justify-center rounded-full border border-border-2 bg-bg-2"
                  >
                    <Text className="text-lg text-t1">+</Text>
                  </Pressable>
                </View>
              </View>
              <View className="flex-row gap-2.5">
                <Pressable
                  disabled={presence.isPending}
                  onPress={resetPlanned}
                  className="flex-1 items-center rounded-2xl border border-border-2 py-2.5"
                >
                  <Text className="text-sm font-sans-semibold text-t2">
                    Usa ore del turno
                  </Text>
                </Pressable>
                <Pressable
                  disabled={presence.isPending}
                  onPress={saveHours}
                  className="flex-1 items-center rounded-2xl bg-gold-fill py-2.5"
                >
                  <Text className="text-sm font-sans-semibold text-gold-ink">
                    Salva
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      ) : null}
    </Card>
  );
}

export default function ShiftDetailScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const toast = useToast();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const startConversation = useStartConversation();
  // Chi gestisce può essere in turno: la propria riga si riconosce, e su di essa
  // presenze e ore sono del titolare e non del collaboratore.
  const myRoster = useMyRosterIds();
  const { authority, can, venues, canUseOperations } = useOwnerVenues();
  // A turno in corso l'etichetta «In ritardo» scatta a un'ora precisa.
  const now = useNow();

  const shiftQuery = useShift(id);
  const shift = shiftQuery.data ?? null;
  const assignmentsQuery = useShiftAssignments(id);
  const assignments = assignmentsQuery.data ?? [];
  const roleReqsQuery = useShiftRoleRequirements(id);
  const roleRequirements = roleReqsQuery.data ?? [];

  // Chi ha chiesto di essere sostituito. La decisione si prende in chat, dove
  // c'è il motivo: qui è solo il segnale che da qualche parte c'è una risposta
  // da dare — senza, il titolare la vedrebbe solo se apre il thread.
  const requestedByAssignment = new Map(
    (usePendingRequestsForShift(id).data ?? [])
      .filter((r) => !!r.assignment_id)
      .map((r) => [r.assignment_id as string, r.kind])
  );

  const statusMutation = useUpdateShiftStatus(id);
  const deleteMutation = useDeleteShift(id);
  const recordDraft = useRecordDraftAsDone();
  const publish = usePublishShifts();
  const [publishVisible, setPublishVisible] = useState(false);
  const [deleteVisible, setDeleteVisible] = useState(false);
  const [recordVisible, setRecordVisible] = useState(false);
  const approveRegular = useApproveClockRecords();
  const busy =
    statusMutation.isPending ||
    deleteMutation.isPending ||
    recordDraft.isPending ||
    publish.isPending;
  const [cancelVisible, setCancelVisible] = useState(false);
  const [restoreVisible, setRestoreVisible] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  // Il «⋯» della testata: le azioni che servono ogni tanto (oggi «Salva come
  // modello»), come «Altre azioni» in Turni e il «⋯» della dashboard.
  const [moreOpen, setMoreOpen] = useState(false);
  const afterMore = useRef<MoreAction | null>(null);
  const [addingWorker, setAddingWorker] = useState(false);

  function onCancelShift() {
    statusMutation.mutate("cancelled", {
      onSuccess: () => {
        setCancelVisible(false);
        toast.show("Turno annullato");
      },
      onError: (e) => {
        setCancelVisible(false);
        toast.show(userErrorMessage(e, "Operazione non riuscita."), "error");
      },
    });
  }

  function onDeleteDraft() {
    deleteMutation.mutate(undefined, {
      onSuccess: () => {
        setDeleteVisible(false);
        toast.show(DRAFT_DELETED_TOAST);
        router.back();
      },
      onError: (e) => {
        setDeleteVisible(false);
        toast.show(userErrorMessage(e, "Operazione non riuscita."), "error");
      },
    });
  }

  function onPublish() {
    publish.mutate(
      { shiftIds: [id], notify: true },
      {
        onSuccess: (result) => {
          setPublishVisible(false);
          if (result.published === 0) toast.show(PUBLISH_ONE_SKIPPED, "error");
          else toast.show(publishedToast(result.published));
        },
        onError: (e) => {
          setPublishVisible(false);
          toast.show(userErrorMessage(e, PUBLISH_ONE_ERROR), "error");
        },
      }
    );
  }

  function onRecordDraft() {
    recordDraft.mutate(id, {
      onSuccess: () => {
        setRecordVisible(false);
        toast.show(RECORD_DRAFT_DONE_TOAST);
      },
      onError: (e) => {
        setRecordVisible(false);
        toast.show(userErrorMessage(e, "Operazione non riuscita."), "error");
      },
    });
  }

  function onRestoreShift() {
    statusMutation.mutate("open", {
      onSuccess: () => {
        setRestoreVisible(false);
        toast.show("Turno ripristinato");
      },
      onError: (e) => {
        setRestoreVisible(false);
        toast.show(userErrorMessage(e, "Operazione non riuscita."), "error");
      },
    });
  }

  function onChangeShiftStatus(status: Enums<"shift_status">) {
    statusMutation.mutate(status, {
      onSuccess: () => toast.show("Turno aggiornato"),
      onError: (e) =>
        toast.show(userErrorMessage(e, "Operazione non riuscita."), "error"),
    });
  }

  /** La chat si apre con la **persona** (`workspace_members.id`), non con la riga di sede. */
  function onMessage(memberId: string) {
    startConversation.mutate(
      { memberId },
      {
        onSuccess: (conv) => router.push(`/(manager)/chat/${conv.id}`),
        onError: (e) =>
          toast.show(
            userErrorMessage(e, "Impossibile aprire la chat. Riprova."),
            "error"
          ),
      }
    );
  }

  if (shiftQuery.isLoading) {
    return (
      <GuardScreen>
        <ActivityIndicator color={colors.gold} />
      </GuardScreen>
    );
  }

  if (shiftQuery.isError) {
    return (
      <GuardScreen>
        <QueryError onRetry={() => shiftQuery.refetch()} />
      </GuardScreen>
    );
  }

  if (!shift) {
    return (
      <GuardScreen>
        <EmptyState
          title="Turno non trovato"
          subtitle="Questo turno non è più disponibile."
        />
      </GuardScreen>
    );
  }

  // A turno finito (non a mezzanotte) si passa dalla vista "staff assegnato"
  // a quella delle presenze.
  const isPast = isShiftOver(shift);
  // Anche da un turno passato o annullato: «come venerdì scorso» è proprio il
  // caso. Il fuori turno no: non è stato pianificato.
  const canSaveTemplate = !shift.unplanned && can(shift.venue_id, "can_manage_shifts");
  /**
   * L'azione sullo stato del turno, nel «⋯» (22/11): annullare ed eliminare
   * tolgono il turno a tutti e non devono stare a un tocco distratto in mezzo
   * alla pagina; «Modifica» invece resta in vista, è l'azione di tutti i giorni.
   * Il fuori turno non si annulla né si elimina (C06); un turno già svolto non
   * si annulla (le ore sono lavorate), come sulla dashboard.
   */
  const statusAction: MoreAction | null = shift.unplanned
    ? null
    : isDraft(shift) && shift.status === "open"
      ? "delete"
      : shift.status === "open"
        ? isPast
          ? null
          : "cancel"
        : shift.status === "closed"
          ? "reopen"
          : "restore";
  const showTemplate = canSaveTemplate && !roleReqsQuery.isPending;
  // Una bozza già finita non ha presenze: nessuno l'ha mai vista, e le azioni
  // sulle ore (presenze, timbrature, sostituti) il database le rifiuta.
  const presenceMode = isPast && !isDraft(shift);
  // Il promemoria «Turni da pubblicare» porta qui: deve potersi fare da qui.
  // Stesso permesso di «Pubblica» in Turni; il database lo ricontrolla.
  const canPublish =
    isDraft(shift) &&
    !isExpiredDraft(shift) &&
    !shift.unplanned &&
    shift.status !== "cancelled" &&
    canUseOperations &&
    can(shift.venue_id, "can_manage_shifts");
  // A turno in corso chi gestisce vede chi è entrato: le timbrature le legge
  // chi ha Turni o Ore (la RLS), per gli altri l'assenza sembrerebbe un ritardo.
  const showLiveClock =
    !isPast &&
    now >= shiftStartsAt(shift.date, shift.start_time) &&
    (can(shift.venue_id, "can_manage_shifts") ||
      can(shift.venue_id, "can_view_hours"));
  const plannedHours = shiftCountedHours(shift);
  // A consuntivo si segna solo chi il turno l'ha accettato: un rifiuto non è
  // un'assenza, e nella riga presenza si leggerebbe come tale.
  const presenceRows = assignments.filter((a) => a.status !== "declined");
  // La propria riga, quando le proprie ore non sono mie da scrivere: il
  // collaboratore (`authority !== 'owner'`). Anche sulle righe altrui serve il
  // permesso Ore della sede.
  const isPresenceLocked = (a: AssignmentWithStaff) =>
    !can(shift.venue_id, "can_view_hours") ||
    (myRoster.has(a.venue_member_id) && authority !== "owner");
  const approvableClocks = presenceRows.filter(
    (a) =>
      !isPresenceLocked(a) &&
      a.clock != null &&
      a.attendance_reviewed_at == null &&
      effectiveClockTimes(a.clock).outAt != null
  );
  // In blocco solo chi ha fatto le ore del turno: chi si è discostato resta da
  // guardare riga per riga. Con una sola timbratura basta il suo pulsante.
  const regularClocks = approvableClocks.filter((a) =>
    isRegularPendingClock(shift, a)
  );
  const showApproveRegular =
    presenceMode && regularClocks.length > 0 && approvableClocks.length > 1;

  function onApproveRegular() {
    approveRegular.mutate(
      regularClocks.map((a) => a.id),
      {
        onSuccess: () => toast.show("Timbrature in orario approvate"),
        onError: (error) =>
          toast.show(
            userErrorMessage(error, "Impossibile approvare le ore."),
            "error"
          ),
      }
    );
  }
  const staffRows = presenceMode ? presenceRows : assignments;
  // Il sostituto che nessuno aveva segnato: lo aggiunge chi ha Ore, a turno
  // finito. Il fuori turno è di chi ha timbrato, l'annullato non ha presenze.
  const canAddWorker =
    presenceMode &&
    canUseOperations &&
    can(shift.venue_id, "can_view_hours") &&
    !shift.unplanned &&
    shift.status !== "cancelled";
  const roleCoverage = computeCoverage(
    roleRequirements.map((r) => ({
      role_id: r.role_id,
      role: r.role?.name ?? "Ruolo",
      count: r.count,
    })),
    assignments.map((a) => ({ status: a.status, role_id: a.role_id }))
  );

  return (
    <View className="flex-1 bg-bg-0">
      <View className="shrink-0 px-5 pb-6" style={{ paddingTop: insets.top + 8 }}>
        <ScreenHeader
          eyebrow="Turno"
          title={shift.title}
          right={
            <View className="flex-row items-center gap-2">
              {/* Un turno finito non è più «Aperto», come sulla dashboard. */}
              {shift.status === "open" && isPast ? (
                <Pill label="Concluso" variant="closed" />
              ) : (
                <Pill
                  label={SHIFT_STATUS_LABEL[shift.status]}
                  variant={shift.status}
                />
              )}
              {showTemplate || statusAction ? (
                <Pressable
                  onPress={() => setMoreOpen(true)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Altre azioni"
                  className="h-11 w-11 items-center justify-center rounded-full border border-border-2 bg-bg-2"
                >
                  <Icon name="more" size={20} color={colors.t1} />
                </Pressable>
              ) : null}
            </View>
          }
        />
      </View>

      <ScrollView
        className="flex-1 bg-bg-0"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: insets.bottom + 48,
        }}
      >
        <Card className="rounded-3xl border-border-2 px-5 py-1">
          <InfoRow
            first
            label="Quando"
            value={`${formatDate(shift.date)} · ${formatShiftRange(
              shift.start_time,
              shift.end_time
            )}`}
          />
          {shift.break_minutes > 0 ? (
            <InfoRow
              label="Pausa"
              value={`${formatBreakMinutes(shift.break_minutes)} · ${
                shift.break_paid ? "retribuita" : "non retribuita"
              }`}
            />
          ) : null}
          <InfoRow
            label="Team"
            value={`${assignments.length} assegnat${assignments.length === 1 ? "o" : "i"}`}
          />
        </Card>

        {isDraft(shift) ? (
          <View className="mt-3 gap-2">
            <Pill
              label={isExpiredDraft(shift) ? EXPIRED_DRAFT_LABEL : DRAFT_LABEL}
              variant={isExpiredDraft(shift) ? "cancelled" : "tag"}
            />
            {isExpiredDraft(shift) ? (
              <Text className="text-xs leading-4 text-t3">
                {DRAFT_EXPIRED_NOTE}
              </Text>
            ) : null}
          </View>
        ) : null}

        {isRecordedShift(shift) && shift.recorded_at ? (
          <Text className="mt-3 text-xs leading-4 text-t3">
            {RECORDED_LABEL} il {formatDate(toDateString(new Date(shift.recorded_at)))}:
            non era stato pianificato, e nessuno ha dovuto confermarlo.
          </Text>
        ) : null}

        {shift.description ? (
          <View className="mt-6">
            <Mono className="mb-2">Descrizione</Mono>
            <Text className="text-sm leading-5 text-t2">{shift.description}</Text>
          </View>
        ) : null}

        {/* Azioni turno. Il fuori turno descrive lavoro già svolto: non si
            annulla e non si modifica (C06); se è sbagliato si annulla la
            timbratura, dalle presenze qui sotto.
            «Chiudi turno» non c'è più (26/10/2026): era un avanzo del
            marketplace — chiudeva le candidature — e accanto ad «Annulla» non
            si capiva cosa facesse. La dashboard non l'ha mai avuto. I turni
            chiusi prima restano riapribili. */}
        <View className="mt-6 gap-2.5">
          {canPublish ? (
            <GoldButton
              label={PUBLISH_ONE}
              disabled={busy || assignmentsQuery.isPending}
              onPress={() => setPublishVisible(true)}
            />
          ) : null}

          {!isPast && !shift.unplanned && shift.status !== "cancelled" ? (
            <Pressable
              disabled={busy}
              onPress={() => router.push(`/(manager)/shift/edit/${id}`)}
              className="items-center rounded-2xl border border-border-2 bg-bg-2 py-3.5"
            >
              <Text className="text-sm font-sans-semibold text-gold">
                Modifica turno
              </Text>
            </Pressable>
          ) : null}

          {/* In fondo: l'azione che toglie il turno a tutti non è la prima che
              si incontra. */}
          {/* Una bozza scaduta non si è mai vista né è mai partita: si registra
              come fatta (chi ha «Ore») o si elimina. */}
          {isExpiredDraft(shift) &&
          assignments.some(
            (a) => a.status === "assigned" || a.status === "confirmed"
          ) &&
          !shift.unplanned &&
          shift.status !== "cancelled" &&
          canUseOperations &&
          can(shift.venue_id, "can_view_hours") ? (
            <Pressable
              disabled={busy}
              onPress={() => setRecordVisible(true)}
              className="items-center rounded-2xl border border-border-2 bg-bg-2 py-3.5"
            >
              <Text className="text-sm font-sans-semibold text-gold">
                {RECORD_DRAFT}
              </Text>
            </Pressable>
          ) : null}

        </View>

        {roleRequirements.length > 0 ? (
          <View className="mt-8 gap-3">
            <Mono>Copertura</Mono>
            {roleCoverage.rows.map((row) => {
              const short = row.required - row.covered;
              return (
                <View
                  key={row.role}
                  className="gap-2 rounded-2xl border border-border bg-bg-card px-4 py-3"
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-sm font-sans-semibold text-t1">
                      {row.role}
                    </Text>
                    {short > 0 ? (
                      <Pill label={`manca ${short}`} variant="pending" icon="alert" />
                    ) : (
                      <Text className="text-sm font-sans-semibold text-success">
                        Completo
                      </Text>
                    )}
                  </View>
                  <ProgressBar
                    progress={
                      row.required > 0
                        ? Math.min(1, row.covered / row.required)
                        : 0
                    }
                  />
                  <Text className="text-xs text-t3">
                    {row.covered}/{row.required} coperti
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}

        <View className="mt-8 gap-3">
          <Mono>{presenceMode ? "Presenze" : "Chi lavora"}</Mono>
            {presenceMode ? (
              <Text className="-mt-1 text-xs text-t3">
                Segna chi ha svolto il turno e correggi le ore se serve.
              </Text>
            ) : null}
            {showApproveRegular ? (
              <GoldButton
                label={
                  approveRegular.isPending
                    ? "Attendere…"
                    : `Approva le timbrature in orario (${regularClocks.length})`
                }
                size="sm"
                disabled={approveRegular.isPending}
                onPress={onApproveRegular}
              />
            ) : null}
            {assignmentsQuery.isError ? (
              <QueryError
                onRetry={() => assignmentsQuery.refetch()}
                subtitle="Non siamo riusciti a caricare le persone del turno. Riprova."
              />
            ) : staffRows.length === 0 ? (
              <EmptyState
                title={presenceMode ? "Nessuna presenza" : "Nessuno assegnato"}
                subtitle={
                  presenceMode
                    ? assignments.length > 0
                      ? "Chi era assegnato ha rifiutato il turno."
                      : "Su questo turno non era segnato nessuno."
                    : "In questo turno non c'è ancora nessuno."
                }
              />
            ) : presenceMode ? (
              presenceRows.map((a) => (
                <PresenceRow
                  key={a.id}
                  assignment={a}
                  plannedHours={plannedHours}
                  shiftBreak={shift}
                  shiftId={id}
                  clocked={hoursAreClocked(
                    a,
                    effectiveClockMethod(
                      a.staff_member?.clock_method ?? null,
                      venues.find((v) => v.id === shift.venue_id)?.clock_method ??
                        "manual"
                    )
                  )}
                  scheduledInAt={shiftStartsAt(shift.date, shift.start_time)}
                  scheduledOutAt={shiftEndsAt(
                    shift.date,
                    shift.start_time,
                    shift.end_time
                  )}
                  locked={isPresenceLocked(a)}
                  unplanned={shift.unplanned}
                />
              ))
            ) : (
              assignments.map((a) => {
                // La scheda di organico si apre per chiunque, anche per sé; la
                // chat con sé stessi no, ed è l'unica cosa per cui serve ancora
                // sapere se la riga è mia.
                const waiterId = myRoster.has(a.venue_member_id)
                  ? null
                  : (a.staff_member?.waiter_id ?? null);
                const memberId = a.staff_member?.person_id;
                return (
                  <AssignedRow
                    key={a.id}
                    assignment={a}
                    onPress={
                      memberId
                        ? () => router.push(`/(manager)/staff/${memberId}`)
                        : undefined
                    }
                    onMessage={
                      waiterId && memberId ? () => onMessage(memberId) : undefined
                    }
                    changeRequested={requestedByAssignment.get(a.id)}
                    live={
                      showLiveClock
                        ? liveClockStatusIn(venues, shift, a, now)
                        : null
                    }
                  />
                );
              })
            )}
            {canAddWorker ? (
              <Pressable
                onPress={() => setAddingWorker(true)}
                accessibilityRole="button"
                className="items-center rounded-2xl border border-dashed border-border-2 py-3"
              >
                <Text className="text-sm font-sans-semibold text-gold">
                  + {ADD_WORKER_LABEL}
                </Text>
              </Pressable>
            ) : null}
        </View>
      </ScrollView>

      {addingWorker ? (
        <AddShiftWorkerModal
          shiftId={id}
          venueId={shift.venue_id}
          assignments={assignments}
          onClose={() => setAddingWorker(false)}
        />
      ) : null}

      <ConfirmModal
        visible={publishVisible}
        title={PUBLISH_ONE_TITLE}
        message={publishOneMessage(
          assignmentsQuery.data
            ? publishRecipients(assignmentsQuery.data, myRoster)
            : null
        )}
        confirmLabel={PUBLISH_ONE}
        cancelLabel="Indietro"
        pending={publish.isPending}
        onConfirm={onPublish}
        onCancel={() => setPublishVisible(false)}
      />

      <ConfirmModal
        visible={deleteVisible}
        title={DRAFT_DELETE_TITLE}
        message={DRAFT_DELETE_MESSAGE}
        confirmLabel={DRAFT_DELETE_LABEL}
        cancelLabel="Indietro"
        destructive
        pending={deleteMutation.isPending}
        onConfirm={onDeleteDraft}
        onCancel={() => setDeleteVisible(false)}
      />

      <ConfirmModal
        visible={recordVisible}
        title={RECORD_DRAFT_TITLE}
        message={RECORD_DRAFT_MESSAGE}
        confirmLabel={RECORD_DRAFT}
        cancelLabel="Indietro"
        pending={recordDraft.isPending}
        onConfirm={onRecordDraft}
        onCancel={() => setRecordVisible(false)}
      />

      <ConfirmModal
        visible={cancelVisible}
        title="Annullare il turno?"
        message="Le persone del turno ricevono una notifica e il turno sparisce dalle loro viste. Potrai ripristinarlo da qui."
        confirmLabel="Annulla turno"
        cancelLabel="Indietro"
        destructive
        pending={statusMutation.isPending}
        onConfirm={onCancelShift}
        onCancel={() => setCancelVisible(false)}
      />

      <ConfirmModal
        visible={restoreVisible}
        title="Ripristinare il turno?"
        message="Torna attivo con le persone che erano assegnate, e ognuna riceve una notifica."
        confirmLabel="Ripristina turno"
        cancelLabel="Indietro"
        pending={statusMutation.isPending}
        onConfirm={onRestoreShift}
        onCancel={() => setRestoreVisible(false)}
      />

      <BottomSheet
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        onClosed={() => {
          // A pannello chiuso: un secondo Modal aperto mentre il primo esce, su
          // iOS, a volte non compare (come in Turni).
          const next = afterMore.current;
          afterMore.current = null;
          if (next === "template") setSavingTemplate(true);
          else if (next === "delete") setDeleteVisible(true);
          else if (next === "cancel") setCancelVisible(true);
          else if (next === "restore") setRestoreVisible(true);
          else if (next === "reopen") onChangeShiftStatus("open");
        }}
      >
        <Text className="text-lg font-sans-bold text-t1">Altre azioni</Text>
        <View className="gap-2 pt-5">
          {showTemplate ? (
            <MoreRow
              icon="clipboard"
              title="Salva come modello"
              subtitle="Orari, pausa e persone che servono, da riusare in un nuovo turno."
              onPress={() => {
                afterMore.current = "template";
                setMoreOpen(false);
              }}
            />
          ) : null}
          {statusAction ? (
            <MoreRow
              {...MORE_STATUS_ROW[statusAction]}
              onPress={() => {
                afterMore.current = statusAction;
                setMoreOpen(false);
              }}
            />
          ) : null}
        </View>
      </BottomSheet>

      {savingTemplate ? (
        <SaveTemplateModal
          venueId={shift.venue_id}
          template={templateFromShift(shift, roleRequirements)}
          onClose={() => setSavingTemplate(false)}
        />
      ) : null}
    </View>
  );
}
