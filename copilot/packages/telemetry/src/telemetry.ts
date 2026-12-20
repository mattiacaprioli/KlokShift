import { context, propagation, SpanStatusCode, trace, type Span, type Tracer } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace";
import { ATTR_SERVICE_NAME, ATTR_URL_FULL } from "@opentelemetry/semantic-conventions";

// Le tracce del Copilot (OpenTelemetry). Spente se manca OTEL_EXPORTER_OTLP_ENDPOINT:
// allora @opentelemetry/api resta un no-op e non costa niente. Accese, mandano le tracce
// in OTLP/HTTP (in sviluppo a Jaeger: docker compose up -d jaeger).
//
// Privacy: nelle tracce solo tempi, nomi degli strumenti, esiti, conteggi e id. Mai il
// testo delle domande e delle risposte, mai nomi di persone (specifica §7).

let provider: TracerProvider | null = null;

/** Il tracer del Copilot. Senza telemetria accesa crea span che non vanno da nessuna parte. */
export function tracer(): Tracer {
  return trace.getTracer("klokshift-copilot");
}

/**
 * L'indirizzo senza la query: nelle chiamate a Supabase la query contiene i filtri
 * (date, id, ruoli). Non servono per capire tempi ed errori, quindi non escono.
 */
export function withoutQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** L'errore sullo span: tipo e stato, senza il messaggio (può contenere dati). */
export function recordError(span: Span, err: unknown): void {
  const type = err instanceof Error ? err.name : typeof err;
  span.setAttribute("error.type", type);
  span.setStatus({ code: SpanStatusCode.ERROR });
}

/** Accende le tracce per un servizio. null se OTEL_EXPORTER_OTLP_ENDPOINT non c'è. */
export function startTelemetry(serviceName: string, env: NodeJS.ProcessEnv = process.env): TracerProvider | null {
  if (!env.OTEL_EXPORTER_OTLP_ENDPOINT || provider) return provider;
  provider = new TracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: env.OTEL_SERVICE_NAME ?? serviceName,
      "deployment.environment.name": env.NODE_ENV ?? "development",
    }),
    // L'exporter legge OTEL_EXPORTER_OTLP_ENDPOINT e aggiunge /v1/traces.
    spanProcessors: [new BatchSpanProcessor({ exporter: new OTLPTraceExporter() })],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);
  // fetch (undici): Copilot → server MCP, server MCP → Supabase, Copilot → modello.
  // Aggiunge anche l'intestazione traceparent: le tracce dei due servizi si uniscono.
  registerInstrumentations({
    instrumentations: [
      new UndiciInstrumentation({
        requestHook: (span, request) => span.setAttribute(ATTR_URL_FULL, withoutQuery(`${request.origin}${request.path}`)),
      }),
    ],
  });
  return provider;
}

/** Manda le tracce rimaste prima di chiudere il processo. Se il raccoglitore non risponde, pazienza: si chiude lo stesso. */
export async function stopTelemetry(): Promise<void> {
  const current = provider;
  provider = null;
  await current?.shutdown().catch(() => undefined);
}
