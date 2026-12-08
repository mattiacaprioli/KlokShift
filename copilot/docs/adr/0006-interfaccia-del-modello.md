# ADR-0006 · Ollama in sviluppo, Amazon Bedrock in produzione

- **Stato:** accettata · 29 novembre 2026

## Contesto

In sviluppo serve un modello gratuito e locale; in produzione un modello affidabile che tenga i dati dei dipendenti in UE.

## Opzioni

- **Chiamare direttamente un fornitore:** il codice resta legato a lui.
- **Un solo modello per tutto:** in locale un modello piccolo, in produzione uno migliore, con codice diverso.
- **Interfaccia unica in `packages/llm`:** stessa interfaccia, due implementazioni scelte da configurazione.

## Decisione

Interfaccia unica. Sviluppo: Ollama (`qwen3:8b`, con `OLLAMA_THINK=false`; fino al 08/12 `qwen2.5:7b`, che nelle domande successive spesso rispondeva senza chiamare gli strumenti). Produzione: Amazon Bedrock a Francoforte; il modello si sceglie in M5 confrontandone 2–3 con le eval (qualità, velocità, costo per bozza).

## Conseguenze

- Bedrock non salva né registra prompt e risposte e non li usa per addestrare modelli; nessuna chiave API da gestire, si usa IAM.
- AWS entra tra i sub-responsabili prima del lancio.

Fonte: [AWS, protezione dei dati in Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/data-protection.html)
