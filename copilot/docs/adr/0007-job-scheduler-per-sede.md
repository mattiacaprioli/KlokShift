# ADR-0007 · Un Job Scheduler BullMQ per sede

- **Stato:** superata da [ADR-0012](0012-settimana-su-richiesta.md) · 13 dicembre 2026 (accettata il 29 novembre 2026)

## Contesto

Ogni sede può avere giorno e ora diversi per la bozza automatica, nel fuso italiano.

## Opzioni

- **Un cron unico che scorre tutte le sedi:** una sede lenta o in errore rallenta le altre; orari diversi complicati.
- **Un Job Scheduler per sede:** `upsertJobScheduler` con `pattern` cron e `tz: "Europe/Rome"`, id = sede.

## Decisione

Un Job Scheduler per sede, creato o aggiornato quando cambiano le regole della sede, rimosso quando il Copilot si disattiva.

## Conseguenze

- Ora legale e fuso gestiti da BullMQ.
- Una sede in errore non blocca le altre; ogni job ha i suoi tentativi.
- L'indice unico su `(venue_id, week_start)` impedisce doppioni se il job riparte.

Fonte: [BullMQ, opzioni dei Job Scheduler](https://docs.bullmq.io/guide/job-schedulers/repeat-options)
