import { useState } from "react";
import { useParams } from "react-router-dom";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import { cn } from "@/lib/cn";
import { CopilotApiError, type CopilotApi } from "../copilot/api";
import { copilotApi } from "../copilot/client";
import type { ProposalAssignment, ProposalView } from "../copilot/contracts";
import {
  allIndexes,
  conflictsByIndex,
  groupByShift,
  proposalErrorMessage,
  shiftLabel,
  STATUS_LABEL,
  STATUS_TONE,
  weekLabel,
} from "../copilot/proposals";
import { useProposal, useProposalDecisions } from "../copilot/useProposals";
import { Button, ButtonLink, Card, PageHeader, Pill, Placeholder, Spinner, Textarea } from "../ui/primitives";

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

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Bozza dei turni"
        badge={<Pill tone={STATUS_TONE[view.status]}>{STATUS_LABEL[view.status]}</Pill>}
        subtitle={[venueName && `Sede ${venueName}`, `Settimana ${weekLabel(view.weekStart)}`, view.version > 1 && `versione ${view.version}`]
          .filter(Boolean)
          .join(" · ")}
        actions={<ButtonLink to="/copilot/bozze">Tutte le bozze</ButtonLink>}
      />

      <p className="mb-6 text-sm text-t2">
        {view.newShifts > 0 ? `${view.newShifts === 1 ? "1 turno nuovo" : `${view.newShifts} turni nuovi`} dai modelli · ` : ""}
        {view.covered === 1 ? "1 posto coperto" : `${view.covered} posti coperti`}
        {view.uncoveredPositions > 0 ? ` · ${view.uncoveredPositions} ancora scoperti` : ""}
        {view.warnings > 0 ? ` · ${view.warnings === 1 ? "1 avviso" : `${view.warnings} avvisi`} da guardare` : ""}
      </p>

      {pending ? (
        <p className="mb-6 max-w-2xl text-sm text-t3">
          Il Copilot ha proposto chi mettere nei turni in bozza. Togli le righe che non ti convincono e approva: le
          regole della sede si ricontrollano adesso, sui dati di questo momento. I turni restano in bozza finché non li
          pubblichi.
          {view.newShifts > 0 ? " Approvando nascono anche i turni nuovi, tutti, anche quelli senza persone." : ""}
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

      <div className="flex flex-col gap-4">
        {groupByShift(view.assignments).map((group) => (
          <Card key={group.shiftId} className="p-0">
            <h2 className="flex flex-wrap items-center gap-2 border-b border-border-2 px-5 py-3 text-sm font-semibold text-t1">
              {shiftLabel(group.shift)}
              {group.newShift ? <Pill tone="gold">Nuovo turno</Pill> : null}
            </h2>
            <ul className="divide-y divide-border-2">
              {group.assignments.map((a) => (
                <AssignmentRow
                  key={a.index}
                  assignment={a}
                  selectable={pending}
                  checked={selected.has(a.index)}
                  disabled={busy}
                  conflicts={conflicts.get(a.index)}
                  onToggle={() => toggle(a.index)}
                />
              ))}
            </ul>
          </Card>
        ))}
      </div>

      {view.uncovered.length > 0 ? (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-semibold text-t1">Posti ancora scoperti</h2>
          <ul className="flex flex-col gap-2">
            {view.uncovered.map((u, i) => (
              <li key={i} className="rounded-xl border border-dashed border-border-2 px-4 py-3 text-sm">
                <p className="flex flex-wrap items-center gap-2 text-t1">
                  <span>
                    {shiftLabel(u.shift)}
                    {u.role ? ` · ${u.role}` : ""} · {u.missing === 1 ? "manca 1 persona" : `mancano ${u.missing} persone`}
                  </span>
                  {u.newShift ? <Pill tone="gold">Nuovo turno</Pill> : null}
                </p>
                {u.reason ? <p className="mt-1 text-xs text-t3">{u.reason}</p> : null}
              </li>
            ))}
          </ul>
        </section>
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
                  {selected.size} di {view.assignments.length} selezionate
                </p>
                <Button onClick={() => setRejecting(true)} disabled={busy}>
                  Rifiuta…
                </Button>
                <Button variant="gold" onClick={onApprove} disabled={busy || selected.size === 0}>
                  {approve.isPending
                    ? "Controllo le regole…"
                    : selected.size === view.assignments.length
                      ? "Approva tutto"
                      : `Approva ${selected.size === 1 ? "1 assegnazione" : `${selected.size} assegnazioni`}`}
                </Button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AssignmentRow({
  assignment: a,
  selectable,
  checked,
  disabled,
  conflicts,
  onToggle,
}: {
  assignment: ProposalAssignment;
  selectable: boolean;
  checked: boolean;
  disabled: boolean;
  conflicts: string[] | undefined;
  onToggle(): void;
}) {
  const id = `assegnazione-${a.index}`;
  return (
    <li
      className={cn(
        "flex gap-3 px-5 py-3",
        conflicts && "bg-error/5",
        ((selectable && !checked) || a.applied === false) && "opacity-60",
      )}
    >
      {selectable ? (
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={onToggle}
          className="mt-1 h-4 w-4 shrink-0 accent-gold"
        />
      ) : null}
      <div className="min-w-0 flex-1">
        <label htmlFor={selectable ? id : undefined} className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-t1">{a.person ?? "Persona non più in sede"}</span>
          {a.role ? <Pill>{a.role}</Pill> : null}
          {a.applied === true ? <Pill tone="success">Nei turni</Pill> : null}
          {a.applied === false ? <Pill>Non approvata</Pill> : null}
          {a.warnings.map((w) => (
            <Pill key={w.rule + w.message} tone="warning">
              {w.message}
            </Pill>
          ))}
        </label>
        {a.reason ? <p className="mt-1 text-xs text-t3">{a.reason}</p> : null}
        {conflicts?.map((message) => (
          <p key={message} className="mt-1 text-xs font-semibold text-error">
            {message}
          </p>
        ))}
      </div>
    </li>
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
    expired: "La settimana è iniziata prima della decisione: la bozza è scaduta e i turni non sono cambiati.",
  };
  const approved = view.status === "approved" || view.status === "partially_approved";
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-border-2 bg-bg-2 px-4 py-3 text-sm text-t2">
      <p className="flex-1">
        {text[view.status]}
        {view.decisionNote ? <span className="mt-1 block text-t3">Nota: {view.decisionNote}</span> : null}
      </p>
      {approved ? <ButtonLink to="/planning">Vai ai turni</ButtonLink> : null}
    </div>
  );
}
