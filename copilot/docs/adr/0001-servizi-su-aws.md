# ADR-0001 · Servizi Node.js in container su AWS Francoforte

- **Stato:** accettata · 29 novembre 2026 · in parte superata da [ADR-0012](0012-settimana-su-richiesta.md): niente worker né Redis

## Contesto

KlokShift oggi è solo Supabase (database, auth, Edge Functions) più app e dashboard statiche. Il Copilot ha un agente che risponde in streaming, un worker BullMQ sempre in ascolto e un server MCP.

## Opzioni

- **Edge Functions di Supabase:** già in uso, ma pensate per richieste brevi; non tengono un worker acceso né connessioni lunghe.
- **Container su AWS Francoforte (`eu-central-1`):** processi sempre accesi, stessa regione del progetto Supabase.

## Decisione

Tre servizi Node.js in container (api, worker, mcp) su ECS Fargate, Redis su ElastiCache, segreti in Secrets Manager, tutto a Francoforte.

## Conseguenze

- Latenza bassa verso Supabase e dati in UE.
- Un fornitore in più che riceve dati: AWS va aggiunto ai sub-responsabili (regola di `AGENTS.md`).
- Costi da preventivare prima di creare le risorse.
