# ADR-0011 · Scritture solo con RPC

- **Stato:** accettata · 29 novembre 2026

## Contesto

In KlokShift le scritture dirette sulle tabelle sono revocate: tutto passa da RPC atomiche (`assign`, `create_shifts`, `publish_shifts`…) che controllano i permessi e prendono i lock azienda → turni.

## Decisione

RPC nuove: `create_copilot_proposal` (salva la bozza), `apply_copilot_proposal` (approva: ricontrolla le regole bloccanti, scrive le assegnazioni in una transazione, solo su turni in bozza, solo con «Turni»), `log_copilot_event` (registro). Il servizio le chiama con il token dell'utente.

## Conseguenze

- Le regole critiche vivono anche nel database: valgono qualunque client chiami.
- Il validatore TypeScript resta per spiegare le scelte e mostrare gli avvisi prima dell'approvazione.
