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
  llm/            interfaccia del modello: Ollama, Mistral (Bedrock da collegare)
  telemetry/      tracce OpenTelemetry, spente di default (ADR-0014)
evals/            valutazione delle bozze (M5)
docs/adr/         decisioni tecniche, una per file
```

Progetto separato dall'app Expo della radice: ha il suo `package.json` con i workspace yarn e il suo `yarn.lock`, ed è escluso dal `tsconfig.json` e da Metro dell'app.

## Requisiti

- Node.js 22.24 (vedi `.nvmrc`, la usa anche la CI). Almeno 22.15: lo chiede OpenTelemetry
- yarn 1 (come il resto del repository)
- Docker, per Redis e (facoltativo) Jaeger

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

## Prova completa in locale

Tutto sul Mac, niente di remoto: Supabase completo (Auth, REST, migration), Ollama, server MCP, API e dashboard.

1. **Supabase locale** (Docker acceso), dalla root del repo:
   ```bash
   yarn supabase --workdir copilot/local start
   yarn supabase --workdir copilot/local status -o env
   ```
   Lo stack applica tutte le migration di `supabase/migrations`. I token sono ES256 come in produzione
   (`copilot/local/supabase/signing_keys.json`, fuori da git).
2. **Variabili**, con `API_URL` e `PUBLISHABLE_KEY` dello status:
   - `copilot/.env`: `SUPABASE_URL=http://127.0.0.1:54321` e `SUPABASE_PUBLISHABLE_KEY=…`
   - `.env.copilot.local` nella root: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` (la stessa chiave)
     e `EXPO_PUBLIC_COPILOT_API_URL=http://localhost:3100`. Vale solo per `yarn web:copilot`: l'app Expo non la legge.
3. **Modello**: `ollama pull qwen3:8b` (Ollama aperto).
4. **Tre terminali**:
   ```bash
   cd copilot && yarn dev:mcp     # server MCP, porta 3101
   cd copilot && yarn dev:api     # API, porta 3100
   yarn web:copilot               # dashboard, http://localhost:5173
   ```
5. Nella dashboard: registrati (in locale nessuna email da confermare), crea azienda e sede, aggiungi qualcuno al team
   e qualche turno. Poi apri **Copilot**.

**Dati demo**: `copilot/local/seed-demo.sql` (azienda, 2 sedi, team, turni, ore, un'assenza), per un utente già registrato:
```bash
docker exec -i supabase_db_klokshift-copilot-local psql -U postgres -d postgres \
  -v ON_ERROR_STOP=1 -v email=tua@email.it < copilot/local/seed-demo.sql
```
Per fermare tutto: `yarn supabase --workdir copilot/local stop`.

## Batteria di domande (eval)

`yarn eval` fa al Copilot le domande di `evals/cases.ts` e controlla le risposte: strumenti chiamati con gli argomenti giusti, nomi e date nella risposta, nessun id, bozze senza regole violate. Usa il modello del `.env` (Ollama in sviluppo) e un'azienda di prova con dati fissi (`evals/world.ts`), servita da un Supabase finto dietro il **vero** server MCP: non servono né Supabase né i server avviati, solo Ollama.

```bash
yarn eval                                  # tutta la batteria (~10 minuti con qwen3:8b)
EVAL_ONLY=chi-lavora-sabato,ore-luca yarn eval   # solo alcuni casi
OLLAMA_MODEL=qwen3:14b yarn eval           # un altro modello locale
LLM_PROVIDER=mistral yarn eval             # Mistral (serve MISTRAL_API_KEY nel .env)
```

Alla fine stampa il punteggio (casi passati su totale) e salva il dettaglio in `evals/results/` (fuori da git). Si lancia prima e dopo ogni modifica a prompt, strumenti o modello: un cambiamento è buono se il punteggio non scende. `evals/harness.test.ts`, dentro `yarn test`, controlla con un modello finto che il mondo di prova e i controlli funzionino.

## Tracce (OpenTelemetry)

Ogni messaggio al Copilot è una traccia: la risposta, le chiamate al modello (tempi e token), gli strumenti, il server MCP e le query a Supabase, collegati tra loro (ADR-0014). Sono spente di default. Per vederle in locale:

```bash
yarn jaeger:up                                   # Jaeger su http://localhost:16686
# nel .env:  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
yarn dev:mcp   &&   yarn dev:api                 # riavvia i due servizi
```

Poi fai una domanda al Copilot e in Jaeger scegli il servizio `copilot-api`. Negli span ci sono solo tempi, nomi degli strumenti, esiti, conteggi e id: mai testi, nomi di persone o argomenti.

## Regole

- Le regole di `AGENTS.md` valgono anche qui: vocabolario (team, dipendente, sede), scritture solo via RPC, mai la malattia nelle notifiche.
- Ogni modulo ha i suoi test; pianificatore e validatore non dipendono da rete o database.
- Una decisione tecnica nuova si scrive come ADR in `docs/adr/` prima del codice.
