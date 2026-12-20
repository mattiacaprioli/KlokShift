import { findReplacements, ReplacementError, type ReplacementErrorCode } from "@copilot/db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { fail, isoDate, NO_VENUE_ACCESS, ok, safely } from "./result.js";

// US-09 · find_replacements: chi può coprire un posto. Sola lettura: la scelta la fa il manager.

const ERRORS: Record<ReplacementErrorCode, (details: string[]) => string> = {
  not_allowed: () => NO_VENUE_ACCESS,
  no_shift: ([day]) => `${day} in questa sede non c'è nessun turno. Dillo al manager.`,
  which_shift: (shifts) => `Quel giorno ci sono più turni: ${shifts.join("; ")}. Chiedi al manager quale.`,
  unknown_person: ([said]) => `Nel team della sede non c'è «${said}». Chiedi al manager chi intende.`,
  ambiguous_person: (names) => `Più persone corrispondono: ${names.join(", ")}. Chiedi al manager quale.`,
  not_on_shift: ([who, shift]) => `${who} non lavora nel turno ${shift}. Dillo al manager e chiedigli quale turno intende.`,
  unknown_role: ([said, ...roles]) => `La sede non ha il ruolo «${said}». I ruoli sono: ${roles.join(", ")}.`,
  which_role: (roles) => `Nel turno mancano più ruoli: ${roles.join(", ")}. Chiedi al manager quale vuole coprire.`,
  shift_full: ([shift]) =>
    `Il turno ${shift} è già coperto. Se il manager vuole sostituire qualcuno, chiedigli chi.`,
};

export function registerReplacementTools(server: McpServer, supabase: SupabaseClient): void {
  server.registerTool(
    "find_replacements",
    {
      description:
        "Chi può coprire un turno o sostituire una persona (assente, malata, che chiede il cambio). Controlla le regole della sede " +
        "(ruolo, assenze, altri turni anche in altre sedi, riposo, ore massime) e mette i candidati in ordine: il primo è il più indicato " +
        "(meno ore rispetto al contratto). Non cambia niente: presenta i candidati al manager con le loro ore.",
      inputSchema: {
        venueId: z.uuid(),
        date: isoDate.describe("Il giorno del turno (AAAA-MM-GG)."),
        shift: z.string().min(1).optional().describe("Il turno («Cena» o «18:00»), solo se il manager l'ha detto."),
        person: z.string().min(1).optional().describe("Chi va sostituito, come l'ha scritto il manager."),
        role: z.string().min(1).optional().describe("Il ruolo da coprire («Sala»), solo se il manager l'ha detto."),
      },
      annotations: { readOnlyHint: true },
    },
    (args) =>
      safely(async () => {
        try {
          const result = await findReplacements(supabase, args);
          return ok({ ...result, note: "La sostituzione la fa il manager in Turni, aprendo il turno." });
        } catch (err) {
          if (err instanceof ReplacementError) return fail(ERRORS[err.code](err.details));
          throw err;
        }
      }),
  );
}
