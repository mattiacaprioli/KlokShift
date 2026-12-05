import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { CopilotApiError, type CopilotApi } from "./api";
import { chatReducer, initialChatState } from "./chatState";

/** Cosa legge il manager quando una chiamata non va. */
export function copilotErrorMessage(error: unknown): string {
  if (error instanceof CopilotApiError) {
    switch (error.code) {
      case "unauthorized":
        return "La sessione è scaduta: esci e accedi di nuovo.";
      case "not_allowed":
        return "Non gestisci più questa sede, quindi il Copilot non può rispondere.";
      case "workspace_read_only":
        return "L'azienda è in sola lettura: il Copilot non è disponibile.";
      case "not_found":
        return "Questa conversazione non c'è più.";
      case "invalid_request":
        return "Il messaggio non è valido: scrivi al massimo 2000 caratteri.";
      case "unavailable":
        break;
    }
  }
  return "Il Copilot non risponde in questo momento. Riprova tra poco.";
}

type Options = {
  api: CopilotApi;
  /** Dalla rotta: `/copilot/:id`. Assente = conversazione nuova. */
  conversationId: string | undefined;
  /** Chiamata quando il primo messaggio crea la conversazione (per aggiornare la rotta). */
  onCreated(id: string): void;
};

export function useCopilotChat({ api, conversationId, onCreated }: Options) {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const [venueId, setVenueId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const abortRef = useRef<AbortController | null>(null);
  // La conversazione appena creata da questo schermo: la rotta cambia, ma lo
  // stato è già qui e la risposta sta arrivando. Non va ricaricata né fermata.
  const createdRef = useRef<string | null>(null);

  useEffect(() => {
    if (conversationId && conversationId === createdRef.current) return;

    abortRef.current?.abort(); // cambiare conversazione ferma la risposta in corso
    createdRef.current = null;
    setLoadError(null);
    if (!conversationId) {
      dispatch({ type: "reset" });
      setVenueId(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    api
      .getConversation(conversationId)
      .then((transcript) => {
        if (cancelled) return;
        dispatch({ type: "load", messages: transcript.messages });
        setVenueId(transcript.venueId);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, conversationId]);

  // Uscendo dalla pagina si ferma il modello: nessuno legge più la risposta.
  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(
    async (text: string, newChatVenueId?: string) => {
      const question = text.trim();
      if (!question || abortRef.current) return;
      const controller = new AbortController();
      abortRef.current = controller;
      dispatch({ type: "send", text: question, userId: crypto.randomUUID(), assistantId: crypto.randomUUID() });

      try {
        let id = conversationId ?? createdRef.current;
        if (!id) {
          if (!newChatVenueId) throw new Error("Sede mancante");
          id = await api.createConversation(newChatVenueId);
          createdRef.current = id;
          setVenueId(newChatVenueId);
          onCreated(id);
        }
        for await (const event of api.sendMessage(id, question, controller.signal)) {
          dispatch({ type: "event", event });
        }
        dispatch({ type: "ended" });
      } catch (error) {
        if (controller.signal.aborted) dispatch({ type: "stopped" });
        else dispatch({ type: "failed", message: copilotErrorMessage(error) });
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [api, conversationId, onCreated],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  return { ...state, venueId, loading, loadError, send, stop };
}
