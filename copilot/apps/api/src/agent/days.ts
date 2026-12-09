// I giorni della settimana che il manager ha SCRITTO. Serve alla regola «i giorni dei
// modelli li decide il manager»: un modello piccolo, davanti a «prepara la settimana dai
// modelli», sceglie da solo lunedì–venerdì. Il prompt non basta; il codice controlla che
// ogni giorno passato allo strumento si trovi nei messaggi del manager.

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const ALL: Weekday[] = [1, 2, 3, 4, 5, 6, 7];

/** Nome intero, plurale e abbreviazione, senza accenti (il testo si normalizza prima). */
const WORDS: Record<string, Weekday> = {
  lunedi: 1, lun: 1,
  martedi: 2, mar: 2,
  mercoledi: 3, mer: 3,
  giovedi: 4, gio: 4,
  venerdi: 5, ven: 5,
  sabato: 6, sabati: 6, sab: 6,
  domenica: 7, domeniche: 7, dom: 7,
};

/** Minuscolo, senza accenti: «Lunedì» e «lunedi» sono lo stesso giorno. */
export function normalize(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** «lunedì» → 1; undefined se non è un giorno. */
export function weekdayOf(word: string): Weekday | undefined {
  return WORDS[normalize(word).trim()];
}

function range(from: Weekday, to: Weekday): Weekday[] {
  const out: Weekday[] = [];
  // «da venerdì a lunedì» passa dal fine settimana.
  for (let d = from; ; d = ((d % 7) + 1) as Weekday) {
    out.push(d);
    if (d === to) return out;
  }
}

const DAY = `(${Object.keys(WORDS).join("|")})`;
const RANGES = [
  new RegExp(`\\bdal?\\s+${DAY}\\s+(?:al?|fino\\s+a(?:l)?)\\s+${DAY}\\b`, "g"), // da lunedì a venerdì, dal lun al ven
  new RegExp(`\\b${DAY}\\s*[-–]\\s*${DAY}\\b`, "g"), // lun-ven
];
const EVERY_DAY = /\b(tutti i giorni|ogni giorno|tutta la settimana|7 giorni su 7|sette giorni su sette)\b/;
const WEEKEND = /\b(weekend|week-end|fine settimana)\b/;
const WEEKDAYS = /\b(feriali|infrasettimanali|giorni lavorativi)\b/;

/** Tutti i giorni nominati in un testo: nomi, abbreviazioni, intervalli e modi di dire. */
export function daysMentioned(text: string): Set<Weekday> {
  const t = normalize(text);
  const days = new Set<Weekday>();
  if (EVERY_DAY.test(t)) ALL.forEach((d) => days.add(d));
  if (WEEKEND.test(t)) [6, 7].forEach((d) => days.add(d as Weekday));
  if (WEEKDAYS.test(t)) [1, 2, 3, 4, 5].forEach((d) => days.add(d as Weekday));
  for (const pattern of RANGES) {
    for (const m of t.matchAll(pattern)) range(WORDS[m[1]!]!, WORDS[m[2]!]!).forEach((d) => days.add(d));
  }
  for (const word of t.split(/[^a-z]+/)) {
    const day = WORDS[word];
    if (day) days.add(day);
  }
  return days;
}
