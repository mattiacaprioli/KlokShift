import { ChatOllama } from "@langchain/ollama";
import { describe, expect, it } from "vitest";
import { createChatModel, loadLlmConfig } from "./model.js";

describe("loadLlmConfig", () => {
  it("senza impostazioni usa Ollama in locale, come in sviluppo", () => {
    expect(loadLlmConfig({})).toEqual({ provider: "ollama", model: "qwen2.5:7b", baseUrl: "http://localhost:11434" });
  });

  it("legge modello e indirizzo dal .env", () => {
    expect(loadLlmConfig({ OLLAMA_MODEL: "llama3.1:8b", OLLAMA_BASE_URL: "http://ollama:11434" })).toMatchObject({
      model: "llama3.1:8b",
      baseUrl: "http://ollama:11434",
    });
  });

  it("con Bedrock vuole l'id del modello, regione predefinita Francoforte", () => {
    expect(() => loadLlmConfig({ LLM_PROVIDER: "bedrock" })).toThrow("BEDROCK_MODEL_ID");
    expect(loadLlmConfig({ LLM_PROVIDER: "bedrock", BEDROCK_MODEL_ID: "un-modello" })).toEqual({
      provider: "bedrock",
      model: "un-modello",
      region: "eu-central-1",
    });
  });

  it("rifiuta un fornitore sconosciuto", () => {
    expect(() => loadLlmConfig({ LLM_PROVIDER: "openai" })).toThrow("sconosciuto");
  });
});

describe("createChatModel", () => {
  it("con Ollama crea un ChatOllama con il modello scelto", () => {
    const model = createChatModel({ provider: "ollama", model: "qwen2.5:7b", baseUrl: "http://localhost:11434" });
    expect(model).toBeInstanceOf(ChatOllama);
    expect((model as ChatOllama).model).toBe("qwen2.5:7b");
  });

  it("Bedrock non è ancora pronto e lo dice chiaramente", () => {
    expect(() => createChatModel({ provider: "bedrock", model: "x", region: "eu-central-1" })).toThrow("M5");
  });
});
