import { createMiddleware, ToolMessage } from "langchain";
import { normalize } from "./days.js";

// «Chi lavora stasera?»: il modello leggeva il giorno giusto ma elencava anche il pranzo.
// La parte del giorno la applica il codice sul risultato di list_shifts.

export type DayPart = "sera" | "mattina";

/** «stasera», «stanotte» → sera; «stamattina», «stamani» → mattina. */
export function dayPartMentioned(text: string): DayPart | null {
  const t = normalize(text);
  if (/\b(stasera|stanotte)\b/.test(t)) return "sera";
  if (/\b(stamattina|stamani)\b/.test(t)) return "mattina";
  return null;
}

/** La sera: i turni che iniziano dalle 17; la mattina: quelli che iniziano prima delle 12. */
export function inPart(start: string, part: DayPart): boolean {
  return part === "sera" ? start >= "17:00" : start < "12:00";
}

const NOTE: Record<DayPart, string> = {
  sera: "Solo i turni della sera (che iniziano dalle 17): il manager ha chiesto «stasera».",
  mattina: "Solo i turni della mattina (che iniziano prima delle 12): il manager ha chiesto «stamattina».",
};

export function dayPartFilter(latestUserText = "") {
  const part = dayPartMentioned(latestUserText);
  return createMiddleware({
    name: "DayPartFilter",
    wrapToolCall: async (request, handler) => {
      const result = await handler(request);
      if (!part || request.toolCall.name !== "klokshift_list_shifts" || !ToolMessage.isInstance(result) || typeof result.content !== "string") {
        return result;
      }
      let data: { shifts?: { start?: string }[] };
      try {
        data = JSON.parse(result.content);
      } catch {
        return result;
      }
      if (!Array.isArray(data.shifts)) return result;
      const shifts = data.shifts.filter((s) => typeof s.start === "string" && inPart(s.start, part));
      return new ToolMessage({
        content: JSON.stringify({ ...data, shifts, note: NOTE[part] }),
        tool_call_id: result.tool_call_id,
        name: result.name,
        artifact: result.artifact,
        status: result.status,
      });
    },
  });
}
