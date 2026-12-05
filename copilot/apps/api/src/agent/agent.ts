import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createAgent, createMiddleware, ToolMessage, toolCallLimitMiddleware } from "langchain";

// L'agente del Copilot: LangChain gestisce il ciclo modello → tool → modello,
// i middleware mettono i limiti (come nel passo 9 di mini-original-ai).

export const MAX_TOOL_CALLS = 8; // specifica, requisiti non funzionali
// Il limite di sicurezza di LangGraph (25 passi di default) deve stare SOPRA il nostro:
// ogni giro modello → tool consuma circa 3 passi, quindi 8 tool ne vogliono più di 25.
export const RECURSION_LIMIT = 4 * MAX_TOOL_CALLS + 10;
const MAX_TOOL_CHARS = 6000; // un risultato troppo lungo riempie il contesto del modello

/** I tool MCP possono rispondere a blocchi; alcuni modelli (Ollama) vogliono solo testo. */
export const toolResultToText = createMiddleware({
  name: "ToolResultToText",
  wrapToolCall: async (request, handler) => {
    const result = await handler(request);
    if (!ToolMessage.isInstance(result)) return result;

    const text =
      typeof result.content === "string"
        ? result.content
        : result.content.map((b) => ("text" in b && typeof b.text === "string" ? b.text : JSON.stringify(b))).join("\n\n");

    return new ToolMessage({
      content: text.slice(0, MAX_TOOL_CHARS),
      tool_call_id: result.tool_call_id,
      name: result.name,
      artifact: result.artifact,
      status: result.status,
    });
  },
});

export interface CopilotAgentOptions {
  model: BaseChatModel;
  tools: StructuredToolInterface[];
  systemPrompt: string;
}

export function createCopilotAgent({ model, tools, systemPrompt }: CopilotAgentOptions) {
  return createAgent({
    model,
    tools,
    systemPrompt,
    middleware: [
      toolResultToText,
      // Oltre 8 chiamate ai tool in un messaggio l'agente si ferma: niente cicli infiniti.
      // Caso limite: se la nona chiamata arriva insieme a chiamate a tool diversi, il
      // middleware lancia un errore invece di fermarsi; l'endpoint (passo 4) lo trasforma
      // in un evento `error` comprensibile.
      toolCallLimitMiddleware({ runLimit: MAX_TOOL_CALLS, exitBehavior: "end" }),
    ],
  }).withConfig({ recursionLimit: RECURSION_LIMIT });
}
