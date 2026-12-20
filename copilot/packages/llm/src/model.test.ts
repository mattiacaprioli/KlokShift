import { ChatMistralAI } from "@langchain/mistralai";
import { ChatOllama } from "@langchain/ollama";
import { describe, expect, it } from "vitest";
import { createChatModel, loadLlmConfig } from "./model.js";

describe("loadLlmConfig", () => {
  it("senza impostazioni usa Ollama in locale, come in sviluppo", () => {
    expect(loadLlmConfig({})).toEqual({
      provider: "ollama",
      model: "qwen3:8b",
      baseUrl: "http://localhost:11434",
      numCtx: 16_384,
      think: false,
    });
  });

  it("il contesto è grande abbastanza per prompt e strumenti; si cambia con OLLAMA_NUM_CTX", () => {
    expect(loadLlmConfig({ OLLAMA_NUM_CTX: "32768" })).toMatchObject({ numCtx: 32768 });
    expect(() => loadLlmConfig({ OLLAMA_NUM_CTX: "1000" })).toThrow("OLLAMA_NUM_CTX");
  });

  it("OLLAMA_THINK decide il ragionamento; con un altro modello e senza la variabile non si passa", () => {
    expect(loadLlmConfig({ OLLAMA_MODEL: "qwen3:8b", OLLAMA_THINK: "false" })).toMatchObject({ model: "qwen3:8b", think: false });
    expect(loadLlmConfig({ OLLAMA_THINK: "true" })).toMatchObject({ think: true });
    expect(loadLlmConfig({ OLLAMA_MODEL: "llama3.1:8b" })).not.toHaveProperty("think");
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

  it("con Mistral vuole la chiave; modello predefinito mistral-small-latest", () => {
    expect(() => loadLlmConfig({ LLM_PROVIDER: "mistral" })).toThrow("MISTRAL_API_KEY");
    expect(loadLlmConfig({ LLM_PROVIDER: "mistral", MISTRAL_API_KEY: "k" })).toEqual({
      provider: "mistral",
      model: "mistral-small-latest",
      apiKey: "k",
    });
    expect(loadLlmConfig({ LLM_PROVIDER: "mistral", MISTRAL_API_KEY: "k", MISTRAL_MODEL: "mistral-medium-latest" })).toMatchObject({
      model: "mistral-medium-latest",
    });
  });

  it("rifiuta un fornitore sconosciuto", () => {
    expect(() => loadLlmConfig({ LLM_PROVIDER: "openai" })).toThrow("sconosciuto");
  });
});

describe("createChatModel", () => {
  it("con Ollama crea un ChatOllama con il modello scelto", () => {
    const model = createChatModel({ provider: "ollama", model: "qwen2.5:7b", baseUrl: "http://localhost:11434", numCtx: 16_384 });
    expect(model).toBeInstanceOf(ChatOllama);
    expect((model as ChatOllama).model).toBe("qwen2.5:7b");
    expect((model as ChatOllama).numCtx).toBe(16_384);
  });

  it("passa think solo se è impostato", () => {
    const thinking = createChatModel({ provider: "ollama", model: "qwen3:8b", baseUrl: "http://localhost:11434", numCtx: 16_384, think: false });
    expect((thinking as ChatOllama).think).toBe(false);
    const plain = createChatModel({ provider: "ollama", model: "qwen2.5:7b", baseUrl: "http://localhost:11434", numCtx: 16_384 });
    expect((plain as ChatOllama).think).toBeUndefined();
  });

  it("con Mistral crea un ChatMistralAI a temperatura 0", () => {
    const model = createChatModel({ provider: "mistral", model: "mistral-small-latest", apiKey: "k" });
    expect(model).toBeInstanceOf(ChatMistralAI);
    expect((model as ChatMistralAI).model).toBe("mistral-small-latest");
    expect((model as ChatMistralAI).temperature).toBe(0);
  });

  it("Bedrock non è ancora pronto e lo dice chiaramente", () => {
    expect(() => createChatModel({ provider: "bedrock", model: "x", region: "eu-central-1" })).toThrow("M5");
  });
});
