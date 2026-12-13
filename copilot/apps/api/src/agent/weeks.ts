import { createMiddleware } from "langchain";

// «Prepara la settimana dal 4 gennaio», scritto a dicembre: un modello piccolo mette
// l'anno in corso (una settimana passata) o un giorno che non è lunedì. Preparare una
// settimana passata non ha senso, quindi qui la data si corregge prima della chiamata.

const DAY_MS = 86_400_000;
// La bozza nuova (propose_schedule) e quella cambiata (change_proposal): stessa regola sulla settimana.
const WEEK_TOOLS = new Set(["klokshift_propose_schedule", "klokshift_change_proposal"]);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const parse = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Il lunedì della settimana di quel giorno. */
export function mondayOf(day: string): string {
  const t = parse(day);
  const dow = new Date(t).getUTCDay() || 7; // lunedì = 1, domenica = 7
  return iso(t - (dow - 1) * DAY_MS);
}

/** La settimana da preparare: il lunedì, e mai nel passato (la data senza anno è la prossima). */
export function upcomingWeekStart(weekStart: string, todayIso: string): string {
  if (!ISO.test(weekStart) || Number.isNaN(parse(weekStart))) return weekStart;
  const thisMonday = mondayOf(todayIso);
  let monday = mondayOf(weekStart);
  if (monday >= thisMonday) return monday;
  // Nel passato: lo stesso giorno e mese, nella prima occorrenza da questa settimana in poi
  // (il modello a volte scrive anche anni di distanza, es. 2024 per «4 gennaio»).
  const year = Number(todayIso.slice(0, 4));
  for (const y of [year, year + 1]) {
    const candidate = `${y}${weekStart.slice(4)}`;
    if (Number.isNaN(parse(candidate))) continue;
    if (mondayOf(candidate) >= thisMonday) return mondayOf(candidate);
  }
  return monday;
}

const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/**
 * La prima data scritta dal manager («l'11 gennaio», «dal 4 al 10 gennaio», «14/12»), come
 * prossima occorrenza da oggi. Serve quando il modello dimentica la settimana: «nella bozza
 * dell'11 gennaio metti Carlo lunedì» arrivava allo strumento senza settimana.
 */
export function firstDateMentioned(text: string, todayIso: string): string | null {
  const t = text.toLowerCase();
  const named = t.match(new RegExp(`\\b(\\d{1,2})(?:\\s+al\\s+\\d{1,2})?\\s+(${MONTHS.join("|")})\\b`));
  const numeric = t.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  const pick = named ? { day: Number(named[1]), month: MONTHS.indexOf(named[2]!) + 1 } : numeric ? { day: Number(numeric[1]), month: Number(numeric[2]) } : null;
  if (!pick || pick.month < 1 || pick.month > 12 || pick.day < 1 || pick.day > 31) return null;
  const year = Number(todayIso.slice(0, 4));
  for (const y of [year, year + 1]) {
    const iso = `${y}-${String(pick.month).padStart(2, "0")}-${String(pick.day).padStart(2, "0")}`;
    if (Number.isNaN(parse(iso)) || iso.slice(5) !== new Date(parse(iso)).toISOString().slice(5, 10)) continue;
    if (mondayOf(iso) >= mondayOf(todayIso)) return iso;
  }
  return null;
}

export function upcomingWeek(todayIso: string, latestUserText = "") {
  return createMiddleware({
    name: "UpcomingWeek",
    wrapToolCall: async (request, handler) => {
      if (!WEEK_TOOLS.has(request.toolCall.name)) return handler(request);
      const args = (request.toolCall.args ?? {}) as Record<string, unknown>;
      const fixed: Record<string, unknown> = { ...args };
      if (typeof args.weekStart === "string") fixed.weekStart = upcomingWeekStart(args.weekStart, todayIso);
      else {
        // Settimana dimenticata dal modello: quella della data scritta dal manager, se c'è.
        const said = firstDateMentioned(latestUserText, todayIso);
        if (said) fixed.weekStart = mondayOf(said);
      }
      // La settimana da ripetere può essere passata: si porta solo al suo lunedì.
      if (typeof args.copyFromWeek === "string" && ISO.test(args.copyFromWeek)) fixed.copyFromWeek = mondayOf(args.copyFromWeek);
      return handler({ ...request, toolCall: { ...request.toolCall, args: fixed } });
    },
  });
}
