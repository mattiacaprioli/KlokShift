import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatMistralAI } from "@langchain/mistralai";
import { ChatOllama } from "@langchain/ollama";

// Un'interfaccia sola per il modello (ADR-0006): in sviluppo Ollama sul tuo computer,
// in produzione un modello in affitto, scelto in M5 con la batteria di domande (evals/).
// Il resto del Copilot non sa quale c'è.

export type LlmProvider = "ollama" | "mistral" | "bedrock";

export type LlmConfig =
  | { provider: "ollama"; model: string; baseUrl: string; think?: boolean; numCtx: number }
  | { provider: "mistral"; model: string; apiKey: string }
  | { provider: "bedrock"; model: string; region: string };

/** Il modello Mistral di partenza: piccolo, economico, buono con gli strumenti. */
export const DEFAULT_MISTRAL_MODEL = "mistral-small-latest";

/** Il modello di sviluppo: chiama gli strumenti in modo affidabile anche nelle domande successive. */
export const DEFAULT_OLLAMA_MODEL = "qwen3:8b";

/**
 * Quanti token vede il modello. Il default di Ollama (4096) è troppo poco: prompt + 10
 * strumenti sono già ~4000 token, e Ollama taglia DALL'INIZIO, cioè proprio il prompt di
 * sistema (sede, date calcolate, regole). Il modello allora chiedeva «l'id della sede» e
 * scriveva le chiamate agli strumenti come testo. qwen3:8b regge 32k; 16k basta e costa
 * meno memoria.
 */
export const DEFAULT_OLLAMA_NUM_CTX = 16_384;

export function loadLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  const provider = env.LLM_PROVIDER ?? "ollama";

  if (provider === "ollama") {
    // qwen3 «ragiona» prima di rispondere: OLLAMA_THINK=false lo spegne (il ragionamento
    // non deve finire in chat). Col modello predefinito è spento; con un altro modello si
    // passa solo se è impostato, perché a chi non ragiona l'opzione non va mandata.
    const model = env.OLLAMA_MODEL ?? DEFAULT_OLLAMA_MODEL;
    const think =
      env.OLLAMA_THINK !== undefined ? env.OLLAMA_THINK === "true" : env.OLLAMA_MODEL === undefined ? false : undefined;
    const numCtx = Number(env.OLLAMA_NUM_CTX ?? DEFAULT_OLLAMA_NUM_CTX);
    if (!Number.isInteger(numCtx) || numCtx < 2048) throw new Error(`OLLAMA_NUM_CTX non valido: ${env.OLLAMA_NUM_CTX}`);
    return {
      provider,
      model,
      baseUrl: env.OLLAMA_BASE_URL ?? "http://localhost:11434",
      numCtx,
      ...(think === undefined ? {} : { think }),
    };
  }
  if (provider === "mistral") {
    const apiKey = env.MISTRAL_API_KEY;
    if (!apiKey) throw new Error("Con LLM_PROVIDER=mistral serve MISTRAL_API_KEY");
    return { provider, model: env.MISTRAL_MODEL ?? DEFAULT_MISTRAL_MODEL, apiKey };
  }
  if (provider === "bedrock") {
    const model = env.BEDROCK_MODEL_ID;
    if (!model) throw new Error("Con LLM_PROVIDER=bedrock serve BEDROCK_MODEL_ID");
    return { provider, model, region: env.AWS_REGION ?? "eu-central-1" };
  }
  throw new Error(`LLM_PROVIDER sconosciuto: ${provider} (valori ammessi: ollama, mistral, bedrock)`);
}

export function createChatModel(config: LlmConfig): BaseChatModel {
  switch (config.provider) {
    case "ollama":
      // temperature 0: stesse domande, risposte il più possibile uguali (utile per test ed eval).
      return new ChatOllama({
        model: config.model,
        baseUrl: config.baseUrl,
        temperature: 0,
        numCtx: config.numCtx,
        ...(config.think === undefined ? {} : { think: config.think }),
      });
    case "mistral":
      // Il piano gratuito accetta circa 1 richiesta al secondo: con un 429 si riprova
      // aspettando sempre di più, invece di far fallire la risposta.
      return new ChatMistralAI({ model: config.model, apiKey: config.apiKey, temperature: 0, maxRetries: 8 });
    case "bedrock":
      throw new Error("Bedrock arriva in M5 (ADR-0006): per ora usa LLM_PROVIDER=ollama");
  }
}
