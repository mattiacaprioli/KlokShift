# ADR-0009 · Streaming con SSE

- **Stato:** accettata · 29 novembre 2026

## Contesto

La dashboard deve mostrare la risposta mentre si scrive e lo stato dei tool.

## Decisione

Server-Sent Events con eventi tipizzati (`packages/contracts`), letti con `fetch` (non `EventSource`, che non permette POST né header di autorizzazione).

## Conseguenze

- Il flusso va in una sola direzione, passa i proxy HTTP e si interrompe con `AbortSignal` quando il client chiude.
- WebSocket solo se un giorno servirà interazione continua nei due sensi.
