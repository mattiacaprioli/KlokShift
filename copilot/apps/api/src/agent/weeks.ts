import { createMiddleware } from "langchain";

// «Prepara la settimana dal 4 gennaio», scritto a dicembre: un modello piccolo mette
// l'anno in corso (una settimana passata) o un giorno che non è lunedì. Preparare una
// settimana passata non ha senso, quindi qui la data si corregge prima della chiamata.

const DAY_MS = 86_400_000;
const PROPOSE_TOOL = "klokshift_propose_schedule";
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

export function upcomingWeek(todayIso: string) {
  return createMiddleware({
    name: "UpcomingWeek",
    wrapToolCall: async (request, handler) => {
      if (request.toolCall.name !== PROPOSE_TOOL) return handler(request);
      const args = (request.toolCall.args ?? {}) as Record<string, unknown>;
      const fixed: Record<string, unknown> = { ...args };
      if (typeof args.weekStart === "string") fixed.weekStart = upcomingWeekStart(args.weekStart, todayIso);
      // La settimana da ripetere può essere passata: si porta solo al suo lunedì.
      if (typeof args.copyFromWeek === "string" && ISO.test(args.copyFromWeek)) fixed.copyFromWeek = mondayOf(args.copyFromWeek);
      return handler({ ...request, toolCall: { ...request.toolCall, args: fixed } });
    },
  });
}
