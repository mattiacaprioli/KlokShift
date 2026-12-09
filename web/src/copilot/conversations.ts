// Lo storico delle conversazioni, senza React: titoli e date come li legge il manager.
// Provato in tests/unit/copilotConversations.

const TIME = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });
const DAY = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", timeZone: "Europe/Rome" });
const ROME_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }); // AAAA-MM-GG

/** Il giorno a Roma: una chat delle 00:30 è di oggi anche se in UTC è ieri. */
const romeDay = (date: Date) => ROME_DATE.format(date);

/** "oggi 14:20", "ieri 09:05", "3 dic". */
export function conversationDateLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const yesterday = new Date(now);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (romeDay(date) === romeDay(now)) return `oggi ${TIME.format(date)}`;
  if (romeDay(date) === romeDay(yesterday)) return `ieri ${TIME.format(date)}`;
  return DAY.format(date).replace(".", "");
}

/** Il titolo è la prima domanda; prima della prima domanda non ce n'è uno. */
export function conversationTitle(title: string | null): string {
  return title?.trim() || "Conversazione senza domande";
}
