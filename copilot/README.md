# KlokShift Copilot

Assistente AI per chi gestisce i turni. Cosa fa, perché e come è fatto: [docs/COPILOT.md](../docs/COPILOT.md). Le decisioni tecniche sono in [docs/adr](docs/adr).

## Struttura

```
apps/
  api/            Nest.js: chat SSE, bozze, approvazioni (M0: solo /health)
  worker/         BullMQ: routine del giovedì (M4)
  mcp/            server MCP con i tool di KlokShift (M1)
packages/
  contracts/      schemi Zod condivisi, eventi SSE
  planner/        pianificatore e validatore, funzioni pure (M0: catalogo delle regole)
  db/             accesso a Supabase con il token dell'utente (M1)
  llm/            interfaccia del modello: Ollama e Bedrock (M2)
evals/            valutazione delle bozze (M5)
docs/adr/         decisioni tecniche, una per file
```

Progetto separato dall'app Expo della radice: ha il suo `package.json` con i workspace yarn e il suo `yarn.lock`, ed è escluso dal `tsconfig.json` e da Metro dell'app.

## Requisiti

- Node.js 22.14 (vedi `.nvmrc`, come la CI di KlokShift)
- yarn 1 (come il resto del repository)
- Docker, per Redis

## Comandi

```bash
cd copilot
yarn install
cp .env.example .env
yarn build        # TypeScript con project references (tsc -b)
yarn test         # vitest su tutti i pacchetti
yarn redis:up     # Redis in Docker sulla porta 6381
yarn dev:api      # copilot-api su http://localhost:3100, prova: curl localhost:3100/health
```

## Regole

- Le regole di `AGENTS.md` valgono anche qui: vocabolario (team, dipendente, sede), scritture solo via RPC, mai la malattia nelle notifiche.
- Ogni modulo ha i suoi test; pianificatore e validatore non dipendono da rete o database.
- Una decisione tecnica nuova si scrive come ADR in `docs/adr/` prima del codice.
