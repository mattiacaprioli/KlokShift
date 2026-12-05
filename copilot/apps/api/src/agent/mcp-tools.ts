import type { StructuredToolInterface } from "@langchain/core/tools";
import { MCPAdapter } from "@langchain/mcp-adapters";

// I tool del Copilot arrivano dal server MCP di KlokShift (ADR-0008), con il token
// dell'utente: il server li esegue con i SUOI permessi. Una connessione per richiesta,
// chiusa sempre alla fine.

export const TOOL_TIMEOUT_MS = 10_000; // specifica: 10 secondi per tool

export interface McpConnection {
  url: string;
  token: string;
  timeoutMs?: number;
}

export interface KlokshiftTools {
  tools: StructuredToolInterface[];
  close(): Promise<void>;
}

/** Apre la connessione e carica i tool: chi la apre deve chiuderla (close). */
export async function openKlokshiftTools(connection: McpConnection): Promise<KlokshiftTools> {
  const adapter = new MCPAdapter({
    servers: {
      klokshift: {
        url: connection.url,
        headers: { Authorization: `Bearer ${connection.token}` },
        defaultToolTimeout: connection.timeoutMs ?? TOOL_TIMEOUT_MS,
      },
    },
    // Senza il server MCP il Copilot non ha dati: meglio un errore chiaro che risposte inventate.
    onConnectionError: "throw",
  });
  try {
    return { tools: await adapter.listTools(), close: () => adapter.close() };
  } catch (err) {
    await adapter.close();
    throw err;
  }
}

/** Come openKlokshiftTools, ma chiude da sola alla fine di `run`. */
export async function withKlokshiftTools<T>(
  connection: McpConnection,
  run: (tools: StructuredToolInterface[]) => Promise<T>,
): Promise<T> {
  const session = await openKlokshiftTools(connection);
  try {
    return await run(session.tools);
  } finally {
    await session.close();
  }
}
