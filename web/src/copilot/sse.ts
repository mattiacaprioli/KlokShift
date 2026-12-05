import { sseEventSchema, type SseEvent } from "./contracts";

/**
 * Legge una risposta `text/event-stream` e restituisce gli eventi uno alla volta.
 *
 * Non si usa `EventSource` del browser: fa solo GET e non manda l'header
 * Authorization. Qui c'è un POST con il token, quindi si legge il body a mano.
 * Un evento può arrivare spezzato in più pezzi di rete: si accumula fino alla
 * riga vuota che lo chiude. Gli eventi che non rispettano il contratto si
 * scartano (es. un tipo nuovo del server che questa versione non conosce).
 */
export async function* readSseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  // `stream: true`: una lettera accentata spezzata fra due pezzi resta intera.
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
      let end: number;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const event = parseBlock(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        if (event) yield event;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Un evento è `event: <tipo>` + `data: <json senza il tipo>` (come lo scrive
 * encodeSseEvent nel servizio): il tipo si rimette nel payload prima di validare.
 */
function parseBlock(block: string): SseEvent | null {
  let type: string | undefined;
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) type = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  if (data.length === 0) return null;
  try {
    const payload: unknown = JSON.parse(data.join("\n"));
    if (typeof payload !== "object" || payload === null) return null;
    const parsed = sseEventSchema.safeParse(type ? { ...payload, type } : payload);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
