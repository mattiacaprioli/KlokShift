import { Inject, Injectable } from "@nestjs/common";
import type { SseEvent } from "@copilot/contracts";
import type { Conversation, ConversationStore, MessageProposal, MessageStatus, MessageToolCall, StoredMessage } from "@copilot/db";
import type { CopilotInput } from "../agent/stream.js";

// Lo storico intorno al Copilot: prima della risposta salva la domanda e carica i
// messaggi precedenti, dopo salva la risposta (anche se interrotta o in errore).

export const COPILOT_RUNNER = Symbol("COPILOT_RUNNER");
export type CopilotRunner = (input: CopilotInput) => AsyncIterable<SseEvent>;

/** Uno store per richiesta, con il token di chi chiede (mai un client "di servizio"). */
export const CONVERSATION_STORES = Symbol("CONVERSATION_STORES");
export type ConversationStores = (token: string) => ConversationStore;

/** Quanti messaggi precedenti vede il modello: abbastanza per il contesto, pochi per i costi. */
export const HISTORY_LIMIT = 20;
/** Quante conversazioni mostra lo storico della dashboard (si cancellano dopo 90 giorni). */
export const LIST_LIMIT = 50;
/** Quanti ne mostra la dashboard aprendo una chat. */
export const TRANSCRIPT_LIMIT = 200;
/** Come la colonna ai_messages.content. */
export const MAX_CONTENT = 20_000;

export interface ReplyRequest {
  token: string;
  conversationId: string;
  text: string;
  signal: AbortSignal;
}

@Injectable()
export class CopilotService {
  constructor(
    @Inject(CONVERSATION_STORES) private readonly stores: ConversationStores,
    @Inject(COPILOT_RUNNER) private readonly runner: CopilotRunner,
  ) {}

  create(token: string, venueId: string): Promise<string> {
    return this.stores(token).create(venueId);
  }

  remove(token: string, id: string): Promise<void> {
    return this.stores(token).remove(id);
  }

  list(token: string): Promise<Conversation[]> {
    return this.stores(token).list(LIST_LIMIT);
  }

  async transcript(token: string, id: string): Promise<(Conversation & { messages: StoredMessage[] }) | null> {
    const store = this.stores(token);
    const conversation = await store.get(id);
    if (!conversation) return null;
    return { ...conversation, messages: await store.messages(id, TRANSCRIPT_LIMIT) };
  }

  /** null se la conversazione non c'è (o non è tua). Gli errori del database partono prima dello stream. */
  async reply(request: ReplyRequest): Promise<AsyncIterable<SseEvent> | null> {
    const store = this.stores(request.token);
    const conversation = await store.get(request.conversationId);
    if (!conversation) return null;

    // Al modello solo le risposte finite: una risposta a metà lo confonderebbe.
    const history = (await store.messages(conversation.id, HISTORY_LIMIT))
      .filter((m) => m.status === "complete" && m.content.length > 0)
      .map((m) => ({ role: m.role, content: m.content }));

    await store.addMessage(conversation.id, "user", request.text);

    return this.streamAndSave(store, {
      conversationId: conversation.id,
      venueId: conversation.venueId,
      history,
      text: request.text,
      token: request.token,
      signal: request.signal,
    });
  }

  private async *streamAndSave(store: ConversationStore, input: CopilotInput): AsyncGenerator<SseEvent> {
    let text = "";
    let proposal: MessageProposal | undefined;
    let sawError = false;
    let sawDone = false;
    // Il registro degli strumenti (US-12): nome, esito e tempo, dagli stessi eventi della chat.
    const tools: MessageToolCall[] = [];
    const started = new Map<string, number[]>();
    try {
      for await (const event of this.runner(input)) {
        if (event.type === "token") text += event.text;
        if (event.type === "tool_start") started.set(event.tool, [...(started.get(event.tool) ?? []), Date.now()]);
        if (event.type === "tool_end") {
          const since = started.get(event.tool)?.shift();
          tools.push({ tool: event.tool.replace(/^klokshift_/, ""), ok: event.ok, ms: since === undefined ? 0 : Math.min(Date.now() - since, 600_000) });
        }
        if (event.type === "proposal") proposal = { id: event.proposalId, summary: event.summary.slice(0, 200) };
        if (event.type === "error") sawError = true;
        if (event.type === "done") sawDone = true;
        yield event;
      }
    } catch (err) {
      sawError = true;
      throw err;
    } finally {
      // Gira anche se il manager chiude la chat a metà (il controller interrompe il ciclo).
      const status: MessageStatus = sawError ? "error" : sawDone ? "complete" : "aborted";
      try {
        await store.addMessage(input.conversationId, "assistant", text.slice(0, MAX_CONTENT), status, proposal, tools);
      } catch (err) {
        // Perdere il salvataggio è meno grave che rompere una risposta già inviata.
        console.error("Risposta del Copilot non salvata", err);
      }
    }
  }
}
