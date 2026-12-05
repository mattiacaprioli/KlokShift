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

function parseBlock(block: string): SseEvent | null {
  const data = block
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).replace(/^ /, ""))
    .join("\n");
  if (!data) return null;
  try {
    const parsed = sseEventSchema.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
