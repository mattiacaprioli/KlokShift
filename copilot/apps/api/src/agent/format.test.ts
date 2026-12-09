import { describe, expect, it } from "vitest";
import { humanizeDates } from "./format.js";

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
