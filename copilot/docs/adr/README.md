# Decisioni tecniche (ADR)

Ogni scelta tecnica importante è un file numerato: contesto, opzioni, decisione, conseguenze. Una decisione non si cancella: se cambia, si scrive una ADR nuova che la sostituisce e si aggiorna lo stato della vecchia.

| ADR | Decisione | Stato |
| --- | --- | --- |
| [0001](0001-servizi-su-aws.md) | Servizi Node.js in container su AWS Francoforte | Accettata; worker e Redis tolti da 0012 |
| [0002](0002-verifica-token-jwks.md) | Token verificato con JWKS e RLS con il token dell'utente | Accettata |
| [0003](0003-identita-della-routine.md) | La routine usa il ruolo Postgres `copilot_worker` | Superata da 0012 |
| [0004](0004-pianificatore-euristico.md) | Pianificatore euristico deterministico | Accettata |
| [0005](0005-approvazione-nel-database.md) | Approvazione come stato in `ai_proposals` | Accettata |
| [0006](0006-interfaccia-del-modello.md) | Ollama in sviluppo, Bedrock in produzione | Accettata |
| [0007](0007-job-scheduler-per-sede.md) | Un Job Scheduler BullMQ per sede | Superata da 0012 |
| [0008](0008-dati-solo-dal-server-mcp.md) | Dati all'agente solo dal server MCP | Accettata |
| [0009](0009-streaming-sse.md) | Streaming con SSE | Accettata |
| [0010](0010-yarn-node-vitest.md) | yarn, Node.js e vitest come il resto del repository | Accettata |
| [0011](0011-scritture-con-rpc.md) | Scritture solo con RPC | Accettata |
| [0012](0012-settimana-su-richiesta.md) | La settimana si prepara su richiesta, non con una routine | Accettata |
| [0013](0013-argomenti-corretti-dal-codice.md) | Il codice corregge gli argomenti che il modello sbaglia | Accettata |
| [0014](0014-tracce-opentelemetry.md) | Tracce con OpenTelemetry, senza dati personali | Accettata |

Modello per una nuova ADR: copiare una esistente e mantenere le sezioni.
