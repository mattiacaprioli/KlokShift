import { describe, expect, it } from "vitest";
import { isBlocking, RULE_CODES } from "./rules.js";

describe("catalogo delle regole", () => {
  it("ha le 11 regole della specifica, in ordine", () => {
    expect(RULE_CODES).toEqual(["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9", "R10", "R11"]);
  });

  it("R1–R9 bloccano, R10 e R11 sono avvisi", () => {
    expect(RULE_CODES.filter(isBlocking)).toEqual(["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9"]);
  });
});
