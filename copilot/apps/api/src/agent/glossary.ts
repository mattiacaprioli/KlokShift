// Il glossario di KlokShift (docs/GLOSSARIO.md) per i testi del Copilot.
// ⚠️ Gemello manuale di FORBIDDEN in tests/unit/glossary.test.ts: cambiano insieme.
// Serve due volte: dentro il prompt (le parole da non usare) e nelle eval, sulle risposte.

export interface GlossaryRule {
  /** La parola come la si legge nel prompt. */
  label: string;
  word: RegExp;
  use: string;
}

export const GLOSSARY_FORBIDDEN: GlossaryRule[] = [
  { label: "organico", word: /\borganic[oi]\b/i, use: "team" },
  { label: "staff", word: /\bstaff\b/i, use: "team" },
  { label: "personale", word: /\bpersonale\b/i, use: "team" },
  { label: "professionista", word: /\bprofessionist[ai]\b/i, use: "dipendente" },
  { label: "mansione", word: /\bmansion[ei]\b/i, use: "ruolo" },
  { label: "fabbisogno", word: /\bfabbisogn[oi]\b/i, use: "persone che servono" },
  { label: "operatività", word: /\boperatività\b/i, use: "l'azienda non è più attiva / attiva fino al" },
  { label: "capacità", word: /\bcapacità\b/i, use: "limite del piano" },
  { label: "pregresso", word: /\bpregress[ei]\b/i, use: "passate" },
  { label: "consuntivo", word: /\bconsuntivo\b/i, use: "riepilogo ore" },
  { label: "anagrafica", word: /\banagrafica\b/i, use: "dati personali" },
  { label: "datore di lavoro", word: /\bdatore di lavoro\b/i, use: "la sede / il titolare" },
  { label: "collaboratore a chiamata", word: /\bcollaborator[ei] a chiamata\b/i, use: "chi è a chiamata" },
  { label: "finestra di timbratura", word: /\bfinestra di timbratura\b/i, use: "è tardi per timbrare" },
  { label: "prova Team", word: /\bprova Team\b/, use: "la prova gratuita" },
  { label: "planning", word: /\bplanning\b/i, use: "turni" },
];

export interface GlossaryViolation {
  word: string;
  use: string;
}

export function findGlossaryViolations(text: string): GlossaryViolation[] {
  return GLOSSARY_FORBIDDEN.filter((rule) => rule.word.test(text)).map((rule) => ({ word: rule.label, use: rule.use }));
}
