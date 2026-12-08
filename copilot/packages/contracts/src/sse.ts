import { z } from "zod";

// Eventi dello stream della chat (specifica, sezione "API del Copilot ed eventi SSE").
// Lo stesso schema lo usano il Copilot (che li manda) e la dashboard (che li legge):
// se cambia da una parte, la compilazione si rompe dall'altra.

const sourceItem = z.object({
  kind: z.enum(["shift", "absence", "person"]),
  id: z.string().min(1),
  label: z.string(),
});

export const sseEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("meta"), conversationId: z.string().min(1), messageId: z.string().min(1) }),
  z.object({ type: z.literal("token"), text: z.string() }),
  z.object({ type: z.literal("tool_start"), tool: z.string().min(1), label: z.string() }),
  z.object({ type: z.literal("tool_end"), tool: z.string().min(1), ok: z.boolean() }),
  z.object({ type: z.literal("proposal"), proposalId: z.string().min(1), summary: z.string() }),
  z.object({ type: z.literal("sources"), items: z.array(sourceItem) }),
  z.object({ type: z.literal("error"), code: z.string().min(1), message: z.string() }),
  z.object({ type: z.literal("done") }),
]);

export type SseEvent = z.infer<typeof sseEventSchema>;
export type SseEventType = SseEvent["type"];

/** Una riga SSE: `event:` con il tipo, `data:` con il JSON, riga vuota finale. */
export function encodeSseEvent(event: SseEvent): string {
  const { type, ...data } = sseEventSchema.parse(event);
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
}
