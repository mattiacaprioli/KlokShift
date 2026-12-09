import { describe, expect, it } from "vitest";
import { conversationDateLabel, conversationTitle } from "../../web/src/copilot/conversations";

const now = new Date("2026-12-09T13:30:00Z"); // 14:30 a Roma

describe("storico del Copilot", () => {
  it("oggi e ieri con l'ora, prima solo il giorno", () => {
    expect(conversationDateLabel("2026-12-09T08:05:00Z", now)).toBe("oggi 09:05");
    expect(conversationDateLabel("2026-12-08T19:00:00Z", now)).toBe("ieri 20:00");
    expect(conversationDateLabel("2026-12-03T10:00:00Z", now)).toBe("3 dic");
  });

  it("il giorno è quello di Roma, non quello UTC", () => {
    // 23:30 UTC dell'8 = 00:30 del 9 a Roma: è di oggi.
    expect(conversationDateLabel("2026-12-08T23:30:00Z", now)).toBe("oggi 00:30");
  });

  it("senza titolo lo dice", () => {
    expect(conversationTitle(null)).toBe("Conversazione senza domande");
    expect(conversationTitle("Chi lavora sabato?")).toBe("Chi lavora sabato?");
  });
});
