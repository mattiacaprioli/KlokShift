import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/queryKeys";
import type { CopilotApi } from "./api";

// Le bozze con React Query: l'elenco per sede, la bozza aperta, le due decisioni.
// Dopo una decisione cambiano la bozza e, se approvata, i turni: si ricarica tutto.

export const proposalKeys = {
  all: ["copilot", "proposals"] as const,
  list: (venueId: string) => ["copilot", "proposals", "list", venueId] as const,
  detail: (id: string) => ["copilot", "proposals", "detail", id] as const,
};

/** Le bozze recenti di più sedi: una richiesta per sede, in parallelo. */
export function useProposalLists(api: CopilotApi, venueIds: readonly string[]) {
  return useQueries({
    queries: venueIds.map((venueId) => ({
      queryKey: proposalKeys.list(venueId),
      queryFn: () => api.listProposals(venueId),
    })),
  });
}

export function useProposal(api: CopilotApi, id: string) {
  return useQuery({ queryKey: proposalKeys.detail(id), queryFn: () => api.getProposal(id) });
}

export function useProposalDecisions(api: CopilotApi, id: string) {
  const queryClient = useQueryClient();
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: proposalKeys.all });
  };

  const approve = useMutation({
    mutationFn: (indexes?: number[]) => api.approveProposal(id, indexes),
    onSuccess: async () => {
      // Le assegnazioni scritte si vedono subito in Turni e Home.
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: qk.shifts.all })]);
    },
    // Scaduta o già decisa: lo stato vero è cambiato, la pagina lo deve mostrare.
    onError: refresh,
  });

  const reject = useMutation({
    mutationFn: (note?: string) => api.rejectProposal(id, note),
    onSuccess: refresh,
    onError: refresh,
  });

  return { approve, reject };
}
