import { CopilotApiError, type PrepareNothing } from "./api";
import { mondayOf, weekLabel } from "./proposals";

// Il pulsante «Prepara con il Copilot» in Turni (M4): quale settimana e cosa dire al
// manager quando non nasce una bozza.

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Le settimane che si possono preparare: solo quelle non ancora iniziate (una bozza
 * di una settimana in corso non si approva più). Prima scelta: quella che il manager
 * sta guardando in Turni, se è futura; altrimenti la prossima.
 */
export function prepareWeeks(viewMonday: string, today: Date = new Date(), count = 6) {
  const next = addDays(mondayOf(today), 7);
  const first = viewMonday > next ? viewMonday : next;
  const options = Array.from({ length: count }, (_, i) => {
    const value = addDays(next, i * 7);
    return { value, label: `${weekLabel(value)}${i === 0 ? " (prossima)" : ""}` };
  });
  if (!options.some((o) => o.value === first)) options.push({ value: first, label: weekLabel(first) });
  return { options, initial: first };
}

export function nothingMessage(reason: PrepareNothing): string {
  switch (reason) {
    case "empty_source":
      return "Nella settimana prima non ci sono turni da ripetere. Prova con un modello di settimana.";
    case "nothing_to_create":
      return "Quei turni ci sono già, o la sede è chiusa in quei giorni: non c'è niente da creare.";
    case "no_draft_shifts":
      return "In questa settimana non ci sono turni in bozza da riempire.";
    case "all_covered":
      return "I turni in bozza di questa settimana sono già tutti coperti.";
  }
}

export function prepareErrorMessage(error: unknown): string {
  const code = error instanceof CopilotApiError ? error.code : "unavailable";
  switch (code) {
    case "not_allowed":
      return "Non puoi preparare i turni di questa sede.";
    case "workspace_read_only":
      return "L'azienda è in sola lettura: non si possono preparare bozze.";
    case "week_started":
      return "Questa settimana è già iniziata: scegline una che deve ancora cominciare.";
    case "unknown_week_template":
      return "Questo modello non c'è più: scegline un altro.";
    case "unauthorized":
      return "La sessione è scaduta: accedi di nuovo.";
    default:
      return "Il Copilot non risponde. Riprova tra poco.";
  }
}
