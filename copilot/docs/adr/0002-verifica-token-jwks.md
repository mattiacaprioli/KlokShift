# ADR-0002 · Token verificato con JWKS, dati letti con il token dell'utente

- **Stato:** accettata · 29 novembre 2026

## Contesto

Il Copilot deve sapere chi chiama e vedere solo i dati di quella persona. KlokShift isola le aziende con la RLS.

## Opzioni

- **Chiave `service_role` con filtri scritti nel codice:** ogni filtro dimenticato è una fuga di dati.
- **Token dell'utente:** si verifica la firma, poi si crea un client Supabase per richiesta con l'header `Authorization` dell'utente: la RLS esistente fa l'isolamento.

## Decisione

Verifica del token con le chiavi pubbliche JWKS del progetto (`supabase.auth.getClaims`), senza chiamare il server Auth a ogni richiesta. Il progetto usa già una chiave asimmetrica ES256 (verificato il 29 novembre 2026). Poi client Supabase per richiesta con il token dell'utente.

## Conseguenze

- Una sola fonte di verità per i permessi: la RLS di KlokShift.
- Il modulo `db` non ha funzioni con la chiave di servizio (unica eccezione: ADR-0003).

Fonte: [Supabase, JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys)
