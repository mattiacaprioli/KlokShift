import { ListSkeleton } from "../ui/Skeleton";
import { PersonAvatar } from "../ui/PersonAvatar";
import { useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MoreMenu, type MoreMenuItem } from "../ui/MoreMenu";
import { userErrorMessage } from "@/lib/errors";
import { absenceForShift } from "@/features/absences/conflicts";
import { useAbsenceAvailability } from "@/features/absences/hooks";
import { absenceCellLabel } from "@/features/absences/labels";
import {
  usePublishShifts,
  useRecordDraftAsDone,
  useShiftAssignments,
  useShiftRoleRequirements,
} from "@/features/assignments/hooks";
import { useMyRosterIds } from "@/features/assignments/useMyRoster";
import type { AssignmentWithStaff } from "@/features/assignments/api";
import { computeCoverage } from "@/features/assignments/coverage";
import {
  ASSIGNMENT_STATUS_LABEL,
  isActiveAssignment,
} from "@/features/assignments/status";
import { usePendingRequestsForShift } from "@/features/changeRequests/hooks";
import { liveClockStatusIn } from "@/features/clock/live";
import { useDeleteShift, useUpdateShiftStatus } from "@/features/shifts/hooks";
import {
  DRAFT_DELETED_TOAST,
  DRAFT_DELETE_LABEL,
  DRAFT_DELETE_MESSAGE,
  DRAFT_DELETE_TITLE,
  DRAFT_EXPIRED_NOTE,
  DRAFT_LABEL,
  DRAFT_SILENT_LINE,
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
import { moveImpactWindow } from "@/features/shifts/moveImpact";
import type { Shift } from "@/features/shifts/api";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import { templateFromShift } from "@/features/shiftTemplates/template";
import {
  formatDate,
  formatShiftRange,
  formatShiftSummary,
  isShiftOver,
  shiftStartsAt,
  toDateString,
} from "@/lib/format";
import { RECORDED_LABEL, isRecordedShift } from "@/features/shifts/recorded";
import { useNow } from "@/lib/useNow";
import { Button, Pill } from "../ui/primitives";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useToast } from "../ui/Toast";
import { LiveClockLine } from "./LiveClockLine";
import { PresenceSection } from "./PresenceSection";
import { SaveTemplateDialog } from "./SaveTemplateDialog";

/**
 * Il turno com'è, prima di toccarlo.
 *
 * Fino al 26/09/2026 un clic su un turno apriva direttamente il form: bastava
 * un clic di troppo su un nome per togliere qualcuno dal turno e salvare senza
 * accorgersene. Ora si guarda e basta, e per cambiare qualcosa si passa da
 * «Modifica» — come nell'app, dove il dettaglio e il form sono due schermate.
 *
 * Le azioni che restano qui sono quelle che hanno già un passo esplicito
 * (annullare con conferma, ripristinare, segnare le presenze).
 */
