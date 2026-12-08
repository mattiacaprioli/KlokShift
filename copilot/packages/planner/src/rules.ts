// Catalogo delle regole del validatore (specifica, sezione "Regole del validatore").
// Pianificatore e validatore restano funzioni pure: niente rete, niente database.
// Le regole "block" impediscono un'assegnazione; le "warn" la segnalano al manager.

export const RULES = {
  R1: { severity: "block", description: "La persona è attiva nell'azienda e nella sede" },
  R2: { severity: "block", description: "La persona ha il ruolo richiesto, e il ruolo non è archiviato" },
  R3: { severity: "block", description: "Nessuna assenza approvata copre il turno" },
  R4: { severity: "block", description: "La sede non è chiusa né in giorno di riposo" },
  R5: { severity: "block", description: "Nessun altro turno sovrapposto, in nessuna sede dell'azienda" },
  R6: { severity: "block", description: "Rispetta il riposo minimo tra due turni della sede (se > 0)" },
  R7: { severity: "block", description: "Rispetta le ore massime al giorno e alla settimana della sede (se > 0)" },
  R8: { severity: "block", description: "Per ogni turno e ruolo, assegnati non oltre i posti richiesti" },
  R9: { severity: "block", description: "Turno della sede e della settimana scelte, aperto e in bozza" },
  R10: { severity: "warn", description: "Supera le ore da contratto del periodo" },
  R11: { severity: "warn", description: "C'è una richiesta di cambio o di assenza in attesa per quella data" },
} as const satisfies Record<string, { severity: "block" | "warn"; description: string }>;

export type RuleCode = keyof typeof RULES;
export type RuleSeverity = (typeof RULES)[RuleCode]["severity"];

export const RULE_CODES = Object.keys(RULES) as RuleCode[];

export function isBlocking(code: RuleCode): boolean {
  return RULES[code].severity === "block";
}

/** Una regola violata da una singola assegnazione proposta. */
export interface Violation {
  rule: RuleCode;
  shiftId: string;
  venueMemberId: string;
  message: string;
}
