import { Link } from "react-router-dom";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import type { CopilotApi } from "../copilot/api";
import { copilotApi } from "../copilot/client";
import type { ProposalSummary } from "../copilot/contracts";
import { proposalErrorMessage, STATUS_LABEL, STATUS_TONE, weekLabel } from "../copilot/proposals";
import { useProposalLists } from "../copilot/useProposals";
import { NoVenues } from "../venues/NoVenues";
import { ButtonLink, PageHeader, Pill, Placeholder, Spinner } from "../ui/primitives";

export function CopilotBozzePage() {
  if (!copilotApi) {
    return (
      <>
        <PageHeader title="Bozze del Copilot" />
        <Placeholder title="Il Copilot non è attivo" />
      </>
    );
  }
  return <ProposalList api={copilotApi} />;
}

/** Prima quelle da decidere, poi le altre dalla più recente. */
function byUrgency(a: ProposalSummary, b: ProposalSummary): number {
  const pa = a.status === "pending" ? 0 : 1;
  const pb = b.status === "pending" ? 0 : 1;
  return pa - pb || b.createdAt.localeCompare(a.createdAt);
}

function ProposalList({ api }: { api: CopilotApi }) {
  const { venues } = useOwnerVenues();
  const lists = useProposalLists(
    api,
    venues.map((v) => v.id),
  );

  if (venues.length === 0) return <NoVenues />;

  const header = (
    <PageHeader
      title="Bozze del Copilot"
      subtitle="Le proposte di turni preparate dal Copilot: si applicano solo quando le approvi."
      actions={<ButtonLink to="/copilot">Chiedi una bozza</ButtonLink>}
    />
  );

  const failed = lists.find((q) => q.isError);
  if (failed || lists.some((q) => q.isPending)) {
    return (
      <div className="max-w-4xl">
        {header}
        {failed ? <Placeholder title={proposalErrorMessage(failed.error)} /> : <Spinner label="Carico le bozze…" />}
      </div>
    );
  }

  const proposals = lists.flatMap((q) => q.data ?? []).sort(byUrgency);
  const venueName = new Map(venues.map((v) => [v.id, v.name]));

  return (
    <div className="max-w-4xl">
      {header}
      {proposals.length === 0 ? (
        <Placeholder
          title="Ancora nessuna bozza"
          detail="Chiedi al Copilot, per esempio: «Prepara i turni della prossima settimana»."
          action={<ButtonLink to="/copilot" variant="gold">Apri il Copilot</ButtonLink>}
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {proposals.map((p) => (
            <li key={p.id}>
              <Link
                to={`/copilot/bozze/${p.id}`}
                className="focus-gold flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border-2 bg-bg-card px-5 py-4 transition hover:bg-bg-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-t1">Settimana {weekLabel(p.weekStart)}</span>
                  <span className="block text-xs text-t3">
                    {[
                      venues.length > 1 ? venueName.get(p.venueId) : null,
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
      )}
    </div>
  );
}
