# KlokShift Copilot

Assistente AI per chi gestisce i turni: prepara la bozza della settimana, risponde a domande sul team e propone chi può coprire un turno. Ogni scrittura passa dall'approvazione del manager.

| Stato | Ultimo aggiornamento | Responsabile |
| --- | --- | --- |
| M0–M4 concluse; prossima M5 (qualità e rilascio) | 13 dicembre 2026 | Mattia Caprioli |

Documenti di lavoro completi (con schemi):

- [Brief](https://claude.ai/artifact/FyXJv4quFSh9Emmr8NLh2w)
- [Specifica funzionale](https://claude.ai/artifact/2KsMKeBvMjdCQH4vwWBpVp)
- [Architettura e ADR](https://claude.ai/artifact/6wX9pizqCMfetvgmKJrYat)

Questo file è il riassunto versionato nel repository. Se i documenti e questo file non coincidono, vale l'ultima decisione presa e va aggiornato l'altro.

---

## 1. Problema e obiettivi

Oggi il manager prepara la settimana a mano incrociando fabbisogno per ruolo, ferie, disponibilità e ore già lavorate: per una sede con 15–20 persone serve circa un'ora. Le domande veloci ("chi è in ferie venerdì?") richiedono più schermate.

Il Copilot è anche un componente aggiuntivo a pagamento e il progetto di portfolio costruito con il processo di un'agenzia AI.

| Obiettivo | Criterio di successo |
| --- | --- |
| Risparmiare tempo | Bozza di una settimana per una sede in meno di 1 minuto |
| Bozze utilizzabili | Il manager cambia al massimo il 20% delle assegnazioni |
| Regole sempre rispettate | 0 assegnazioni con persone assenti, ruolo sbagliato o oltre i limiti: le regole le controlla il codice |
| Nessun dato inventato | Ogni risposta cita turni, persone e date da cui viene |
| Isolamento dei dati | 0 accessi ai dati di un'altra azienda, coperto da test automatici |
| Qualità | CI verde a ogni PR, test sui criteri di accettazione |

## 2. Ambito MVP

| Dentro l'MVP | Dopo |
| --- | --- |
| Chat del Copilot nella dashboard web (`web/`), con streaming | Copilot nell'app mobile |
| Domande su turni, assenze, ore, ruoli | Copilot per i dipendenti |
| Bozza: assegna persone ai turni in bozza e crea i turni dai modelli (US-13), da un'altra settimana o da un modello di settimana | Bozza di più settimane insieme |
| Proposta di sostituzione per un posto scoperto | Messaggi automatici ai dipendenti |
| Approvazione del manager prima di ogni scrittura | Pubblicazione automatica |
| Settimana preparata **su richiesta**: in chat o con il pulsante «Prepara con il Copilot» in Turni (ADR-012) | Previsione del fabbisogno |
| Server MCP di KlokShift (uso interno) | Server MCP aperto ai clienti (Claude, ChatGPT) |
| Registro di ogni azione | Statistiche d'uso per il piano |

## 3. Decisioni di prodotto

| Tema | Decisione |
| --- | --- |
| Prezzo | Componente aggiuntivo a pagamento: voce in più nell'abbonamento Paddle, come la sede aggiuntiva. Proposta: 19 €/mese o 190 €/anno per azienda, uguale per tutte le fasce, IVA esclusa; bozze settimanali illimitate e circa 300 messaggi al mese (oltre si rallenta, non si paga di più). Lancio gratuito per 2–3 mesi ai clienti fondatori come pilota |
| Dove sta la chat | Nella dashboard React di KlokShift, accanto al calendario dei turni |
| Dove gira | Servizi Node.js su AWS Francoforte (`eu-central-1`), stessa regione del progetto Supabase |
| Regole di pianificazione | Per sede: riposo minimo tra due turni e ore massime al giorno e alla settimana. Valori scelti dall'azienda; se non impostati valgono 0 (nessun vincolo). Suggerimento in impostazioni: "di solito 11 ore" |
| Turni vuoti | Nell'MVP il Copilot assegna persone a turni in bozza esistenti; la creazione dai modelli è la US-13 |

## 4. Utenti e permessi

Il Copilot eredita i permessi che l'utente ha già; li controlla il server, mai il prompt.

| Chi | In KlokShift | Cosa può fare |
| --- | --- | --- |
| Titolare | `authority = owner` | Tutto su tutte le sedi; attiva il componente aggiuntivo; imposta le regole |
| Responsabile turni | `collaborator` con `can_shifts` | Chat, bozze, approvazioni sulle sedi del suo ambito (`scope`) |
| Responsabile senza turni | `collaborator` senza `can_shifts` | Nessun accesso |
| Dipendente | `authority = none` | Nessun accesso nell'MVP |

Ore lavorate e timbrature richiedono anche `can_hours`; dati di contratto anche `can_staff`. Senza componente aggiuntivo il Copilot non compare.

## 5. User story (sintesi)

| ID | Storia | Criteri principali |
| --- | --- | --- |
| US-01 | Attivare il Copilot | Attivo solo con la voce Copilot nell'abbonamento; fine periodo dopo annullamento → 403 |
| US-02 | Vedere solo le mie sedi | Sede fuori `scope` → "Non hai accesso a questa sede", nessun dato |
| US-03 | Chi è assente | Solo assenze `approved`; `pending` a parte; mai `rejected`/`withdrawn` |
| US-04 | Ore lavorate | Timbrature non annullate + correzioni; confronto con ore da contratto |
| US-05 | Domande fuori ambito | Spiega cosa sa fare, non inventa |
| US-06 | Bozza della settimana | Solo turni in bozza con posti scoperti; entro 60 s; motivazione per ogni assegnazione; elenco dei posti non coperti; nessuna scrittura prima dell'ok; una modifica crea una nuova versione |
| US-07 | Approvare | Tutto o in parte; ricontrollo sui dati attuali; conflitti → nessuna scrittura senza conferma; RPC `apply_copilot_proposal` in una transazione |
| US-08 | Rifiutare | Stato `rejected` con nota, nessuna scrittura |
| US-09 | Coprire un posto ✅ | Candidati che passano R1–R8, ordinati per distanza dalle ore da contratto, con chi non può e perché; la sostituzione la fa il manager in Turni |
| US-10 | Prepara con il Copilot (pulsante in Turni) | Settimana non ancora iniziata; da: settimana prima, modello di settimana, solo turni in bozza; stessa bozza della chat, senza LLM; `source = 'button'`; si apre nella griglia |
| US-11 | Regole della sede | Riposo minimo e ore massime; default 0 |
| US-12 | Registro ✅ | Ogni domanda, tool, bozza, approvazione, con utente e orario. Gli strumenti stanno con la risposta (`ai_messages.tools`: nome, esito, millisecondi; mai argomenti o risultati) |
| US-13 | Turni dai modelli (M3b) | Turni da `shift_templates` e assegnazioni nella stessa bozza; i giorni li dice il manager (se mancano il Copilot li chiede) |
| US-14 | Come la settimana scorsa (M4) | Ripete i turni veri di un'altra settimana (non annullati, non fuori turno, non registrati a posteriori); persone scelte da capo |
| US-15 | Modelli di settimana (M4) | «Salva come modello di settimana» in Turni (max 20 per sede, senza persone); il Copilot li usa per nome |

## 6. Regole del validatore

Funzione TypeScript pura, eseguita quando nasce la bozza e all'approvazione. Le regole bloccanti sono ripetute anche nella RPC di approvazione.

| Codice | Regola | Tipo |
| --- | --- | --- |
| R1 | Persona attiva nell'azienda e nella sede | Blocca |
| R2 | Ha il ruolo richiesto, ruolo non archiviato | Blocca |
| R3 | Nessuna assenza `approved` che copre il turno | Blocca |
| R4 | Sede non chiusa (`venue_closures`, anche annuali) né in giorno di riposo (`rest_days`) | Blocca |
| R5 | Nessun turno sovrapposto in nessuna sede dell'azienda | Blocca |
| R6 | Riposo minimo tra due turni (se > 0), anche dopo mezzanotte | Blocca |
| R7 | Ore massime giorno e settimana (se > 0) | Blocca |
| R8 | Assegnati ≤ posti richiesti per ruolo | Blocca |
| R9 | Turno della sede e settimana scelte, `open`, in bozza | Blocca |
| R10 | Supera le ore da contratto del periodo | Avviso |
| R11 | Richiesta di cambio o assenza `pending` per quella data | Avviso |

## 7. Tool del server MCP

Il workspace arriva dal token, mai dagli argomenti. Nessun tool scrive turni o assegnazioni.

| Tool | Input | Permesso | Scrive |
| --- | --- | --- | --- |
| `list_venues` | — | `can_shifts` | No |
| `list_shifts` | `venueId`, `from`, `to` (max 31 giorni), `onlyDrafts?` — con chi lavora: nome e ruolo | `can_shifts` | No |
| `get_shift` | `shiftId` — posti per ruolo, persone (nome e ruolo) | `can_shifts` | No |
| `list_staff` | `venueId` | `can_shifts` (+ `can_staff` per i contratti) | No |
| `list_absences` | `venueId`, `from`, `to` (max 366 giorni) — date e stato, **mai il tipo** | `can_shifts` | No |
| `get_worked_hours` | `venueId`, `from`, `to` (max 93 giorni) — ore per persona, come la schermata Ore | `can_hours` | No |
| `list_shift_templates` | `venueId` — modelli di turno: nome, orari, posti per ruolo | `can_shifts` | No |
| `list_week_templates` | `venueId` — modelli di settimana: nome, quanti turni, in quali giorni | `can_shifts` | No |
| `propose_schedule` | `venueId`, `weekStart`, `templates?` (modelli + giorni), `copyFromWeek?`, `weekTemplate?` (**nome** del modello) | `can_shifts` | Solo bozza |
| `change_proposal` | `venueId`, `weekStart?` (una data della settimana; senza, l'ultima bozza), `changes[]`: `person`, `day`, `shift?`, `replace?`, `remove?` — nomi e giorni come li scrive il manager | `can_shifts` | Solo bozza (nuova versione) |
| `find_replacements` | `venueId`, `date`, `shift?`, `person?` (chi va sostituito), `role?` — candidati che passano R1–R8, in ordine (prima chi non ha avvisi, poi chi è più lontano dalle ore da contratto); chi non può e perché. La risposta la scrive il codice; la sostituzione si fa in Turni | `can_shifts` | No |

`propose_schedule` e il pulsante in Turni usano la stessa funzione, `prepareWeek` in `packages/db`: stessa bozza per le due strade.

I limiti di periodo seguono quante righe tornano (turni tanti, ore una riga a persona, assenze poche). Un periodo troppo lungo è un errore che dice come dividerlo (le due chiamate da fare): un modello piccolo, davanti a un errore vago, si arrende o inventa.

Input validati con Zod; errori come `isError`; al modello solo nome, ruolo e orari (mai email, telefono, matricola, protocollo INPS); testi liberi in un campo separato, trattati come non fidati.

## 8. API ed eventi SSE

Tutte con `Authorization: Bearer <token Supabase>`; 401 senza token, 403 senza Copilot o permesso, 429 oltre il limite.

| Metodo | Percorso | Cosa fa |
| --- | --- | --- |
| `POST` | `/copilot/conversations` | Apre una conversazione su una sede |
| `GET` | `/copilot/conversations` | Le mie conversazioni, dall'ultima usata (max 50) |
| `GET` | `/copilot/conversations/:id` | Storico |
| `POST` | `/copilot/conversations/:id/messages` | Messaggio, risposta in `text/event-stream` |
| `GET` | `/copilot/proposals` | Elenco bozze a pagine (`venueId?`, `status` o `decided`, `weekStart?`, `cursor?`, `limit?`) → `{ proposals, nextCursor }` |
| `GET` | `/copilot/proposals/:id` | Una bozza, con orari, nomi e ruoli di oggi; `index` per ogni assegnazione |
| `POST` | `/copilot/proposals/prepare` | Il pulsante in Turni: `{ venueId, weekStart, from: previous_week \| week_template (+ weekTemplateId) \| drafts }` → `{ proposalId, reason }` (`reason` se non c'era niente da fare); 400 `week_started` per una settimana già iniziata |
| `POST` | `/copilot/proposals/:id/approve` | Approva tutto o `{ indexes }` (0-based); 409 `proposal_conflicts` con l'elenco, `proposal_not_pending`, `proposal_expired` |
| `POST` | `/copilot/proposals/:id/reject` | Rifiuta, `{ note }` facoltativa (max 500) |
| `GET` | `/copilot/audit` | Registro (solo titolare) |
| `GET`, `PUT` | `/copilot/venues/:venueId/rules` | Regole della sede |
| `GET` | `/health` | Stato del servizio |

Eventi: `meta`, `token`, `tool_start`, `tool_end`, `proposal`, `sources`, `error`, `done`. Se il client chiude, il servizio interrompe il modello (`AbortSignal`).

## 9. Modello dati

Tutto in `supabase/migrations`, con RLS e scritture solo via RPC.

| Tabella / modifica | Contenuto |
| --- | --- |
| `venue_scheduling_rules` | `min_rest_minutes`, `max_daily_minutes`, `max_weekly_minutes` (default 0) |
| `member_availability` | giorno, fascia, `available` / `unavailable` / `preferred` |
| `ai_conversations`, `ai_messages` | Chat del Copilot: domande e risposte, con la bozza creata e gli strumenti usati (messaggi cancellati dopo 90 giorni) |
| `ai_proposals` | Bozza: sede, settimana, versione, stato, `payload` jsonb (turni nuovi, assegnazioni, posti scoperti), `source` (`chat` / `button`) |
| `week_templates` | Modelli di settimana: sede, nome, turni (giorno della settimana, orari, posti per ruolo; mai persone) |
| `ai_audit_log` | Registro, non modificabile (12 mesi) |
| `billing_subscriptions.copilot_addon` | Componente aggiuntivo attivo, aggiornato dal webhook Paddle |
| RPC nuove | `create_copilot_proposal` (`p_source`), `apply_copilot_proposal`, `reject_copilot_proposal`, `copilot_planning_snapshot`, `save_week_template`, `rename_week_template`, `delete_week_template`, `log_copilot_event` |

Una sola bozza viva (`pending`) per sede e settimana: una nuova, dalla chat o dal pulsante, supera la precedente. Pulizia ogni notte (pg_cron): superate e scadute via dopo 30 giorni, decise dopo 12 mesi.

## 10. Architettura

```
Dashboard React (web/) ──SSE──▶ copilot-api (Nest.js) ──MCP/HTTP──▶ mcp-klokshift ──token utente──▶ Supabase (RLS)
                                     │                                                        ▲
                                     ├──▶ Amazon Bedrock (Francoforte) / Ollama in sviluppo     │
                                     ├── pulsante in Turni: prepareWeek, senza LLM ─────────────┤
                                     └── approvazione: RPC apply_copilot_proposal ──────────────┘
```

Struttura nel repository:

```
shared/copilot/            schemi Zod ed eventi SSE condivisi con la dashboard
supabase/migrations/       tabelle, policy e RPC del Copilot
supabase/tests/            test SQL di isolamento e di approvazione
copilot/                   progetto Node.js con workspace yarn e yarn.lock propri
  apps/api/                Nest.js: chat, bozze, approvazioni, regole, registro
  apps/mcp/                server MCP Streamable HTTP
  packages/planner/        pianificatore + validatore, funzioni pure
  packages/db/             client Supabase con token utente, chiamate RPC, prepareWeek
  packages/llm/            interfaccia del modello: Ollama e Bedrock
  evals/                   settimane di esempio e valutazione
  docs/adr/                una ADR per file
.github/workflows/copilot.yml   parte solo se cambiano copilot/, shared/copilot/ o supabase/
```

`copilot/` va escluso dal `tsconfig.json` della radice e dal `blockList` di Metro.

## 11. Regole di KlokShift che valgono per il Copilot

| Regola (da `AGENTS.md` / `ARCHITECTURE.md`) | Conseguenza |
| --- | --- |
| yarn, vitest | Il Copilot usa yarn, Node.js LTS e vitest (ADR-010) |
| Scritture solo via RPC | Bozze, approvazioni e registro via RPC (ADR-011) |
| Bozza = `published_at` nullo, visibile solo a chi ha «Turni» o «Team» | Il Copilot lavora solo sulle bozze |
| Lock azienda → turni | `apply_copilot_proposal` li prende nello stesso ordine |
| Vocabolario: team, dipendente, sede | Glossario nel prompt; test del glossario sui testi |
| Nuovo fornitore che riceve dati = sub-responsabile | AWS in `sub-responsabili.html`, email ai titolari 15 giorni prima |
| Tipi del DB generati | Il Copilot usa i tipi generati |

## 12. ADR

| ADR | Decisione | Alternative scartate |
| --- | --- | --- |
| 001 | Servizi Node.js in container su AWS Francoforte | Edge Functions (fatte per richieste brevi) |
| 002 | Token verificato con JWKS (`getClaims`); client Supabase per richiesta con il token dell'utente. Il progetto usa già una chiave ES256 | `service_role` con filtri nel codice |
| 003 | ~~La routine usa il ruolo Postgres `copilot_worker`~~ — superata da ADR-012 | `service_role`; salvare il token del manager; firmare un token su misura |
| 004 | Pianificatore euristico deterministico in TypeScript, dietro un'interfaccia | Risolutore di vincoli; far scegliere al modello |
| 005 | Approvazione come stato in `ai_proposals` + RPC | Middleware di approvazione; scrivere subito sulle bozze; pausa del grafo con LangGraph |
| 006 | Interfaccia del modello: Ollama in sviluppo, Bedrock Francoforte in produzione | Fornitore diretto; un solo modello |
| 007 | ~~Un Job Scheduler BullMQ per sede~~ — superata da ADR-012 | Un cron unico per tutte le sedi |
| 008 | Dati all'agente solo dal server MCP, servizio separato | Funzioni chiamate direttamente dall'agente |
| 009 | Streaming con SSE | WebSocket |
| 010 | yarn, Node.js LTS, vitest | Bun (convenzioni del repository) |
| 011 | Scritture solo con RPC nuove | Insert diretti (revocati in KlokShift) |
| 012 | La settimana si prepara su richiesta (chat o pulsante), non con una routine automatica | Routine del giovedì con BullMQ, Redis e `copilot_worker` |
| 013 | Il codice corregge gli argomenti che un modello piccolo sbaglia: sede, settimana, modello per nome | Fidarsi del prompt |

### ADR-003 · Con quale identità lavora la routine del giovedì (superata da ADR-012)

- **In parole semplici:** ogni azione dell'agente è fatta a nome di qualcuno. In chat è il manager; il giovedì alle 10 non c'è nessuno, quindi la routine ha un "tesserino" che apre solo tre porte e nessuna porta dei turni.
- **Decisione:** ruolo Postgres `copilot_worker` senza permessi sulle tabelle; può eseguire solo `copilot_planning_snapshot`, `create_copilot_proposal`, `notify_copilot_draft_ready`. Ogni funzione controlla che il Copilot sia attivo e registra l'attore "routine". L'approvazione resta sempre con il token del manager.
- **Perché non le altre:** `service_role` scavalca la RLS su tutto; salvare il token del manager vuol dire custodire una credenziale lunga e attribuirgli azioni non sue; firmare un token non si può, perché la chiave privata sta sui server Supabase.
- **Verificato in M1:** il ruolo si collega anche dal pooler condiviso (utente `copilot_worker.<project-ref>`) e un ruolo nuovo non ha permessi su tabelle e funzioni (test `supabase/tests/rls/164_new_role_no_grants.sql`, rimasto come guardia generica).
- **Test:** `copilot_worker` non legge `shifts` né chiama `assign`; lo snapshot di una sede non contiene altre sedi o aziende; con Copilot non attivo le funzioni rifiutano.

### ADR-005 · Dove aspetta l'approvazione del manager

- **In parole semplici:** l'agente propone, il manager decide. La proposta non resta "in testa" all'agente: è un preventivo salvato nel database con un'etichetta che dice a che punto è.
- **Stati:** `pending` → `approved` · `partially_approved` · `rejected` · `superseded` (nuova versione) · `expired` (settimana finita, o turni scelti già tutti finiti). Solo i primi due scrivono assegnazioni, attraverso `apply_copilot_proposal`. A settimana iniziata la bozza si approva ancora: i turni già finiti si saltano (`skippedPast`) e la bozza risulta approvata in parte.
- **Perché non LangGraph qui:** la pausa del grafo è legata a una conversazione; la bozza dal pulsante nasce senza conversazione e può essere approvata giorni dopo, da un altro manager. LangGraph resta per i flussi a più passi in chat (US-13).
- **Test:** approvare dopo un riavvio funziona; due approvazioni insieme → una riesce, l'altra 409; un'assenza nuova tra bozza e approvazione → 409 con i conflitti; una bozza scaduta non si approva.

### ADR-012 · La settimana si prepara su richiesta, non da sola

- **In parole semplici:** il Copilot non prepara le settimane da solo il giovedì. Lo fa quando il manager lo chiede: in chat o con un clic in Turni.
- **Perché:** i software di turni concorrenti (Planday, Deputy, 7shifts, Homebase) generano la settimana su richiesta, non in automatico. Una bozza che arriva da sola rischia di essere ignorata o di superare quella su cui il manager sta lavorando. Il caso più frequente («come la settimana scorsa», «con il modello Normale») diventa un clic.
- **Decisione:** pulsante «Prepara con il Copilot» in Turni → `POST /copilot/proposals/prepare` → `prepareWeek` (pianificatore deterministico, nessun LLM) con il token del manager. Origine: settimana prima, modello di settimana, solo turni in bozza. `ai_proposals.source = 'button'`.
- **Cosa cade:** `apps/worker`, BullMQ, Redis, la notifica `copilot_draft_ready`. Il ruolo `copilot_worker` (ADR-003) non è mai stato creato in produzione: non serve più.
- **Test:** API (le tre origini, settimana iniziata 400, sede non gestita 403), `prepareWeek` (source, motivi senza bozza), SQL 174 (`p_source`, niente conversazione dal pulsante).

### ADR-013 · Il codice corregge quello che il modello copia male

- **In parole semplici:** `qwen3:8b` sbaglia le cose da copiare (UUID, anni). Invece di sperare nel prompt, il codice sistema gli argomenti prima che lo strumento parta.
- **Decisione:** middleware dell'agente: `conversationVenue` (un `venueId` vuoto o inventato diventa la sede della conversazione, a meno che non venga da `list_venues`), `upcomingWeek` (la settimana da preparare va al suo lunedì e mai nel passato: «4 gennaio» scritto a dicembre è l'anno dopo), `templateDaysGuard` (giorni dei modelli solo se detti dal manager), `spokenShiftGuard` (in `change_proposal` il turno vale solo se il manager l'ha scritto: da «l'11 gennaio» il modello ricavava «11:00»); senza settimana, quella della data scritta dal manager. Il modello di settimana si indica per **nome**, non per id.
- **Test:** `venue.test.ts`, `weeks.test.ts`, `findWeekTemplate` in `prepare.test.ts`.

## 13. Ambienti

| Ambiente | Dove | Dati | Modello | Deploy |
| --- | --- | --- | --- | --- |
| Sviluppo | Il progetto Supabase dell'app, finché non ha clienti; oppure lo stack completo in locale (`copilot/local`, Docker) | Dati di prova propri; in locale `copilot/local/seed-demo.sql` | Ollama `qwen3:8b` (`OLLAMA_THINK=false`) | A mano |
| Staging | AWS Francoforte, progetto Supabase separato | Seed, mai clienti | Bedrock | A ogni merge su `main` |
| Produzione | AWS Francoforte, progetto Supabase di KlokShift | Clienti con Copilot attivo | Bedrock | Da tag, con approvazione manuale |

Su AWS: ECS Fargate, Secrets Manager (niente Redis: la routine è scartata, ADR-012). Prima di creare risorse: preventivo con il calcolatore AWS e budget con avviso.

## 14. Test e valutazione

| Livello | Cosa | Quando |
| --- | --- | --- |
| Unit | Regole R1–R11 e casi limite (mezzanotte, assenze parziali, chiusure annuali, riposo 0) | Ogni PR |
| Isolamento | Ogni tool MCP: azienda A non vede B; `scope = selected` non vede altre sedi | Ogni PR |
| Server MCP | Schemi degli 11 tool, errori come `isError` | Ogni PR |
| Agente | Scelta dei tool, limiti, "servizio non disponibile" con modello finto | Ogni PR |
| Eval | `yarn eval` (`copilot/evals`): domande con risposta attesa su un'azienda di prova, vero server MCP, modello del `.env`; controlla strumenti e argomenti, nomi e date, bozze senza violazioni R1–R9. 33 domande: dati, seguiti, altra sede, permessi mancanti, bozze, sostituzioni, fuori ambito, prompt injection. 30/30 con qwen3:8b prima delle sostituzioni | Prima e dopo ogni modifica a prompt, strumenti o modello; prima di ogni rilascio |
| End-to-end | Bozza → apri → approva → assegnazioni nel calendario (Playwright, staging) | Prima di ogni rilascio |

Un rilascio parte solo con eval almeno uguali alla versione precedente.

## 15. Requisiti non funzionali

- Primo testo entro 3 s; bozza entro 60 s.
- Massimo 8 chiamate ai tool per messaggio; timeout 10 s per tool con un nuovo tentativo, solo per le letture (una bozza ripetuta sostituirebbe la prima). Un timeout che resta diventa un errore dello strumento, che il Copilot spiega: la risposta non si interrompe.
- Limite di messaggi al mese per azienda; costo e token di ogni messaggio nel registro.
- Server MCP o modello non raggiungibili → risposta fissa "servizio non disponibile".
- **Grounding nel codice**: in chat arriva solo la risposta finale (la narrazione dei passaggi con strumenti si scarta). Una risposta che parla di turni, team, assenze o ore senza nessuno strumento chiamato nel turno non viene mostrata: l'agente riprova una volta con un'istruzione in più; se risponde ancora a memoria, il manager riceve una frase fissa su cosa sa fare il Copilot (US-05), mai dati inventati.
- I periodi («questa settimana», «questo mese»…) li calcola il codice e li scrive nel prompt: il modello non fa aritmetica sulle date.
- Una riga JSON per ogni tool chiamato (`copilot.tool_call`: strumento, argomenti, durata, esito, conversazione), mai il risultato.
- Trace OpenTelemetry per messaggio (ADR-0014): `copilot.reply` → modello e strumenti → server MCP → Supabase, una traccia sola; negli span niente testi, nomi o argomenti. Spente se manca `OTEL_EXPORTER_OTLP_ENDPOINT`.
- Risposte in italiano, fuso `Europe/Rome`.

## 16. Milestone

| Milestone | Contenuto | Stima |
| --- | --- | --- |
| M0 · Setup | `copilot/`, esclusioni da tsconfig e Metro, CI dedicata, Docker Compose, ADR in file | 4–5 h |
| M1 · Server MCP | Tool di sola lettura, token → RLS, test di isolamento, verifica ruolo `copilot_worker` | 10–12 h |
| M2 · Copilot che risponde ✅ | Nest.js, `createAgent` + `MCPAdapter` + middleware, chat SSE nella dashboard, storico, grounding, log dei tool | 10–12 h |
| M3 · Bozza dei turni ✅ | Pianificatore, validatore, `ai_proposals`, `apply_copilot_proposal`, schermata delle bozze, chat flottante con storico | 12–15 h |
| M3b · Turni dai modelli ✅ | US-13: modelli + giorni detti in chat (chiesti se mancano), turni nuovi nella stessa bozza, creati all'approvazione | da stimare |
| M4 · Settimana su richiesta ✅ | «Come la settimana scorsa», modelli di settimana, pulsante «Prepara con il Copilot» in Turni (senza LLM); bozza in griglia; routine scartata (ADR-012) | — |
| M5 · Qualità ✅ | Batteria di 30 domande (30/30 con qwen3:8b), fornitore del modello da configurazione (Ollama, Mistral), tracce OpenTelemetry (ADR-0014) | — |
| M6 · Rilascio | Con i primi clienti paganti: modello in affitto scelto con la batteria, deploy dei due servizi, raccoglitore delle tracce, sub-responsabili nella privacy policy | da stimare |

## 17. Domande aperte

- [ ] Confermare 19 €/mese dopo il pilota: costo del modello per azienda (misurato in M5) sotto il 20–25% del prezzo e risposte dei clienti fondatori.
- [ ] Modello di produzione: si sceglie in M6 facendo girare la batteria (`yarn eval`) su 2–3 modelli in affitto (qualità, tempo, costo per domanda).
- [ ] Budget mensile massimo per server e modello (M6).

## Fonti

- [Supabase, JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys)
- [AWS, protezione dei dati in Amazon Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/data-protection.html)
