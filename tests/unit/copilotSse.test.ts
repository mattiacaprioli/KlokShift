import { describe, expect, it } from "vitest";
import { encodeSseEvent, type SseEvent } from "../../web/src/copilot/contracts";
import { readSseEvents } from "../../web/src/copilot/sse";

/** Un body che arriva a pezzi, come dalla rete. */
function bodyOf(...chunks: string[]) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
}

async function collect(body: ReadableStream<Uint8Array>) {
  const out = [];
  for await (const e of readSseEvents(body)) out.push(e);
  return out;
}

describe("readSseEvents", () => {
  it("legge esattamente quello che scrive il server (encodeSseEvent)", async () => {
    // Il test che mancava: fino al 05/12 i casi qui sotto erano scritti a mano con il
    // tipo dentro `data`, il server invece lo mette in `event:`. Tutti gli eventi
    // venivano scartati e la chat mostrava «risposta interrotta».
    const sent: SseEvent[] = [
      { type: "meta", conversationId: "c-1", messageId: "m-1" },
      { type: "tool_start", tool: "klokshift_list_shifts", label: "Controllo i turni" },
      { type: "tool_end", tool: "klokshift_list_shifts", ok: true },
      { type: "token", text: "Lavorano Emma e Luca." },
      { type: "error", code: "too_many_steps", message: "Troppe ricerche." },
      { type: "done" },
    ];
    expect(await collect(bodyOf(...sent.map(encodeSseEvent)))).toEqual(sent);
  });

  it("legge più eventi nello stesso pezzo", async () => {
    const events = await collect(
      bodyOf('event: token\ndata: {"type":"token","text":"Ciao"}\n\nevent: done\ndata: {"type":"done"}\n\n'),
    );
    expect(events).toEqual([{ type: "token", text: "Ciao" }, { type: "done" }]);
  });

  it("ricompone un evento spezzato fra due pezzi di rete", async () => {
    const events = await collect(bodyOf('event: token\ndata: {"type":"tok', 'en","text":"Emma"}\n', "\n"));
    expect(events).toEqual([{ type: "token", text: "Emma" }]);
  });

  it("una lettera accentata spezzata a metà resta intera", async () => {
    const bytes = new TextEncoder().encode('data: {"type":"token","text":"è"}\n\n');
    const cut = bytes.indexOf(0xc3) + 1; // dentro i due byte di «è»
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut));
        controller.enqueue(bytes.slice(cut));
        controller.close();
      },
    });
    expect(await collect(body)).toEqual([{ type: "token", text: "è" }]);
  });

  it("accetta anche le righe con \\r\\n", async () => {
    expect(await collect(bodyOf('data: {"type":"done"}\r\n\r\n'))).toEqual([{ type: "done" }]);
  });

  it("scarta quello che non rispetta il contratto, senza fermarsi", async () => {
    const events = await collect(
      bodyOf('data: non json\n\ndata: {"type":"sconosciuto"}\n\n: commento\n\ndata: {"type":"done"}\n\n'),
    );
    expect(events).toEqual([{ type: "done" }]);
  });
});
