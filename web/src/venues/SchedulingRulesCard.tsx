import type { Venue } from "@/features/venues/api";
import { useSetVenueSchedulingRules } from "@/features/venues/hooks";
import {
  SCHEDULING_RULES,
  schedulingRulesOf,
  type SchedulingRuleKey,
  type SchedulingRules,
} from "@/features/venues/schedulingRules";
import { userErrorMessage } from "@/lib/errors";
import { Card, Select } from "../ui/primitives";
import { useToast } from "../ui/Toast";

/**
 * Riposo minimo e ore massime della sede, per chi ha il permesso «Sede». Come la
 * pausa: ogni scelta salva subito. «Nessun vincolo» vale 0. Nessun valore suggerito.
 * Il Copilot non propone mai una bozza che le viola.
 */
export function SchedulingRulesCard({
  venue,
  embedded = false,
}: {
  venue: Venue;
  /** Nel modal sede usa il contenitore del pannello. */
  embedded?: boolean;
}) {
  const save = useSetVenueSchedulingRules();
  const toast = useToast();
  const current = schedulingRulesOf(venue);

  function update(key: SchedulingRuleKey, minutes: number) {
    const next: SchedulingRules = { ...current, [key]: minutes };
    save.mutate(
      { venueId: venue.id, ...next },
      { onError: (error) => toast.show(userErrorMessage(error), "error") }
    );
  }

  const content = (
    <section>
      <span className="text-xs font-semibold uppercase tracking-wider text-gold">
        Turni
      </span>
      <h2 className="mt-1 font-serif text-lg text-t1">Regole dei turni</h2>
      <p className="mt-1 max-w-xl text-sm leading-5 text-t3">
        Valgono per le bozze del Copilot: non propone mai turni che le superano.
        Sceglile in base al contratto che applichi.
      </p>

      <div className="mt-4 space-y-4">
        {SCHEDULING_RULES.map((rule) => {
          const minutes = current[rule.key];
          // Un valore salvato fuori dall'elenco (es. da un'altra versione) resta visibile.
          const options = [...new Set([...rule.hours.map((h) => h * 60), ...(minutes > 0 ? [minutes] : [])])].sort(
            (a, b) => a - b
          );
          return (
            <div key={rule.key} className="border-t border-border-2 pt-4">
              <p className="text-sm font-semibold text-t1">{rule.label}</p>
              <p className="mt-0.5 text-xs leading-5 text-t3">{rule.help}</p>
              <div className="mt-2">
                <Select
                  aria-label={rule.label}
                  value={minutes}
                  disabled={save.isPending}
                  onChange={(event) => update(rule.key, Number(event.target.value))}
                  className="w-auto"
                >
                  <option value={0}>Nessun vincolo</option>
                  {options.map((value) => (
                    <option key={value} value={value}>
                      {value / 60} ore
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );

  return embedded ? content : <Card className="mt-6 max-w-2xl">{content}</Card>;
}
