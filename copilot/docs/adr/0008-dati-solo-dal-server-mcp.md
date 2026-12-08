# ADR-0008 · I dati arrivano all'agente solo dal server MCP

- **Stato:** accettata · 29 novembre 2026

## Contesto

L'agente deve leggere turni, assenze e persone. Si può fare chiamando funzioni direttamente o passando da un server MCP.

## Decisione

Un servizio separato, `mcp-klokshift`, con 9 tool. L'agente li usa con `MCPAdapter` di LangChain via HTTP, passando il token dell'utente.

## Conseguenze

- Confine di sicurezza chiaro: il modello vede solo quello che i tool espongono.
- Il server si testa da solo, ed è riusabile in futuro da Claude o ChatGPT dei clienti.
- Costo: una chiamata di rete in più, dentro la stessa rete AWS.
