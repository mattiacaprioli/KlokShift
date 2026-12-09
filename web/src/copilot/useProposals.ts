import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/queryKeys";
import type { CopilotApi, ProposalFilters } from "./api";

// Le bozze con React Query: l'elenco per sede, la bozza aperta, le due decisioni.
// Dopo una decisione cambiano la bozza e, se approvata, i turni: si ricarica tutto.

export const proposalKeys = {
  all: ["copilot", "proposals"] as const,
  list: (filters: ProposalFilters) => ["copilot", "proposals", "list", filters] as const,
  detail: (id: string) => ["copilot", "proposals", "detail", id] as const,
};

type ListFilters = Pick<ProposalFilters, "venueId" | "weekStart">;

/** Da decidere: al massimo una per sede e settimana, quindi poche; tutte in una pagina. */
export function usePendingProposals(api: CopilotApi, filters: ListFilters) {
  const params: ProposalFilters = { ...filters, status: "pending", limit: 50 };
  return useQuery({ queryKey: proposalKeys.list(params), queryFn: () => api.listProposals(params) });
}

/** Lo storico, a pagine da 20: «Mostra altre» carica la successiva. */
export function useProposalHistory(api: CopilotApi, filters: ListFilters) {
  const params: ProposalFilters = { ...filters, status: "decided", limit: 20 };
  return useInfiniteQuery({
    queryKey: proposalKeys.list(params),
    queryFn: ({ pageParam }) => api.listProposals({ ...params, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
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