export function ShiftDetails({
  shift,
  headerActions,
  onEdit,
  onClose,
}: {
  shift: Shift;
  /** Il posto accanto a «Chiudi»: qui ci va il «⋯» delle azioni secondarie. */
  headerActions: HTMLElement | null;
  onEdit: () => void;
  onClose: () => void;
}) {
  const { can, canUseOperations, isMultiVenue, venueById, venues } =
    useOwnerVenues();
  const now = useNow();
  const assignmentsQuery = useShiftAssignments(shift.id);
  const roleReqsQuery = useShiftRoleRequirements(shift.id);
  const changeRequests = usePendingRequestsForShift(shift.id);
  // Stessa finestra del form: la query è la stessa, e passare a «Modifica» non
  // la rifà.
  const impactWindow = moveImpactWindow(shift.date);
  const absencesQuery = useAbsenceAvailability(
    impactWindow.from,
    impactWindow.to
  );

  const cancelled = shift.status === "cancelled";
  const over = isShiftOver(shift, now);
  const canManage = can(shift.venue_id, "can_manage_shifts");
  // Come nell'app: un turno finito si consuntiva (qui sotto), non si ripianifica
  // — e il form non accetta comunque una data passata. Uno annullato prima si
  // ripristina. Un fuori turno nasce già finito; lo si dice comunque, perché
  // non si modifica né si annulla nemmeno se l'uscita cade nel minuto dopo (C06).
  const canEdit = canManage && !cancelled && !over && !shift.unplanned;
  // Anche da un turno passato o annullato: «come venerdì scorso» è proprio il
  // caso. Il fuori turno no: non è stato pianificato.
  const canSaveTemplate = canManage && !shift.unplanned;
  // Il «⋯» accanto a «Chiudi» (22/11): le azioni che servono ogni tanto, e
  // quelle che tolgono il turno a tutti, lontane da un clic distratto.
  // «Modifica» resta in fondo, in vista: è l'azione di tutti i giorni.
  const [confirming, setConfirming] = useState<"cancel" | "delete" | null>(null);
  const draft = isDraft(shift);
  const expiredDraft = isExpiredDraft(shift, now);
  // Come «Pubblica turno» nel dettaglio dell'app; `canEdit` esclude già i turni
  // finiti, annullati e fuori turno. Il database ricontrolla.
  const canPublish = draft && canEdit && canUseOperations;
  // Una bozza finita non è mai partita: si elimina (chi gestisce i turni) o si
  // registra come fatta (chi ha «Ore»).
  const canDeleteDraft = canManage && draft && !cancelled && !shift.unplanned;
  const [savingTemplate, setSavingTemplate] = useState(false);
  const moreItems: MoreMenuItem[] = [
    ...(canSaveTemplate && !roleReqsQuery.isPending
      ? [
          {
            label: "Salva come modello",
            onSelect: () => setSavingTemplate(true),
            title: "Riusa orari, pausa e persone che servono in un nuovo turno",
          },
        ]
      : []),
    // Una bozza non ha avvisato nessuno: non si annulla, si elimina.
    ...(canDeleteDraft
      ? [{ label: DRAFT_DELETE_LABEL, onSelect: () => setConfirming("delete"), danger: true }]
      : canEdit
        ? [{ label: "Annulla turno", onSelect: () => setConfirming("cancel"), danger: true }]
        : []),
  ];
  const showLiveClock =
    !cancelled &&
    now >= shiftStartsAt(shift.date, shift.start_time) &&
    !over &&
    (canManage || can(shift.venue_id, "can_view_hours"));

  const assignments = useMemo(
    () => assignmentsQuery.data ?? [],
    [assignmentsQuery.data]
  );
  // `record_past_shift` chiede almeno una persona assegnata o confermata.
  const canRecordDraft =
    expiredDraft &&
    !cancelled &&
    !shift.unplanned &&
    can(shift.venue_id, "can_view_hours") &&
    assignments.some((a) => a.status === "assigned" || a.status === "confirmed");
  const requestedByAssignment = useMemo(
    () =>
      new Map(
        (changeRequests.data ?? [])
          .filter((r) => !!r.assignment_id)
          .map((r) => [r.assignment_id as string, r.kind])
      ),
    [changeRequests.data]
  );
  const coverage = useMemo(
    () =>
      computeCoverage(
        (roleReqsQuery.data ?? []).map((r) => ({
          role_id: r.role_id,
          role: r.role?.name ?? "Ruolo",
          count: r.count,
        })),
        assignments.map((a) => ({ status: a.status, role_id: a.role_id }))
      ),
    [roleReqsQuery.data, assignments]
  );
  const workingCount = assignments.filter((a) =>
    isActiveAssignment(a.status)
  ).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        {cancelled ? (
          <div className="mb-4">
            <CancelledBanner
              shift={shift}
              canRestore={canManage}
              onDone={onClose}
            />
          </div>
        ) : null}

        {draft && !cancelled ? (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Pill tone={expiredDraft ? "error" : "gold"}>
              {expiredDraft ? EXPIRED_DRAFT_LABEL : DRAFT_LABEL}
            </Pill>
            <p className="min-w-0 flex-1 text-xs leading-4 text-t3">
              {expiredDraft ? DRAFT_EXPIRED_NOTE : DRAFT_SILENT_LINE}
            </p>
          </div>
        ) : null}

        <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
          {/* Colonna sinistra: dove e quando. */}
          <div className="flex min-w-0 flex-col gap-5">
            <Info label="Quando">
              <p className="text-sm text-t1">
                {formatDate(shift.date)} ·{" "}
                {formatShiftRange(shift.start_time, shift.end_time)}
              </p>
              <p className="mt-0.5 text-xs text-t4">
                {formatShiftSummary(
                  shift.date,
                  shift.start_time,
                  shift.end_time,
                  shift
                )}
              </p>
            </Info>

            {isMultiVenue ? (
              <Info label="Sede">
                <p className="text-sm text-t1">
                  {venueById(shift.venue_id)?.name ?? "—"}
                </p>
              </Info>
            ) : null}

            {shift.description ? (
              <Info label="Note">
                <p className="whitespace-pre-line text-sm leading-5 text-t2">
                  {shift.description}
                </p>
              </Info>
            ) : null}

            {shift.require_confirmation ? (
              <p className="text-xs text-t3">
                Conferma chiesta a tutti, anche a chi è assunto fisso.
              </p>
            ) : null}

            {isRecordedShift(shift) && shift.recorded_at ? (
              <p className="text-xs text-t3">
                {RECORDED_LABEL} il {formatDate(toDateString(new Date(shift.recorded_at)))}:
                non era stato pianificato, e nessuno ha dovuto confermarlo.
              </p>
            ) : null}

            {coverage.rows.length > 0 ? (
              <section>
                <div className="mb-2 flex items-baseline justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-t3">
                    Persone che servono
                  </span>
                  <Pill tone={coverage.missing > 0 ? "warning" : "success"}>
                    {coverage.covered}/{coverage.required} coperti
                  </Pill>
                </div>
                <div className="flex flex-col gap-1">
                  {coverage.rows.map((row) => {
                    const short = row.required - row.covered;
                    return (
                      <div
                        key={row.role}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border-2 bg-bg-1 px-3 py-2"
                      >
                        <span className="truncate text-sm text-t2">
                          {row.role}
                        </span>
                        {short > 0 ? (
                          <Pill tone="warning">manca {short}</Pill>
                        ) : (
                          <span className="text-xs font-semibold text-success">
                            Completo
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </div>

          {/* Colonna destra: chi viene. */}
          <div className="flex min-w-0 flex-col gap-5">
            <section>
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-t3">
                Chi lavora ({workingCount})
              </span>
              {assignmentsQuery.isPending ? (
                <ListSkeleton avatar rows={3} label="Caricamento assegnazioni…" />
              ) : assignments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border-2 px-3 py-4 text-center text-xs text-t4">
                  Nessuno assegnato a questo turno.
                </p>
              ) : (
                <div className="flex flex-col gap-1">
                  {assignments.map((a) => {
                    const works = isActiveAssignment(a.status);
                    const live = showLiveClock
                      ? liveClockStatusIn(venues, shift, a, now)
                      : null;
                    const personId = a.staff_member?.person_id;
                    const absence = personId
                      ? absenceForShift(
                          shift,
                          (absencesQuery.data ?? []).filter(
                            (x) => x.member_id === personId
                          )
                        )
                      : null;
                    const requested = requestedByAssignment.get(a.id);
                    return (
                      <div
                        key={a.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border-2 bg-bg-1 px-3 py-2"
                      >
                        <PersonAvatar personId={personId} name={a.staff_member?.display_name ?? "Persona"} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-t1">
                            {a.staff_member?.display_name ?? "—"}
                          </span>
                          <span className="block truncate text-xs text-t4">
                            {a.role?.name ?? "Ruolo da assegnare"}
                          </span>
                          {live ? <LiveClockLine status={live} /> : null}
                          {absence ? (
                            <span className="block truncate text-xs font-semibold text-warning">
                              {absenceCellLabel(absence)}
                            </span>
                          ) : null}
                          {requested ? (
                            <span className="block truncate text-xs font-semibold text-gold">
                              {requested === "hours"
                                ? "Ha chiesto un altro orario"
                                : "Ha chiesto il cambio"}{" "}
                              · rispondi in chat
                            </span>
                          ) : null}
                        </span>
                        <Pill tone={works ? "gold" : "error"}>
                          {ASSIGNMENT_STATUS_LABEL[a.status]}
                        </Pill>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Solo a turno concluso: prima non c'è nulla da consuntivare. */}
            {over && !cancelled && !draft ? (
              <PresenceSection
                shiftId={shift.id}
                venueId={shift.venue_id}
                date={shift.date}
                startTime={shift.start_time}
                endTime={shift.end_time}
                shiftBreak={shift}
                unplanned={shift.unplanned}
              />
            ) : null}
          </div>
        </div>
      </div>

      {/* «Salva come modello» si usa ogni tanto: sta nel «⋯» accanto a
          «Chiudi», e in fondo restano le azioni sul turno. */}
      {headerActions && moreItems.length > 0
        ? createPortal(<MoreMenu items={moreItems} />, headerActions)
        : null}
      {confirming === "cancel" ? (
        <CancelShiftDialog shift={shift} onClose={() => setConfirming(null)} onDone={onClose} />
      ) : confirming === "delete" ? (
        <DeleteDraftDialog shift={shift} onClose={() => setConfirming(null)} onDone={onClose} />
      ) : null}

      {canEdit || canRecordDraft ? (
        <footer className="flex flex-wrap gap-2 border-t border-border-2 px-6 py-4">
          {canPublish ? (
            <PublishDraftButton
              shift={shift}
              assignments={assignmentsQuery.data}
              loading={assignmentsQuery.isPending}
              onDone={onClose}
            />
          ) : null}
          {canEdit ? (
            <Button variant={canPublish ? undefined : "gold"} onClick={onEdit}>
              Modifica
            </Button>
          ) : null}
          {canRecordDraft ? (
            <RecordDraftButton shift={shift} onDone={onClose} />
          ) : null}
        </footer>
      ) : null}

      {savingTemplate ? (
        <SaveTemplateDialog
          venueId={shift.venue_id}
          template={templateFromShift(shift, roleReqsQuery.data ?? [])}
          onClose={() => setSavingTemplate(false)}
        />
      ) : null}
    </div>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-t3">
        {label}
      </span>
      {children}
    </div>
  );
}

/**
 * Annullare un turno non è una modifica come le altre: fa sparire il turno da
 * tutte le viste dei dipendenti e manda una notifica a testa. Quindi si
 * chiede conferma, e la conferma dice anche che il passo è reversibile — è la
 * prima cosa che serve sapere quando si clicca per sbaglio.
 */
function CancelShiftDialog({
  shift,
  onClose,
  onDone,
}: {
  shift: Shift;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const status = useUpdateShiftStatus(shift.id);

  return (
    <ConfirmDialog
      title="Annullare il turno?"
      message="Chi è assegnato riceve una notifica e il turno sparisce dalla sua agenda. Potrai ripristinarlo da qui."
      confirmLabel="Annulla il turno"
      cancelLabel="Lascialo attivo"
      destructive
      pending={status.isPending}
      onCancel={() => onClose()}
      onConfirm={() =>
        status.mutate("cancelled", {
          onSuccess: () => {
            toast.show("Turno annullato");
            onDone();
          },
          onError: (e) => {
            toast.show(userErrorMessage(e), "error");
            onClose();
          },
        })
      }
    />
  );
}

/**
 * Il ritorno indietro dall'annullamento. Senza, un clic sbagliato costava il
 * turno: l'unico rimedio era ricrearlo da zero e riassegnare tutti.
 */
function RestoreShiftButton({
  shift,
  onDone,
}: {
  shift: Shift;
  onDone: () => void;
}) {
  const toast = useToast();
  const status = useUpdateShiftStatus(shift.id);
  const [asking, setAsking] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="gold"
        onClick={() => setAsking(true)}
        disabled={status.isPending}
      >
        Ripristina turno
      </Button>
      {asking ? (
        <ConfirmDialog
          title="Ripristinare il turno?"
          message="Torna attivo con le persone che erano assegnate, e ognuna riceve una notifica."
          confirmLabel="Ripristina turno"
          pending={status.isPending}
          onCancel={() => setAsking(false)}
          onConfirm={() =>
            status.mutate("open", {
              onSuccess: () => {
                toast.show("Turno ripristinato");
                onDone();
              },
              onError: (e) => {
                toast.show(userErrorMessage(e), "error");
                setAsking(false);
              },
            })
          }
        />
      ) : null}
    </>
  );
}

/** Striscia «questo turno è annullato» + il modo per tornare indietro. */
function CancelledBanner({
  shift,
  canRestore,
  onDone,
}: {
  shift: Shift;
  canRestore: boolean;
  onDone: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-error/40 bg-error/10 px-3 py-3">
      <p className="text-xs leading-4 text-error">
        Turno annullato. Non compare più a chi era assegnato.
      </p>
      {canRestore ? <RestoreShiftButton shift={shift} onDone={onDone} /> : null}
    </div>
  );
}

/** Elimina una bozza: sparisce per sempre, e nessuno è mai stato avvisato. */
function DeleteDraftDialog({
  shift,
  onClose,
  onDone,
}: {
  shift: Shift;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const del = useDeleteShift(shift.id);

  return (
    <ConfirmDialog
      title={DRAFT_DELETE_TITLE}
      message={DRAFT_DELETE_MESSAGE}
      confirmLabel={DRAFT_DELETE_LABEL}
      cancelLabel="Indietro"
      destructive
      pending={del.isPending}
      onCancel={() => onClose()}
      onConfirm={() =>
        del.mutate(undefined, {
          onSuccess: () => {
            toast.show(DRAFT_DELETED_TOAST);
            onDone();
          },
          onError: (e) => {
            toast.show(userErrorMessage(e), "error");
            onClose();
          },
        })
      }
    />
  );
}

/**
 * Pubblica questa bozza sola, senza passare dal periodo del Planning. Alla fine
 * il pannello si chiude: `shift` è una copia e resterebbe «Bozza».
 */
function PublishDraftButton({
  shift,
  assignments,
  loading,
  onDone,
}: {
  shift: Shift;
  /** Assente se le persone non si sono caricate: la domanda resta generica. */
  assignments: AssignmentWithStaff[] | undefined;
  loading: boolean;
  onDone: () => void;
}) {
  const toast = useToast();
  const publish = usePublishShifts();
  const myRoster = useMyRosterIds();
  const [asking, setAsking] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="gold"
        onClick={() => setAsking(true)}
        disabled={loading || publish.isPending}
      >
        {PUBLISH_ONE}
      </Button>
      {asking ? (
        <ConfirmDialog
          title={PUBLISH_ONE_TITLE}
          message={publishOneMessage(
            assignments ? publishRecipients(assignments, myRoster) : null
          )}
          confirmLabel={PUBLISH_ONE}
          cancelLabel="Indietro"
          pending={publish.isPending}
          onCancel={() => setAsking(false)}
          onConfirm={() =>
            publish.mutate(
              { shiftIds: [shift.id], notify: true },
              {
                onSuccess: (result) => {
                  if (result.published === 0) {
                    toast.show(PUBLISH_ONE_SKIPPED, "error");
                  } else {
                    toast.show(publishedToast(result.published));
                  }
                  onDone();
                },
                onError: (e) => {
                  toast.show(userErrorMessage(e, PUBLISH_ONE_ERROR), "error");
                  setAsking(false);
                },
              }
            )
          }
        />
      ) : null}
    </>
  );
}

/** «Registra come fatto»: la bozza finita diventa un turno svolto. */
function RecordDraftButton({
  shift,
  onDone,
}: {
  shift: Shift;
  onDone: () => void;
}) {
  const toast = useToast();
  const record = useRecordDraftAsDone();
  const [asking, setAsking] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="gold"
        onClick={() => setAsking(true)}
        disabled={record.isPending}
      >
        {RECORD_DRAFT}
      </Button>
      {asking ? (
        <ConfirmDialog
          title={RECORD_DRAFT_TITLE}
          message={RECORD_DRAFT_MESSAGE}
          confirmLabel={RECORD_DRAFT}
          cancelLabel="Indietro"
          pending={record.isPending}
          onCancel={() => setAsking(false)}
          onConfirm={() =>
            record.mutate(shift.id, {
              onSuccess: () => {
                toast.show(RECORD_DRAFT_DONE_TOAST);
                onDone();
              },
              onError: (e) => {
                toast.show(userErrorMessage(e), "error");
                setAsking(false);
              },
            })
          }
        />
      ) : null}
    </>
  );
}
