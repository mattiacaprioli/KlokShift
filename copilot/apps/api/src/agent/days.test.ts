import { describe, expect, it } from "vitest";
import { daysMentioned } from "./days.js";

const days = (text: string) => [...daysMentioned(text)].sort();

describe("daysMentioned", () => {
  it("nessun giorno se il manager non li ha scritti", () => {
    expect(days("Prepara la settimana prossima usando i modelli di turno")).toEqual([]);
  });

  it("nomi, abbreviazioni, maiuscole e accenti", () => {
    expect(days("Mattina lunedì e Mercoledi, Responsabile SAB")).toEqual([1, 3, 6]);
  });

  it("intervalli", () => {
    expect(days("Mattina da lunedì a venerdì")).toEqual([1, 2, 3, 4, 5]);
    expect(days("dal mar al gio")).toEqual([2, 3, 4]);
    expect(days("lun-mer")).toEqual([1, 2, 3]);
    expect(days("da venerdì a lunedì")).toEqual([1, 5, 6, 7]);
  });

  it("modi di dire", () => {
    expect(days("tutti i giorni")).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(days("solo nel weekend")).toEqual([6, 7]);
    expect(days("i giorni feriali")).toEqual([1, 2, 3, 4, 5]);
  });

  it("parole che contengono un giorno non contano", () => {
    expect(days("il mare e la merenda, domani")).toEqual([]);
  });
});
