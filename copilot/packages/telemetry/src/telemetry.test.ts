import { context, propagation, trace } from "@opentelemetry/api";
import { afterEach, describe, expect, it } from "vitest";
import { startTelemetry, stopTelemetry, withoutQuery } from "./telemetry.js";

afterEach(async () => {
  await stopTelemetry();
  trace.disable();
  context.disable();
  propagation.disable();
});

describe("startTelemetry", () => {
  it("senza OTEL_EXPORTER_OTLP_ENDPOINT resta spenta", () => {
    expect(startTelemetry("copilot-api", {})).toBeNull();
    expect(trace.getTracer("x").startSpan("s").isRecording()).toBe(false);
  });

  it("con l'endpoint registra le tracce, una volta sola", () => {
    const env = { OTEL_EXPORTER_OTLP_ENDPOINT: "http://localhost:4318" };
    const provider = startTelemetry("copilot-api", env);
    expect(provider).not.toBeNull();
    expect(startTelemetry("copilot-api", env)).toBe(provider);
    // Lo span non si chiude: così non parte verso un raccoglitore che nel test non c'è.
    expect(trace.getTracer("x").startSpan("s").isRecording()).toBe(true);
  });
});

describe("withoutQuery", () => {
  it("toglie i filtri dall'indirizzo", () => {
    expect(withoutQuery("http://127.0.0.1:54321/rest/v1/shifts?date=gte.2026-12-19&venue_id=eq.x")).toBe(
      "http://127.0.0.1:54321/rest/v1/shifts",
    );
    expect(withoutQuery("http://localhost:3101/mcp")).toBe("http://localhost:3101/mcp");
  });
});
