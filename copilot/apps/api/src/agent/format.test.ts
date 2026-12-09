import { describe, expect, it } from "vitest";
import { humanizeDates, polishAnswer, stripIds } from "./format.js";

const now = new Date("2026-12-09T13:00:00Z");

describe("humanizeDates", () => {
  it("le date diventano italiane, senza l'anno se è quello in corso", () => {
    expect(humanizeDates("La prossima settimana (dal 2026-12-14 al 2026-12-20) è pronta.", now)).toBe(
      "La prossima settimana (dal 14 dicembre al 20 dicembre) è pronta.",
    );
    expect(humanizeDates("Assente il 2027-01-03.", now)).toBe("Assente il 3 gennaio 2027.");
  });

  it("non tocca date impossibili, orari e id", () => {
    expect(humanizeDates("2026-02-31", now)).toBe("2026-02-31");
    expect(humanizeDates("dalle 18:00 alle 23:00", now)).toBe("dalle 18:00 alle 23:00");
    expect(humanizeDates("x-2026-12-14-y e 12026-12-14", now)).toBe("x-2026-12-14-y e 12026-12-14");
  });
});

describe("stripIds", () => {
  it("toglie gli id e le righe che restano solo un'etichetta", () => {
    expect(stripIds("La bozza è pronta.\n- ID della proposta: `13847bfe-b5fa-4eb0-b0fb-17799b8045b4`\n- Turni nuovi: 5")).toBe(
      "La bozza è pronta.\n- Turni nuovi: 5",
    );
    expect(stripIds("Ho usato la sede 11111111-1111-4111-8111-111111111111, Centro.")).toBe("Ho usato la sede, Centro.");
  });

  it("insieme alle date", () => {
    expect(polishAnswer("Settimana del 2026-12-14 (id 13847bfe-b5fa-4eb0-b0fb-17799b8045b4).", now)).toBe("Settimana del 14 dicembre (id).");
  });
});
