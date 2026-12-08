import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

// Aiuti comuni a tutti i tool: risposte, errori, date.

/**
 * Quanti giorni al massimo per chiamata, in base a quante righe tornano:
 * i turni sono tanti (31), il riepilogo ore è una riga a persona (93, un trimestre),
 * le assenze sono poche (366, un anno: «è mai stato assente?»).
 */
export const MAX_DAYS = { shifts: 31, hours: 93, absences: 366 } as const;
export const NO_VENUE_ACCESS = "Non hai accesso a questa sede.";
const READ_ERROR = "Non riesco a leggere i dati in questo momento. Riprova tra poco.";

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data nel formato AAAA-MM-GG");

export function ok(data: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
}

export function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Controlla il periodo. Se è troppo lungo, l'errore dice al modello COME rimediare
 * (le due chiamate da fare), invece di un generico «troppo lungo»: un modello piccolo
 * davanti a un errore vago si arrende o inventa.
 */
export function checkPeriod(from: string, to: string, maxDays: number): CallToolResult | null {
  if (from > to) return fail("La data di inizio è dopo quella di fine.");
  if (daysBetween(from, to) <= maxDays) return null;
  const end = addDays(from, maxDays);
  return fail(
    `Periodo troppo lungo: al massimo ${maxDays} giorni per chiamata. ` +
      `Dividilo: prima dal ${from} al ${end}, poi dal ${addDays(end, 1)} al ${to}.`,
  );
}

/** Un errore imprevisto diventa un messaggio neutro: mai dettagli interni al modello. */
export async function safely(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run();
  } catch (err) {
    console.error(err);
    return fail(READ_ERROR);
  }
}
