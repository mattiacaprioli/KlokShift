# ADR-0003 · Con quale identità lavora la routine del giovedì

- **Stato:** superata da [ADR-0012](0012-settimana-su-richiesta.md) · 13 dicembre 2026 (accettata il 29 novembre 2026). Il ruolo `copilot_worker` non è mai stato creato in produzione.
- **Decide:** Mattia Caprioli

## In parole semplici

Ogni azione dell'agente è fatta a nome di qualcuno, e ne usa i permessi. In chat è il manager. Il giovedì alle 10 non c'è nessuno: la routine riceve un "tesserino" che apre solo tre porte, e nessuna porta dei turni.

## Contesto e problema

In chat il Copilot usa il token del manager e la RLS decide cosa vede. La routine del giovedì gira senza nessuno collegato, ma deve leggere i dati di pianificazione e salvare una bozza. Serve un'identità che non apra più di questo.

## Criteri di scelta

- **Privilegio minimo:** un errore nel worker non deve poter leggere altre aziende né scrivere turni.
- **Nessuna credenziale utente** salvata a lungo.
- **Compatibile con Supabase:** le chiavi JWT sono asimmetriche e la chiave privata sta sui server Supabase.
- **Tracciabilità:** nel registro deve risultare che l'azione è della routine.

## Opzioni considerate

| Opzione | Pro | Contro |
| --- | --- | --- |
| A · Chiave `service_role` nel worker | Semplice, già disponibile | Scavalca la RLS su tutto: un bug o una chiave rubata espongono tutte le aziende |
| B · Salvare il token del manager e agire a suo nome | Stessi permessi dell'utente | Credenziale lunga da custodire; azioni attribuite a chi non le ha fatte; si rompe se il manager cambia permessi o lascia l'azienda |
| C · Firmare noi un token "copilot" | Passerebbe dalla RLS | La chiave privata è di Supabase: non possiamo firmare; tornare al segreto condiviso peggiora la sicurezza |
| **D · Ruolo Postgres dedicato `copilot_worker`** | Il database stesso impedisce tutto il resto; nessun token utente salvato; azioni attribuite alla routine | Tre funzioni SQL in più da scrivere e testare; il worker si collega al database invece che alle API |

## Decisione

Opzione D. Il ruolo `copilot_worker` non ha permessi su nessuna tabella. Può solo eseguire:

1. `copilot_planning_snapshot(venue_id, week_start)`: dati di pianificazione di quella sede, con le assenze come semplice "assente", senza contatti né dati sanitari.
2. `create_copilot_proposal(...)`: salva la bozza con `source = 'routine'`.
3. `notify_copilot_draft_ready(proposal_id)`: aggiunge la riga in `notifications`, che fa partire la push.

Ogni funzione controlla che l'azienda abbia il Copilot attivo e scrive nel registro con attore "routine". L'approvazione resta sempre con il token del manager (ADR-0011).

## Conseguenze

- **Buone:** un bug nel worker al massimo crea una bozza sbagliata, che nessuno applica senza vederla; nessun token utente da custodire; il registro distingue routine e persone.
- **Da gestire:** password del ruolo in Secrets Manager, ruotata; le funzioni DEFINER restituiscono solo i campi necessari.
- **Verificato in M1 (5 dicembre 2026):** i ruoli personalizzati con LOGIN funzionano su connessione diretta, pooler dedicato e pooler condiviso, senza registrarli a parte; con il pooler condiviso l'utente è `copilot_worker.<project-ref>` ([Supabase](https://supabase.com/docs/reference/postgres/connection-strings)). In produzione un ruolo nuovo non ha permessi: 0 funzioni di `public` (su 169) e di `private` (su 158) eseguibili da PUBLIC, nessuna tabella aperta a PUBLIC.

## Come lo verifichiamo

Test SQL nel banco di KlokShift:

- `copilot_worker` non può leggere `shifts` direttamente né chiamare `assign`.
- Lo snapshot di una sede non contiene dati di altre sedi o aziende.
- Con il Copilot non attivo, le tre funzioni rifiutano.
- Già da M1: `supabase/tests/rls/164_copilot_worker_role.sql` (oggi `164_new_role_no_grants.sql`) verifica che un ruolo nuovo non legga tabelle né esegua funzioni di `public` e `private`.
