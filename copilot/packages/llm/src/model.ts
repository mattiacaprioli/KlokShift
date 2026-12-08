import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOllama } from "@langchain/ollama";

// Un'interfaccia sola per il modello (ADR-0006): in sviluppo Ollama sul tuo computer,
// in produzione Amazon Bedrock a Francoforte. Il resto del Copilot non sa quale dei due c'è.

export type LlmProvider = "ollama" | "bedrock";

export type LlmConfig =
  | { provider: "ollama"; model: string; baseUrl: string }
  | { provider: "bedrock"; model: string; region: string };

export function loadLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  const provider = env.LLM_PROVIDER ?? "ollama";

  if (provider === "ollama") {
    return {
      provider,
      model: env.OLLAMA_MODEL ?? "qwen2.5:7b",
      baseUrl: env.OLLAMA_BASE_URL ?? "http://localhost:11434",
    };
  }
  if (provider === "bedrock") {
    const model = env.BEDROCK_MODEL_ID;
    if (!model) throw new Error("Con LLM_PROVIDER=bedrock serve BEDROCK_MODEL_ID");
    return { provider, model, region: env.AWS_REGION ?? "eu-central-1" };
  }
  throw new Error(`LLM_PROVIDER sconosciuto: ${provider} (valori ammessi: ollama, bedrock)`);
}

export function createChatModel(config: LlmConfig): BaseChatModel {
  switch (config.provider) {
    case "ollama":
      // temperature 0: stesse domande, risposte il più possibile uguali (utile per test ed eval).
      return new ChatOllama({ model: config.model, baseUrl: config.baseUrl, temperature: 0 });
    case "bedrock":
      throw new Error("Bedrock arriva in M5 (ADR-0006): per ora usa LLM_PROVIDER=ollama");
  }
}
