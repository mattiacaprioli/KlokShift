import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import { cn } from "@/lib/cn";
import { CopilotApiError, type CopilotApi } from "../copilot/api";
import { copilotApi } from "../copilot/client";
import type { ProposalAssignment, ProposalUncovered, ProposalView } from "../copilot/contracts";
import { ProposalGrid, type Focus } from "../copilot/ProposalGrid";
import {
  allIndexes,
  buildGrid,
  conflictsByIndex,
  planningLink,
  proposalErrorMessage,
  shiftLabel,
  STATUS_LABEL,
  STATUS_TONE,
  uncoveredReasons,
  weekLabel,
  weekStarted,
} from "../copilot/proposals";
import { useProposal, useProposalDecisions } from "../copilot/useProposals";
import { Button, ButtonLink, PageHeader, Pill, Placeholder, Spinner, Textarea } from "../ui/primitives";

const DECIDED_AT = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export function CopilotBozzaPage() {
  const { id } = useParams<{ id: string }>();
  if (!copilotApi) {
    return (
      <>
        <PageHeader title="Bozza dei turni" />
        <Placeholder title="Il Copilot non è attivo" />
      </>
    );
  }
  return <ProposalLoader api={copilotApi} id={id!} />;
}

function ProposalLoader({ api, id }: { api: CopilotApi; id: string }) {
  const query = useProposal(api, id);
  if (query.isPending) return <Spinner label="Apro la bozza…" />;
  if (query.isError) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Bozza dei turni" />
        <Placeholder
          title={proposalErrorMessage(query.error)}
          action={<ButtonLink to="/copilot/bozze">Tutte le bozze</ButtonLink>}
        />
      </div>
    );
  }
  // La selezione riparte quando la bozza cambia stato (approvata, scaduta…).
  return <ProposalDetail key={`${query.data.id}:${query.data.status}`} api={api} view={query.data} />;
}

