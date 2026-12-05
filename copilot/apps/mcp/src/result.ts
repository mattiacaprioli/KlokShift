import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

// Aiuti comuni a tutti i tool: risposte, errori, date.

export const MAX_DAYS = 31;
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

/** Un errore imprevisto diventa un messaggio neutro: mai dettagli interni al modello. */
export async function safely(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run();
  } catch (err) {
    console.error(err);
    return fail(READ_ERROR);
  }
}
