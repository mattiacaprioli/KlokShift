import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import { cn } from "@/lib/cn";
import { SidebarIcon } from "../ui/SidebarIcon";
import { Button, Spinner } from "../ui/primitives";
import type { CopilotApi } from "./api";
import { conversationDateLabel, conversationTitle } from "./conversations";
import { copilotErrorMessage } from "./useCopilotChat";

// Lo storico delle conversazioni: nella chat flottante e nella pagina /copilot.
// Ogni conversazione si può eliminare (cestino, poi conferma sulla riga stessa).

export const conversationsKey = ["copilot", "conversations"] as const;

export function ConversationList({
  api,
  current,
  onOpen,
  onDeleted,
}: {
  api: CopilotApi;
  current: string | undefined;
  onOpen(id: string): void;
  /** Eliminata la conversazione aperta: chi mostra la chat ne apre una nuova. */
  onDeleted?(id: string): void;
}) {
  const { venues } = useOwnerVenues();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: conversationsKey, queryFn: () => api.listConversations() });
  const [confirming, setConfirming] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteConversation(id),
    onSuccess: (_data, id) => {
      setConfirming(null);
      onDeleted?.(id);
      return queryClient.invalidateQueries({ queryKey: conversationsKey });
    },
  });
  const venueName = new Map(venues.map((v) => [v.id, v.name]));

  if (query.isPending) return <Spinner label="Carico le conversazioni…" />;
  if (query.isError) return <p className="p-6 text-center text-sm text-t3">{copilotErrorMessage(query.error)}</p>;
  if (query.data.length === 0) {
    return <p className="p-6 text-center text-sm text-t3">Ancora nessuna conversazione. Le trovi qui per 90 giorni.</p>;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {remove.isError ? (
        <p role="alert" className="border-b border-border-2 px-4 py-2 text-xs text-error">
          {copilotErrorMessage(remove.error)}
        </p>
      ) : null}
      <ul className="min-h-0 flex-1 divide-y divide-border-2 overflow-y-auto">
        {query.data.map((c) => {
          const title = conversationTitle(c.title);
          if (confirming === c.id) {
            return (
              <li key={c.id} className="bg-error/5 px-4 py-3">
                <p className="truncate text-sm text-t1">{title}</p>
                <p className="mt-0.5 text-xs text-t3">Eliminare la conversazione? Domande e risposte non si recuperano.</p>
                <div className="mt-2 flex justify-end gap-2">
                  <Button onClick={() => setConfirming(null)} disabled={remove.isPending}>
                    Annulla
                  </Button>
                  <Button variant="danger" onClick={() => remove.mutate(c.id)} disabled={remove.isPending}>
                    {remove.isPending ? "Elimino…" : "Elimina"}
                  </Button>
                </div>
              </li>
            );
          }
          return (
            // Il passaggio del mouse colora tutta la riga; il cestino ha un suo stato (rosso) solo sotto il puntatore.
            <li
              key={c.id}
              className={cn("group flex items-center transition hover:bg-bg-2", c.id === current && "bg-gold/8")}
            >
              <button
                type="button"
                onClick={() => onOpen(c.id)}
                aria-current={c.id === current ? "true" : undefined}
                className="focus-gold block min-w-0 flex-1 py-3 pr-2 pl-4 text-left"
              >
                <span className="block truncate text-sm text-t1">{title}</span>
                <span className="block text-xs text-t3">
                  {[venues.length > 1 ? venueName.get(c.venueId) : null, conversationDateLabel(c.lastMessageAt)]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Elimina «${title}»`}
                title="Elimina"
                onClick={() => {
                  remove.reset();
                  setConfirming(c.id);
                }}
                className="focus-gold mr-3 rounded-lg border border-transparent p-1.5 text-t3 opacity-0 transition group-hover:opacity-100 hover:border-error/40 hover:bg-error/10 hover:text-error focus:opacity-100"
              >
                <SidebarIcon name="trash" className="size-4" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
