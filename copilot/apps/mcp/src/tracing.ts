import { recordError, tracer } from "@copilot/telemetry";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { SpanStatusCode } from "@opentelemetry/api";

type ToolCallback = (...args: unknown[]) => CallToolResult | Promise<CallToolResult>;

/**
 * Uno span per ogni strumento eseguito (`tools/call <nome>`): tempo, esito e, sotto, le
 * chiamate a Supabase. Si applica una volta, prima di registrare gli strumenti. Niente
 * argomenti né risultati nello span: contengono dati dei dipendenti.
 */
export function traceTools(server: McpServer): McpServer {
  const register = server.registerTool.bind(server) as (name: string, config: unknown, cb: ToolCallback) => unknown;
  (server as { registerTool: unknown }).registerTool = (name: string, config: unknown, cb: ToolCallback) =>
    register(name, config, (...args: unknown[]) =>
      tracer().startActiveSpan(
        `tools/call ${name}`,
        { attributes: { "mcp.method.name": "tools/call", "gen_ai.tool.name": name } },
        async (span) => {
          try {
            const result = await cb(...args);
            span.setAttribute("copilot.tool.ok", result.isError !== true);
            if (result.isError) span.setStatus({ code: SpanStatusCode.ERROR });
            return result;
          } catch (err) {
            span.setAttribute("copilot.tool.ok", false);
            recordError(span, err);
            throw err;
          } finally {
            span.end();
          }
        },
      ),
    );
  return server;
}
