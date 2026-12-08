import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOllama } from "@langchain/ollama";

// Un'interfaccia sola per il modello (ADR-0006): in sviluppo Ollama sul tuo computer,
// in produzione Amazon Bedrock a Francoforte. Il resto del Copilot non sa quale dei due c'è.

export type LlmProvider = "ollama" | "bedrock";

export type LlmConfig =
  | { provider: "ollama"; model: string; baseUrl: string; think?: boolean }
  | { provider: "bedrock"; model: string; region: string };

/** Il modello di sviluppo: chiama gli strumenti in modo affidabile anche nelle domande successive. */
export const DEFAULT_OLLAMA_MODEL = "qwen3:8b";

export function loadLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  const provider = env.LLM_PROVIDER ?? "ollama";

  if (provider === "ollama") {
    // qwen3 «ragiona» prima di rispondere: OLLAMA_THINK=false lo spegne (il ragionamento
    // non deve finire in chat). Col modello predefinito è spento; con un altro modello si
    // passa solo se è impostato, perché a chi non ragiona l'opzione non va mandata.
    const model = env.OLLAMA_MODEL ?? DEFAULT_OLLAMA_MODEL;
    const think =
      env.OLLAMA_THINK !== undefined ? env.OLLAMA_THINK === "true" : env.OLLAMA_MODEL === undefined ? false : undefined;
    return {
      provider,
      model,
      baseUrl: env.OLLAMA_BASE_URL ?? "http://localhost:11434",
      ...(think === undefined ? {} : { think }),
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
      return new ChatOllama({
        model: config.model,
        baseUrl: config.baseUrl,
        temperature: 0,
        ...(config.think === undefined ? {} : { think: config.think }),
      });
    case "bedrock":
      throw new Error("Bedrock arriva in M5 (ADR-0006): per ora usa LLM_PROVIDER=ollama");
  }
}
