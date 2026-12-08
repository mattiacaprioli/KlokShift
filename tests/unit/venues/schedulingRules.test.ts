import { describe, expect, it } from "vitest";
import {
  SCHEDULING_RULES,
  describeSchedulingRules,
  schedulingRulesOf,
} from "@/features/venues/schedulingRules";

describe("regole dei turni della sede", () => {
  it("senza regole lo dice", () => {
    expect(describeSchedulingRules({ minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 0 })).toBe("Nessuna regola");
  });

  it("riassume solo quelle attive", () => {
    expect(describeSchedulingRules({ minRestMinutes: 660, maxDailyMinutes: 0, maxWeeklyMinutes: 2400 })).toBe(
      "Riposo 11 h · 40 h a settimana",
    );
  });

  it("legge le colonne della sede", () => {
    expect(schedulingRulesOf({ min_rest_minutes: 660, max_daily_minutes: 600, max_weekly_minutes: 2400 })).toEqual({
      minRestMinutes: 660,
      maxDailyMinutes: 600,
      maxWeeklyMinutes: 2400,
    });
  });

  it("le opzioni rispettano i limiti del database", () => {
    const rest = SCHEDULING_RULES.find((r) => r.key === "minRestMinutes")!;
    const daily = SCHEDULING_RULES.find((r) => r.key === "maxDailyMinutes")!;
    const weekly = SCHEDULING_RULES.find((r) => r.key === "maxWeeklyMinutes")!;
    expect(Math.max(...rest.hours)).toBeLessThanOrEqual(24);
    expect(Math.max(...daily.hours)).toBeLessThanOrEqual(24);
    expect(Math.max(...weekly.hours)).toBeLessThanOrEqual(168);
    // Qualunque coppia scelta dai menu passa il vincolo «giorno ≤ settimana».
    expect(Math.max(...daily.hours)).toBeLessThanOrEqual(Math.min(...weekly.hours));
  });
});
