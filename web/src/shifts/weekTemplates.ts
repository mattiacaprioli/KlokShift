import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

// I modelli di settimana (M4): una settimana riuscita salvata con un nome, che il
// Copilot ripete su richiesta. Li costruisce il database dai turni veri della
// settimana (save_week_template): qui si salvano, si rinominano, si eliminano.

export type WeekTemplate = {
  id: string;
  name: string;
  shifts: number;
  updatedAt: string;
};

const keys = {
  all: ["weekTemplates"] as const,
  byVenue: (venueId: string) => ["weekTemplates", venueId] as const,
};

export class WeekTemplateError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "WeekTemplateError";
  }
}

const KNOWN = ["not_allowed", "workspace_read_only", "name_required", "name_taken", "template_limit", "template_invalid", "week_template_empty"];

function fail(error: { message: string }): never {
  throw new WeekTemplateError(KNOWN.includes(error.message) ? error.message : "unavailable");
}

/** Cosa legge il manager quando un salvataggio non va. */
export function weekTemplateErrorMessage(error: unknown): string {
  const code = error instanceof WeekTemplateError ? error.code : "unavailable";
  switch (code) {
    case "name_required":
      return "Scrivi un nome per il modello.";
    case "name_taken":
      return "C'è già un modello con questo nome in questa sede.";
    case "template_limit":
      return "Hai già 20 modelli in questa sede: eliminane uno prima di salvarne un altro.";
    case "week_template_empty":
      return "In questa settimana non ci sono turni da salvare.";
    case "template_invalid":
      return "Il nome è troppo lungo: al massimo 60 caratteri.";
    case "not_allowed":
      return "Non puoi preparare i turni di questa sede.";
    case "workspace_read_only":
      return "L'azienda è in sola lettura: i modelli non si possono cambiare.";
    default:
      return "Non è stato possibile salvare. Riprova tra poco.";
  }
}

export function useWeekTemplates(venueId: string | null) {
  return useQuery({
    queryKey: keys.byVenue(venueId ?? ""),
    enabled: !!venueId,
    queryFn: async (): Promise<WeekTemplate[]> => {
      const { data, error } = await supabase
        .from("week_templates")
        .select("id, name, shifts, updated_at")
        .eq("venue_id", venueId!)
        .order("name");
      if (error) fail(error);
      return (data ?? []).map((t) => ({
        id: t.id,
        name: t.name,
        shifts: Array.isArray(t.shifts) ? t.shifts.length : 0,
        updatedAt: t.updated_at,
      }));
    },
  });
}

export function useWeekTemplateActions() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.all });

  const save = useMutation({
    mutationFn: async (input: { venueId: string; name: string; weekStart: string }) => {
      const { data, error } = await supabase.rpc("save_week_template", {
        p_venue: input.venueId,
        p_name: input.name,
        p_week_start: input.weekStart,
      });
      if (error) fail(error);
      return data as string;
    },
    onSuccess: refresh,
  });

  const rename = useMutation({
    mutationFn: async (input: { id: string; name: string }) => {
      const { error } = await supabase.rpc("rename_week_template", { p_template: input.id, p_name: input.name });
      if (error) fail(error);
    },
    onSuccess: refresh,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("delete_week_template", { p_template: id });
      if (error) fail(error);
    },
    onSuccess: refresh,
  });

  return { save, rename, remove };
}
