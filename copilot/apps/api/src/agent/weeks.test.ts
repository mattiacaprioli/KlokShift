import { describe, expect, it } from "vitest";
import { firstDateMentioned, mondayOf, upcomingWeekStart } from "./weeks.js";

const TODAY = "2026-12-13"; // domenica

describe("upcomingWeekStart", () => {
  it.each([
    ["2026-01-04", "2027-01-04"], // «4 gennaio» con l'anno sbagliato
    ["2024-01-04", "2027-01-04"], // anche più anni indietro
    ["2025-12-21", "2026-12-21"], // stesso anno di oggi, più avanti
    ["2027-01-04", "2027-01-04"],
    ["2027-01-06", "2027-01-04"], // un mercoledì: il suo lunedì
    ["2026-12-07", "2026-12-07"], // questa settimana resta
    ["2026-12-14", "2026-12-14"],
    ["non-una-data", "non-una-data"],
  ])("%s → %s", (given, expected) => expect(upcomingWeekStart(given, TODAY)).toBe(expected));
});

describe("mondayOf", () => {
  it("domenica appartiene alla settimana che finisce quel giorno", () => {
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
  });
});

describe("firstDateMentioned", () => {
  it.each([
    ["Nella bozza dell'11 gennaio metti Carlo lunedì", "2027-01-11"],
    ["prepara dal 4 al 10 gennaio", "2027-01-04"],
    ["la settimana del 21 dicembre", "2026-12-21"],
    ["turni del 14/12", "2026-12-14"],
    ["metti Carlo lunedì", null],
    ["il 31 febbraio", null],
  ])("%s → %s", (text, expected) => expect(firstDateMentioned(text, TODAY)).toBe(expected));
});