function ProposalDetail({ api, view }: { api: CopilotApi; view: ProposalView }) {
  const { venues } = useOwnerVenues();
  const venueName = venues.find((v) => v.id === view.venueId)?.name;
  const pending = view.status === "pending";
  const { approve, reject } = useProposalDecisions(api, view.id);

  const [selected, setSelected] = useState(() => allIndexes(view));
  const [rejecting, setRejecting] = useState(false);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [note, setNote] = useState("");

  // I conflitti dell'ultimo tentativo, sulle righe che si stavano approvando.
  const failure = approve.error ?? reject.error;
  const conflicts =
    approve.error instanceof CopilotApiError && approve.error.code === "proposal_conflicts"
      ? conflictsByIndex(view.assignments, approve.error.conflicts, new Set(approve.variables ?? selected))
      : new Map<number, string[]>();

  function toggle(index: number) {
    const next = new Set(selected);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setSelected(next);
  }

  function onApprove() {
    const all = selected.size === view.assignments.length;
    approve.mutate(all ? undefined : [...selected].sort((a, b) => a - b));
  }

  function dropConflicts() {
    setSelected(new Set([...selected].filter((i) => !conflicts.has(i))));
    approve.reset();
  }

  const busy = approve.isPending || reject.isPending;
  // Nessuna persona proposta: si approva solo per creare i turni nuovi (se ci sono).
  const nobody = view.assignments.length === 0;

  const fullGrid = useMemo(() => buildGrid(view), [view]);
  // «Solo chi ha avvisi o conflitti»: con 30 persone restano quelle da guardare.
  const grid = onlyAttention
    ? { ...fullGrid, rows: fullGrid.rows.filter((r) => r.warnings > 0 || r.days.flat().some((a) => conflicts.has(a.index))) }
    : fullGrid;
  const attentionCount = fullGrid.rows.filter((r) => r.warnings > 0 || r.days.flat().some((a) => conflicts.has(a.index))).length;
  const focused =
    focus?.kind === "assignment"
      ? { kind: "assignment" as const, item: view.assignments.find((a) => a.index === focus.index) }
      : focus?.kind === "uncovered"
        ? { kind: "uncovered" as const, item: fullGrid.uncovered[focus.day]?.[focus.position] }
        : null;

  return (
    // Più larga delle altre pagine del Copilot: sette colonne di giorni.
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Bozza dei turni"
        badge={<Pill tone={STATUS_TONE[view.status]}>{STATUS_LABEL[view.status]}</Pill>}
        subtitle={[venueName && `Sede ${venueName}`, `Settimana ${weekLabel(view.weekStart)}`, view.version > 1 && `versione ${view.version}`]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            {/* Orari, note e persone si cambiano in Turni, con l'editor di sempre. */}
            <ButtonLink to={planningLink(view)}>Apri in Turni</ButtonLink>
            <ButtonLink to="/copilot/bozze">Tutte le bozze</ButtonLink>
          </>
        }
      />

      <p className="mb-6 text-sm text-t2">
        {view.newShifts > 0 ? `${view.newShifts === 1 ? "1 turno nuovo" : `${view.newShifts} turni nuovi`} · ` : ""}
        {view.covered === 1 ? "1 posto coperto" : `${view.covered} posti coperti`}
        {view.uncoveredPositions > 0 ? ` · ${view.uncoveredPositions} ancora scoperti` : ""}
        {view.warnings > 0 ? ` · ${view.warnings === 1 ? "1 avviso" : `${view.warnings} avvisi`} da guardare` : ""}
      </p>

      {pending && nobody ? (
        <NobodyNotice view={view} />
      ) : pending ? (
        <p className="mb-6 max-w-2xl text-sm text-t3">
          Il Copilot ha proposto chi mettere nei turni. Clicca un turno per vedere il perché e, se non ti convince,
          toglierlo; poi approva. Le regole della sede si ricontrollano adesso, sui dati di questo momento, e i turni
          restano in bozza finché non li pubblichi.
          {view.newShifts > 0 ? " Approvando nascono anche i turni nuovi, tutti, anche quelli senza persone." : ""} Per
          cambiare orari o note, o mettere tu una persona, approva e poi apri la settimana in Turni.
          {weekStarted(view)
            ? " La settimana è già iniziata: i turni già finiti si saltano, gli altri si possono ancora approvare."
            : ""}
        </p>
      ) : (
        <DecisionNotice view={view} />
      )}

      {failure ? (
        <div role="alert" className="mb-6 rounded-xl border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
          {proposalErrorMessage(failure)}
          {conflicts.size > 0 ? (
            <Button className="mt-3" onClick={dropConflicts}>
              Togli le righe in conflitto
            </Button>
          ) : null}
        </div>
      ) : null}

      {attentionCount > 0 ? (
        <label className="mb-3 flex w-fit items-center gap-2 text-sm text-t2">
          <input type="checkbox" checked={onlyAttention} onChange={(e) => setOnlyAttention(e.target.checked)} className="accent-gold" />
          Solo chi ha avvisi o conflitti ({attentionCount})
        </label>
      ) : null}

      <ProposalGrid
        grid={grid}
        pending={pending}
        selected={selected}
        conflicts={conflicts}
        focus={focus}
        onFocus={setFocus}
      />

      {focused?.item ? (
        <DetailPanel
          detail={focused}
          pending={pending}
          included={focused.kind === "assignment" && selected.has(focused.item.index)}
          conflicts={focused.kind === "assignment" ? conflicts.get(focused.item.index) : undefined}
          disabled={busy}
          onToggle={() => {
            if (focused.kind === "assignment" && focused.item) toggle(focused.item.index);
          }}
        />
      ) : nobody ? null : (
        <p className="mt-4 text-sm text-t3">Clicca un turno per vedere perché il Copilot ha scelto quella persona.</p>
      )}

      {fullGrid.orphans.length > 0 ? (
        <p className="mt-4 text-sm text-t3">
          {fullGrid.orphans.length === 1 ? "1 turno" : `${fullGrid.orphans.length} turni`} della bozza non esistono più:
          approvando, quelle righe daranno un conflitto.
        </p>
      ) : null}

      {pending ? (
        // Attaccata in fondo mentre si scorre la bozza: la decisione è sempre a portata.
        <div className="sticky bottom-0 z-10 -mx-8 -mb-8 mt-8 border-t border-border-2 bg-bg-0/95 px-8 py-4 backdrop-blur">
          <div className="flex flex-wrap items-end gap-3">
            {rejecting ? (
              <>
                <div className="min-w-64 flex-1">
                  <Textarea
                    aria-label="Perché rifiuti la bozza (facoltativo)"
                    placeholder="Perché la rifiuti? (facoltativo)"
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="min-h-11"
                  />
                </div>
                <Button onClick={() => setRejecting(false)} disabled={busy}>
                  Annulla
                </Button>
                <Button variant="danger" onClick={() => reject.mutate(note.trim() || undefined)} disabled={busy}>
                  Rifiuta la bozza
                </Button>
              </>
            ) : (
              <>
                <p className="mr-auto text-sm text-t3">
                  {nobody ? "Nessuna persona proposta" : `${selected.size} di ${view.assignments.length} selezionate`}
                </p>
                <Button onClick={() => setRejecting(true)} disabled={busy}>
                  Rifiuta…
                </Button>
                {nobody && view.newShifts === 0 ? null : (
                  <Button variant="gold" onClick={onApprove} disabled={busy || (!nobody && selected.size === 0)}>
                    {approve.isPending
                      ? "Controllo le regole…"
                      : nobody
                        ? `Crea ${view.newShifts === 1 ? "il turno" : `i ${view.newShifts} turni`}`
                        : selected.size === view.assignments.length
                          ? "Approva tutto"
                          : `Approva ${selected.size === 1 ? "1 assegnazione" : `${selected.size} assegnazioni`}`}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

type Detail =
  | { kind: "assignment"; item: ProposalAssignment | undefined }
  | { kind: "uncovered"; item: ProposalUncovered | undefined };

/** Il dettaglio del turno cliccato: chi, quando, perché, avvisi e conflitti; qui si toglie o si rimette. */
function DetailPanel({
  detail,
  pending,
  included,
  conflicts,
  disabled,
  onToggle,
}: {
  detail: Detail;
  pending: boolean;
  included: boolean;
  conflicts: string[] | undefined;
  disabled: boolean;
  onToggle(): void;
}) {
  if (detail.kind === "uncovered") {
    const u = detail.item!;
    return (
      <section aria-live="polite" className="mt-4 rounded-xl border border-error/40 bg-error/5 px-4 py-3 text-sm">
        <p className="flex flex-wrap items-center gap-2 font-semibold text-t1">
          {shiftLabel(u.shift)}
          {u.newShift ? <Pill tone="gold">Nuovo turno</Pill> : null}
        </p>
        <p className="mt-1 text-error">
          {u.role ? `${u.role}: ` : ""}
          {u.missing === 1 ? "manca 1 persona" : `mancano ${u.missing} persone`}
        </p>
        {u.reason ? <p className="mt-1 text-t3">{u.reason}</p> : null}
        {pending ? <p className="mt-1 text-xs text-t4">Puoi mettere tu una persona in Turni, dopo aver deciso la bozza.</p> : null}
      </section>
    );
  }
  const a = detail.item!;
  return (
    <section
      aria-live="polite"
      className={cn(
        "mt-4 flex flex-wrap items-start gap-3 rounded-xl border px-4 py-3 text-sm",
        conflicts ? "border-error/40 bg-error/5" : "border-border-2 bg-bg-2",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold text-t1">
          {a.person ?? "Persona non più in sede"}
          {a.role ? <Pill>{a.role}</Pill> : null}
          {a.newShift ? <Pill tone="gold">Nuovo turno</Pill> : null}
          {a.applied === true ? <Pill tone="success">Nei turni</Pill> : null}
          {a.applied === false ? <Pill>Non approvata</Pill> : null}
          {pending && !included ? <Pill>Tolta dalla bozza</Pill> : null}
        </p>
        <p className="mt-0.5 text-t2">{shiftLabel(a.shift)}</p>
        {a.reason ? <p className="mt-1 text-t3">{a.reason}</p> : null}
        {a.warnings.map((w) => (
          <p key={w.rule + w.message} className="mt-1 font-semibold text-warning">
            {w.message}
          </p>
        ))}
        {conflicts?.map((message) => (
          <p key={message} className="mt-1 font-semibold text-error">
            {message}
          </p>
        ))}
      </div>
      {pending ? (
        <Button onClick={onToggle} disabled={disabled}>
          {included ? "Togli dalla bozza" : "Rimetti nella bozza"}
        </Button>
      ) : null}
    </section>
  );
}

/** Il Copilot non ha trovato nessuno: si dice perché e cosa si può fare, invece di un «0 di 0». */
function NobodyNotice({ view }: { view: ProposalView }) {
  const reasons = uncoveredReasons(view);
  return (
    <div className="mb-6 rounded-xl border border-border-2 bg-bg-2 px-4 py-3 text-sm text-t2">
      <p className="font-semibold text-t1">Il Copilot non ha trovato nessuno da proporre.</p>
      {reasons.length > 0 ? (
        <ul className="mt-1 list-disc pl-5 text-t3">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2">
        {view.newShifts > 0
          ? "Puoi creare comunque i turni nuovi, senza persone, e metterle tu in Turni."
          : "Puoi mettere tu le persone in Turni, oppure dare il ruolo che manca a qualcuno del team e chiedere una nuova bozza."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <ButtonLink to={planningLink(view)}>Apri in Turni</ButtonLink>
        <ButtonLink to="/staff">Vai al team</ButtonLink>
      </div>
    </div>
  );
}

function DecisionNotice({ view }: { view: ProposalView }) {
  const when = view.decidedAt ? ` il ${DECIDED_AT.format(new Date(view.decidedAt))}` : "";
  const text: Record<ProposalView["status"], string> = {
    pending: "",
    approved: `Approvata${when}: le assegnazioni sono nei turni in bozza. Pubblicali da Turni quando sei pronto.`,
    partially_approved: `Approvata in parte${when}: le righe scelte sono nei turni in bozza. Pubblicali da Turni quando sei pronto.`,
    rejected: `Rifiutata${when}. I turni non sono cambiati.`,
    superseded: "Il Copilot ha preparato una versione più recente per la stessa settimana: decidi su quella.",
    expired: "La bozza è scaduta prima della decisione (settimana finita, o turni già tutti passati): i turni non sono cambiati.",
  };
  const approved = view.status === "approved" || view.status === "partially_approved";
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-border-2 bg-bg-2 px-4 py-3 text-sm text-t2">
      <p className="flex-1">
        {text[view.status]}
        {view.decisionNote ? <span className="mt-1 block text-t3">Nota: {view.decisionNote}</span> : null}
      </p>
      {approved ? <ButtonLink to={planningLink(view)}>Apri la settimana in Turni</ButtonLink> : null}
    </div>
  );
}
