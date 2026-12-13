import { useState } from "react";
import { Link } from "react-router-dom";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import type { CopilotApi } from "../copilot/api";
import { copilotApi } from "../copilot/client";
import type { ProposalSummary } from "../copilot/contracts";
import { proposalErrorMessage, STATUS_LABEL, STATUS_TONE, weekLabel, weekOptions } from "../copilot/proposals";
import { usePendingProposals, useProposalHistory } from "../copilot/useProposals";
import { NoVenues } from "../venues/NoVenues";
import { Button, ButtonLink, PageHeader, Pill, Placeholder, Select, Spinner } from "../ui/primitives";

// Le bozze crescono di una a settimana per sede (di più con il pulsante «Prepara con il Copilot»): in alto
// quelle da decidere, sempre tutte; sotto lo storico, a pagine. Filtri per sede e settimana.
// Le vecchie si cancellano da sole (private.purge_copilot_proposals).

export function CopilotBozzePage() {
  if (!copilotApi) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Bozze del Copilot" />
        <Placeholder title="Il Copilot non è attivo" />
      </div>
    );
  }
  return <ProposalList api={copilotApi} />;
}

function ProposalList({ api }: { api: CopilotApi }) {
  const { venues } = useOwnerVenues();
  const [venueId, setVenueId] = useState("");
  const [weekStart, setWeekStart] = useState("");
  const filters = { venueId: venueId || undefined, weekStart: weekStart || undefined };
  const pending = usePendingProposals(api, filters);
  const history = useProposalHistory(api, filters);
  const venueName = new Map(venues.map((v) => [v.id, v.name]));
  const showVenue = venues.length > 1 && !venueId;

  if (venues.length === 0) return <NoVenues />;

  const pendingRows = pending.data?.proposals ?? [];
  const historyRows = history.data?.pages.flatMap((p) => p.proposals) ?? [];
  const filtered = !!(venueId || weekStart);
  const nothingAtAll = pending.isSuccess && history.isSuccess && pendingRows.length === 0 && historyRows.length === 0;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Bozze del Copilot"
        subtitle="Le proposte di turni preparate dal Copilot: si applicano solo quando le approvi."
        actions={<ButtonLink to="/copilot">Chiedi una bozza</ButtonLink>}
      />

      <div className="mb-6 flex flex-wrap gap-3">
        {venues.length > 1 ? (
          <div className="w-56">
            <Select aria-label="Sede" value={venueId} onChange={(e) => setVenueId(e.target.value)}>
              <option value="">Tutte le sedi</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="w-72">
          <Select aria-label="Settimana" value={weekStart} onChange={(e) => setWeekStart(e.target.value)}>
            <option value="">Tutte le settimane</option>
            {weekOptions().map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {pending.isError || history.isError ? (
        <Placeholder title={proposalErrorMessage(pending.error ?? history.error)} />
      ) : pending.isPending || history.isPending ? (
        <Spinner label="Carico le bozze…" />
      ) : nothingAtAll ? (
        filtered ? (
          <Placeholder title="Nessuna bozza con questi filtri" detail="Prova con un'altra sede o un'altra settimana." />
        ) : (
          <Placeholder
            title="Ancora nessuna bozza"
            detail="Chiedi al Copilot, per esempio: «Prepara i turni della prossima settimana»."
            action={
              <ButtonLink to="/copilot" variant="gold">
                Apri il Copilot
              </ButtonLink>
            }
          />
        )
      ) : (
        <div className="flex flex-col gap-8">
          <section aria-labelledby="bozze-da-decidere">
            <h2 id="bozze-da-decidere" className="mb-3 text-sm font-semibold text-t1">
              Da decidere{pendingRows.length > 0 ? ` (${pendingRows.length})` : ""}
            </h2>
            {pendingRows.length === 0 ? (
              <p className="text-sm text-t3">Niente da decidere: le bozze nuove compaiono qui.</p>
            ) : (
              <ProposalRows rows={pendingRows} venueName={venueName} showVenue={showVenue} />
            )}
          </section>

          {historyRows.length > 0 ? (
            <section aria-labelledby="bozze-storico">
              <h2 id="bozze-storico" className="mb-1 text-sm font-semibold text-t1">
                Storico
              </h2>
              <p className="mb-3 text-xs text-t4">
                Le bozze sostituite o scadute restano 30 giorni, quelle decise 12 mesi.
              </p>
              <ProposalRows rows={historyRows} venueName={venueName} showVenue={showVenue} />
              {history.hasNextPage ? (
                <div className="mt-4 flex justify-center">
                  <Button onClick={() => void history.fetchNextPage()} disabled={history.isFetchingNextPage}>
                    {history.isFetchingNextPage ? "Carico…" : "Mostra altre"}
                  </Button>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}

function ProposalRows({
  rows,
  venueName,
  showVenue,
}: {
  rows: ProposalSummary[];
  venueName: Map<string, string>;
  showVenue: boolean;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((p) => (
        <li key={p.id}>
          <Link
            to={`/copilot/bozze/${p.id}`}
            className="focus-gold flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border-2 bg-bg-card px-5 py-4 transition hover:bg-bg-2"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-t1">Settimana {weekLabel(p.weekStart)}</span>
              <span className="block text-xs text-t3">
                {[
                  showVenue ? venueName.get(p.venueId) : null,
                  p.newShifts > 0 ? `${p.newShifts} turni nuovi` : null,
                  `${p.covered} coperti`,
                  p.uncoveredPositions > 0 ? `${p.uncoveredPositions} scoperti` : null,
                  p.warnings > 0 ? `${p.warnings} avvisi` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <Pill tone={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status]}</Pill>
          </Link>
        </li>
      ))}
    </ul>
  );
}
