import { createMiddleware, ToolMessage } from "langchain";

// La sede della conversazione è scelta dal manager nella UI. Un modello piccolo copia
// male gli UUID (stringa vuota, id inventati) e lo strumento risponde «formato non
// valido» o «non hai accesso». Qui l'id sbagliato si corregge prima della chiamata.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

function takesVenue(schema: unknown): boolean {
  if (!schema || typeof schema !== "object") return false;
  const s = schema as { shape?: unknown; properties?: unknown };
  const props = s.shape ?? s.properties;
  return !!props && typeof props === "object" && "venueId" in props;
}

function textOf(result: unknown): string {
  if (!ToolMessage.isInstance(result)) return "";
  return typeof result.content === "string" ? result.content : JSON.stringify(result.content);
}

/**
 * Un venueId è buono se è la sede della conversazione o se è comparso nel risultato di
 * uno strumento di questo messaggio (es. list_venues, quando il manager nomina un'altra
 * sede). Ogni altro valore (vuoto, mancante, inventato) diventa la sede della conversazione.
 */
export function conversationVenue(venueId: string | undefined) {
  const known = new Set(venueId ? [venueId.toLowerCase()] : []);

  return createMiddleware({
    name: "ConversationVenue",
    wrapToolCall: async (request, handler) => {
      const args = (request.toolCall.args ?? {}) as Record<string, unknown>;
      const wants = "venueId" in args || takesVenue(request.tool?.schema);
      const given = typeof args.venueId === "string" ? args.venueId.trim().toLowerCase() : "";
      const next =
        venueId && wants && !known.has(given)
          ? { ...request, toolCall: { ...request.toolCall, args: { ...args, venueId } } }
          : request;

      const result = await handler(next);
      for (const id of textOf(result).match(UUID) ?? []) known.add(id.toLowerCase());
      return result;
    },
  });
}
