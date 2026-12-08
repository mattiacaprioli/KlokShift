import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withKlokshiftTools } from "./mcp-tools.js";

// Un piccolo server MCP vero: registra quale token riceve e offre un tool "ping".
let httpServer: Server;
let url: string;
const tokensSeen: (string | undefined)[] = [];

beforeAll(async () => {
  httpServer = createServer(async (req, res) => {
    tokensSeen.push(req.headers.authorization);
    const server = new McpServer({ name: "klokshift-test", version: "1.0.0" });
    server.registerTool("ping", { description: "Risponde pong", inputSchema: {} }, () => ({
      content: [{ type: "text", text: "pong" }],
    }));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => void transport.close());
    await server.connect(transport);
    await transport.handleRequest(req, res);
  });
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}/mcp`;
});

afterAll(() => new Promise<void>((resolve) => httpServer.close(() => resolve())));

describe("withKlokshiftTools", () => {
  it("si collega con il token dell'utente e i tool hanno il prefisso klokshift_", async () => {
    const result = await withKlokshiftTools({ url, token: "token-di-anna" }, async (tools) => {
      expect(tools.map((t) => t.name)).toEqual(["klokshift_ping"]);
      return tools[0]!.invoke({});
    });

    expect(String(result)).toContain("pong");
    expect(tokensSeen.length).toBeGreaterThan(0);
    expect(tokensSeen.every((t) => t === "Bearer token-di-anna")).toBe(true);
  });

  it("se il server MCP non risponde, fallisce invece di continuare senza dati", async () => {
    await expect(withKlokshiftTools({ url: "http://localhost:1/mcp", token: "t" }, async () => "mai")).rejects.toThrow();
  });
});
