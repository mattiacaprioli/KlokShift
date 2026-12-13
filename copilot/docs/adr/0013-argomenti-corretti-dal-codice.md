# ADR-0013 · Il codice corregge gli argomenti che il modello sbaglia

- **Stato:** accettata · 13 dicembre 2026
- **Decide:** Mattia Caprioli

## In parole semplici

Un modello piccolo sbaglia le cose da copiare (UUID, anni, orari). Invece di sperare nel prompt, il codice sistema gli argomenti prima che lo strumento parta.

## Decisione

Middleware dell'agente (`apps/api/src/agent`):

- `conversationVenue`: un `venueId` vuoto o inventato diventa la sede della conversazione, a meno che non venga da `list_venues`.
- `upcomingWeek`: la settimana da preparare va al suo lunedì e mai nel passato («4 gennaio» scritto a dicembre è l'anno dopo); senza settimana, quella della data scritta dal manager.
- `templateDaysGuard`: i giorni dei modelli solo se detti dal manager.
- `spokenShiftGuard`: in `change_proposal` il turno vale solo se il manager l'ha scritto.
- Modello di settimana per **nome**, non per id.

## Conseguenze

- Gli errori tipici del modello non arrivano allo strumento; il log dei tool mostra gli argomenti già corretti.
- Non è una difesa dalla prompt injection: quella resta affidata a permessi (RLS), approvazione del manager e regole nel codice.
