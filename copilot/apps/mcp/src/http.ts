import { AuthError, extractBearerToken, type VerifiedUser } from "@copilot/db";
import { recordError, tracer } from "@copilot/telemetry";
import { context, propagation, SpanKind, trace } from "@opentelemetry/api";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export interface McpHttpDeps {
  verify(token: string): Promise<VerifiedUser>;
  buildServer(user: VerifiedUser): McpServer;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res
    .writeHead(status, { "Content-Type": "application/json" })
    .end(JSON.stringify(body));
}

export function createMcpHttpServer(deps: McpHttpDeps): Server {
  return createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path === "/health")
      return sendJson(res, 200, { status: "ok", service: "copilot-mcp" });
    if (path !== "/mcp") return sendJson(res, 404, { error: "not_found" });

    // La traccia continua quella del Copilot: l'intestazione traceparent arriva con la richiesta.
    const parent = propagation.extract(context.active(), req.headers);
    const span = tracer().startSpan(
      "POST /mcp",
      { kind: SpanKind.SERVER, attributes: { "http.request.method": req.method ?? "", "url.path": path } },
      parent,
    );
    res.on("close", () => {
      span.setAttribute("http.response.status_code", res.statusCode);
      span.end();
    });
    await context.with(trace.setSpan(parent, span), () => handle(req, res, deps, (err) => recordError(span, err)));
  });
}

async function handle(req: IncomingMessage, res: ServerResponse, deps: McpHttpDeps, onError: (err: unknown) => void): Promise<void> {
  try {
    let user: VerifiedUser;
    try {
      user = await deps.verify(extractBearerToken(req.headers.authorization));
    } catch (err) {
      if (!(err instanceof AuthError)) throw err;
      res.setHeader("WWW-Authenticate", "Bearer");
      return sendJson(res, 401, { error: err.code });
    }

    const server = deps.buildServer(user);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch (err) {
    console.error(err);
    onError(err);
    if (!res.headersSent) sendJson(res, 500, { error: "internal_error" });
  }
}
