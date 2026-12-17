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

export interface VenueRef {
  id: string;
  name: string;
}

const plain = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** La sede che il manager ha nominato nel messaggio («a Porto»), se è una sola. */
export function venueMentioned(venues: readonly VenueRef[], text: string): VenueRef | null {
  const words = ` ${plain(text)} `;
  const found = venues.filter((v) => plain(v.name) && words.includes(` ${plain(v.name)} `));
  return found.length === 1 ? found[0]! : null;
}

/**
 * Un venueId è buono se è una delle sedi dell'utente o se è comparso nel risultato di uno
 * strumento di questo messaggio. Ogni altro valore (vuoto, mancante, inventato) diventa la
 * sede della conversazione; ma se il manager ha nominato un'altra sede («chi lavora a Porto?»)
 * e il modello ha lasciato quella della conversazione, vale la sede nominata.
 */
export function conversationVenue(venueId: string | undefined, venues: readonly VenueRef[] = [], latestUserText = "") {
  const known = new Set([...(venueId ? [venueId] : []), ...venues.map((v) => v.id)].map((id) => id.toLowerCase()));
  const mentioned = venueMentioned(venues, latestUserText);
  const target = mentioned?.id ?? venueId;

  return createMiddleware({
    name: "ConversationVenue",
    wrapToolCall: async (request, handler) => {
      const args = (request.toolCall.args ?? {}) as Record<string, unknown>;
      const wants = "venueId" in args || takesVenue(request.tool?.schema);
      const given = typeof args.venueId === "string" ? args.venueId.trim().toLowerCase() : "";
      const wrong = !known.has(given) || (mentioned !== null && given === venueId?.toLowerCase());
      const next =
        target && wants && wrong && given !== target.toLowerCase()
          ? { ...request, toolCall: { ...request.toolCall, args: { ...args, venueId: target } } }
          : request;

      const result = await handler(next);
      for (const id of textOf(result).match(UUID) ?? []) known.add(id.toLowerCase());
      return result;
    },
  });
}
