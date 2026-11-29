import { describe, expect, it } from "vitest";
import { encodeSseEvent, sseEventSchema } from "./sse.js";

describe("eventi SSE", () => {
  it("codifica un evento con tipo e dati separati", () => {
    expect(encodeSseEvent({ type: "token", text: "Ciao" })).toBe('event: token\ndata: {"text":"Ciao"}\n\n');
  });

  it("codifica done senza dati", () => {
    expect(encodeSseEvent({ type: "done" })).toBe("event: done\ndata: {}\n\n");
  });

  it("rifiuta un tipo sconosciuto", () => {
    expect(sseEventSchema.safeParse({ type: "pensiero", text: "x" }).success).toBe(false);
  });

  it("rifiuta un evento a cui manca un campo", () => {
    expect(sseEventSchema.safeParse({ type: "proposal", summary: "bozza" }).success).toBe(false);
  });
});
