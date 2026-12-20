# ADR-0014 · Tracce con OpenTelemetry, senza dati personali

- **Stato:** accettata · 20 dicembre 2026

## Contesto

Una risposta del Copilot passa da tre servizi (API, server MCP, Supabase) e da più chiamate al modello. Quando una risposta è lenta o sbagliata, i log JSON degli strumenti non dicono dove è andato il tempo né quale passaggio ha fallito. Le tracce però non devono diventare una copia delle conversazioni: dentro ci sono nomi, turni e assenze dei dipendenti.

## Opzioni

- **Solo log JSON:** semplici, ma non si collegano tra servizi e non danno i tempi di ogni passaggio.
- **SDK di un fornitore (X-Ray, Datadog…):** comodo, ma lega il codice a quel fornitore.
- **OpenTelemetry:** standard aperto; le stesse tracce vanno a Jaeger in sviluppo e a qualunque servizio in produzione.

## Decisione

OpenTelemetry, nel pacchetto `packages/telemetry`. Una traccia per messaggio:

```
copilot.reply                       esito, secondo tentativo, numero di strumenti
├─ chat <modello>                   token in ingresso e in uscita
└─ execute_tool <strumento>         esito
   └─ POST (fetch)                  intestazione traceparent
      └─ POST /mcp                  server MCP
         └─ tools/call <strumento>  esito
            └─ GET/POST Supabase    indirizzo senza query
```

- **Spenta di default:** si accende con `OTEL_EXPORTER_OTLP_ENDPOINT`. Senza, l'API di OpenTelemetry resta un no-op.
- **Privacy:** negli span solo tempi, nomi degli strumenti, esiti, conteggi e id. Mai il testo di domande e risposte, mai gli argomenti o i risultati degli strumenti, mai la query degli indirizzi (contiene i filtri), mai il messaggio degli errori (solo il tipo).
- **Convenzioni:** i nomi `gen_ai.*` delle semantic conventions di OpenTelemetry per modello e strumenti.
- **Sviluppo:** Jaeger in `docker-compose.yml` (`yarn jaeger:up`, interfaccia su `localhost:16686`).

## Conseguenze

- In produzione serve un raccoglitore OTLP (per esempio ADOT verso CloudWatch/X-Ray, o Grafana): si sceglie con il deploy, senza cambiare codice.
- Un test controlla che negli span non finiscano domanda, nomi, date e token.
- Le chiamate `fetch` sono strumentate con `instrumentation-undici`; il server MCP continua la traccia leggendo `traceparent`.
