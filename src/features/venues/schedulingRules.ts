import type { Venue } from "./api";

/**
 * Regole di pianificazione della sede (migration venue_scheduling_rules): riposo
 * minimo tra due turni, ore massime al giorno e alla settimana. In minuti; 0 =
 * nessun vincolo. Le usa il Copilot quando prepara una bozza (regole R6 e R7).
 *
 * Nessun valore preimpostato né suggerito: cambia da paese a paese e da contratto
 * a contratto, la scelta è solo dell'azienda. Le opzioni sotto sono le più comuni.
 */
export type SchedulingRules = {
  minRestMinutes: number;
  maxDailyMinutes: number;
  maxWeeklyMinutes: number;
};

export type SchedulingRuleKey = keyof SchedulingRules;

export const SCHEDULING_RULES: {
  key: SchedulingRuleKey;
  label: string;
  help: string;
  /** Ore nel menu, dopo «Nessun vincolo». */
  hours: readonly number[];
}[] = [
  {
    key: "minRestMinutes",
    label: "Riposo minimo tra due turni",
    help: "Tra la fine di un turno e l'inizio del successivo, anche dopo mezzanotte.",
    hours: [8, 9, 10, 11, 12],
  },
  {
    key: "maxDailyMinutes",
    label: "Ore massime al giorno",
    help: "Somma dei turni di una persona nello stesso giorno, in tutte le sedi.",
    hours: [6, 7, 8, 9, 10, 11, 12, 13],
  },
  {
    key: "maxWeeklyMinutes",
    label: "Ore massime alla settimana",
    help: "Da lunedì a domenica, in tutte le sedi.",
    hours: [20, 24, 30, 36, 38, 40, 45, 48],
  },
];

export function schedulingRulesOf(venue: Pick<Venue, "min_rest_minutes" | "max_daily_minutes" | "max_weekly_minutes">): SchedulingRules {
  return {
    minRestMinutes: venue.min_rest_minutes,
    maxDailyMinutes: venue.max_daily_minutes,
    maxWeeklyMinutes: venue.max_weekly_minutes,
  };
}

/** «Riposo 11 h · 10 h al giorno» oppure «Nessuna regola». */
export function describeSchedulingRules(rules: SchedulingRules): string {
  const parts = [
    rules.minRestMinutes > 0 ? `Riposo ${rules.minRestMinutes / 60} h` : null,
    rules.maxDailyMinutes > 0 ? `${rules.maxDailyMinutes / 60} h al giorno` : null,
    rules.maxWeeklyMinutes > 0 ? `${rules.maxWeeklyMinutes / 60} h a settimana` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "Nessuna regola";
}
