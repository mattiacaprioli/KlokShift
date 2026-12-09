// Ritocchi deterministici alla risposta finale, prima che arrivi al manager.
// Un modello piccolo copia le date come le legge negli strumenti (2026-12-14):
// il prompt chiede l'italiano, il codice lo garantisce.

const TIME_ZONE = "Europe/Rome";
const DAY_MONTH = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", timeZone: "UTC" });
const YEAR_OF = new Intl.DateTimeFormat("en-CA", { year: "numeric", timeZone: TIME_ZONE });

/** Una data AAAA-MM-GG valida, non dentro un numero più lungo o un id. */
const ISO_DATE = /(?<![\w-])(\d{4})-(\d{2})-(\d{2})(?![\w-])/g;

/** "2026-12-14" → "14 dicembre"; con l'anno solo se non è quello in corso. */
export function humanizeDates(text: string, now: Date = new Date()): string {
  const currentYear = YEAR_OF.format(now);
  return text.replace(ISO_DATE, (match, y: string, m: string, d: string) => {
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    // 2026-02-31 non esiste: meglio lasciarla com'è che scrivere un giorno sbagliato.
    if (date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return match;
    const label = DAY_MONTH.format(date);
    return y === currentYear ? label : `${label} ${y}`;
  });
}

const UUID = /`?\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b`?/gi;

/**
 * Niente id nella risposta: al manager non servono e non li deve vedere (il prompt lo
 * chiede, un modello piccolo a volte li copia dallo strumento). Una riga che resta solo
 * un'etichetta («ID della proposta:») sparisce del tutto.
 */
export function stripIds(text: string): string {
  return text
    .split("\n")
    .flatMap((line) => {
      if (!UUID.test(line)) return [line];
      UUID.lastIndex = 0;
      const cleaned = line.replace(UUID, "").replace(/\s+([,.;)])/g, "$1").trimEnd();
      return /^[\s>*-]*[^:]*:\s*$/.test(cleaned) ? [] : [cleaned];
    })
    .join("\n");
}

/** Tutti i ritocchi, nell'ordine: prima gli id, poi le date. */
export function polishAnswer(text: string, now: Date = new Date()): string {
  return humanizeDates(stripIds(text), now);
}
