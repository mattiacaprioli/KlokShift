# ADR-0010 · yarn, Node.js e vitest come il resto del repository

- **Stato:** accettata · 29 novembre 2026

## Contesto

Bun è un plus nell'annuncio di Original Land, ma KlokShift usa yarn 1 ("niente npm"), Node 22 in CI e vitest.

## Decisione

Il Copilot usa yarn 1, Node.js 22 (`.nvmrc`; 22.14 fino al 20/12/2026, poi 22.24 perché OpenTelemetry 3 chiede almeno 22.15), TypeScript ~6.0, vitest 5.0.1. Progetto ESM, come i pacchetti di NestJS 12. Nei test SWC al posto di esbuild, perché Nest ha bisogno dei metadati dei decoratori.

## Conseguenze

- Un solo modo di installare e testare in tutto il repository.
- In un progetto esistente vincono le convenzioni del cliente, non le preferenze personali.
