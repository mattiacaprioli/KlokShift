# ADR-0012 · La settimana si prepara su richiesta, non con una routine

- **Stato:** accettata · 13 dicembre 2026 · sostituisce [ADR-0003](0003-identita-della-routine.md) e [ADR-0007](0007-job-scheduler-per-sede.md)
- **Decide:** Mattia Caprioli

## In parole semplici

Il Copilot non prepara le settimane da solo il giovedì. Lo fa quando il manager lo chiede: in chat o con un clic in Turni.

## Contesto

Il piano di M4 prevedeva una routine: ogni giovedì una bozza per ogni sede, con un worker BullMQ, Redis e un ruolo Postgres dedicato. I software di turni concorrenti (Planday, Deputy, 7shifts, Homebase) generano invece la settimana su richiesta. Una bozza che arriva da sola rischia di essere ignorata o di superare quella su cui il manager sta lavorando.

## Decisione

- Pulsante «Prepara con il Copilot» in Turni → `POST /copilot/proposals/prepare` → `prepareWeek` (pianificatore deterministico, nessun LLM), con il token del manager.
- Origine: la settimana prima, un modello di settimana, oppure solo i turni già in bozza.
- `ai_proposals.source` vale `chat` o `button`.

## Conseguenze

- Cadono `apps/worker`, BullMQ, Redis e la notifica `copilot_draft_ready`: meno infrastruttura su AWS.
- Il ruolo `copilot_worker` non serve: non è mai stato creato in produzione. Il test 164 resta come guardia generica (un ruolo nuovo non riceve permessi).
- Nessuna identità senza utente: ogni bozza nasce con i permessi di chi la chiede.
