# ADR-0005 · Dove aspetta l'approvazione del manager

- **Stato:** accettata · 29 novembre 2026
- **Decide:** Mattia Caprioli

## In parole semplici

L'agente propone, il manager decide. La proposta non resta "in testa" all'agente: è un preventivo salvato nel database, con un'etichetta che dice a che punto è. Il manager lo apre quando vuole, anche giorni dopo.

## Contesto e problema

Il Copilot non scrive i turni da solo: propone e aspetta l'ok (human in the loop). Le bozze però nascono anche senza conversazione (la routine del giovedì), l'ok può arrivare giorni dopo, da un altro manager o da un altro dispositivo, e nel frattempo i dati possono cambiare.

## Criteri di scelta

- **Durata:** la bozza sopravvive a riavvii e deploy.
- **Visibilità:** tutti i manager della sede la vedono nella dashboard.
- **Controllo fine:** si approva tutta o in parte, si rifiuta con una nota, si chiede una nuova versione.
- **Dati freschi:** all'approvazione le regole si ricontrollano sui dati di quel momento.
- **Coerenza con KlokShift:** scritture solo con RPC e tracciate.

## Opzioni considerate

| Opzione | Pro | Contro |
| --- | --- | --- |
| A · Pausa del grafo con LangGraph (`interrupt` + checkpoint in Postgres) | Pausa e ripresa già pronte; ottima dentro una conversazione | Lo stato è legato a una conversazione, che la routine non ha; elencare le bozze nella dashboard vuol dire interrogare i checkpoint; approvazione parziale e scadenze da costruire comunque |
| B · Middleware di approvazione di LangChain (`humanInTheLoopMiddleware`) | Poche righe di configurazione | Si basa sulla stessa pausa di A; pensato per approvare una singola chiamata a un tool in chat |
| C · L'agente scrive subito sui turni in bozza (già invisibili al team) | Nessuna tabella nuova | Mescola il lavoro dell'agente con quello del manager; niente rifiuto né versioni |
| **D · Riga in `ai_proposals` con uno stato + RPC di approvazione** | Durevole, visibile, interrogabile in SQL; approvazione parziale, scadenze, storico | Tabella e stati da progettare |

## Decisione

Opzione D. Stati: `pending` → `approved` · `partially_approved` · `rejected` · `superseded` · `expired`.

1. Da `pending` si esce una sola volta: la RPC blocca la riga, quindi due approvazioni contemporanee producono una sola scrittura.
2. `approved` e `partially_approved` si raggiungono solo con `apply_copilot_proposal`, che ricontrolla R1–R9 e scrive in una transazione.
3. Una nuova versione mette la precedente in `superseded`; una bozza della settimana già iniziata diventa `expired`.

## Conseguenze

- **Buone:** la bozza è un dato come gli altri: si vede, si filtra, si conta, si audita; il servizio può riavviarsi in qualsiasi momento.
- **Da gestire:** un job orario per le scadenze; la dashboard deve mostrare bene i conflitti.

## Come lo verifichiamo

- Approvare dopo un riavvio del servizio funziona.
- Due approvazioni contemporanee: una riesce, l'altra riceve 409.
- Una nuova assenza tra bozza e approvazione: 409 con i conflitti, nessuna scrittura.
- Una bozza scaduta non si può approvare.

## Quando useremo LangGraph

Per i flussi a più passi dentro una conversazione, dove l'agente si ferma e poi continua a ragionare: è il caso della US-13 (turni creati dai modelli).
