# ADR-0004 · Pianificatore euristico deterministico

- **Stato:** accettata · 29 novembre 2026

## Contesto

La bozza deve rispettare sempre le regole R1–R9, essere veloce e spiegabile. Le sedi hanno decine di persone, non migliaia.

## Opzioni

- **Far scegliere al modello:** veloce da scrivere, ma non garantisce le regole e non è ripetibile.
- **Risolutore di vincoli (programmazione lineare):** ottimo matematicamente, più difficile da spiegare e da mantenere.
- **Euristica deterministica in TypeScript:** prima i posti più difficili da coprire, poi la persona migliore secondo un punteggio (ore da contratto, equità), controllando le regole a ogni passo.

## Decisione

Euristica deterministica in `packages/planner`, funzione pura dietro un'interfaccia `Planner`. Il modello interpreta la richiesta e spiega le scelte; non assegna mai.

## Conseguenze

- Stessi dati, stessa bozza: testabile con vitest in millisecondi.
- Se le eval mostrano bozze poco buone, si sostituisce l'implementazione con un risolutore senza toccare il resto.
