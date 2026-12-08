import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { verifyAccessToken, type VerifiedUser } from "@copilot/db";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpHttpServer } from "./http.js";

const ISSUER = "https://test.supabase.co/auth/v1";

let httpServer: Server;
let baseUrl: string;
let privateKey: CryptoKey;
const usersSeen: VerifiedUser[] = [];

function sign(sub: string) {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "test-key" })
    .setIssuer(ISSUER)
    .setAudience("authenticated")
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

beforeAll(async () => {
  const pair = await generateKeyPair("ES256");
  privateKey = pair.privateKey;
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: "test-key", alg: "ES256" }] });

  // Il server vero, con le dipendenze "iniettate": chiavi di test e un server MCP senza database.
  httpServer = createMcpHttpServer({
    verify: (token) => verifyAccessToken(token, { jwks, issuer: ISSUER }),
    buildServer: (user) => {
      usersSeen.push(user);
      return new McpServer({ name: "klokshift", version: "test" });
    },
  });
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  baseUrl = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => httpServer.close(() => resolve())));

describe("server MCP via HTTP", () => {
  it("/health risponde senza token", async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
  });

  it("/mcp senza token risponde 401", async () => {
    const res = await fetch(`${baseUrl}/mcp`, { method: "POST" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "missing_token" });
  });

  it("/mcp con un token falso risponde 401", async () => {
    const res = await fetch(`${baseUrl}/mcp`, { method: "POST", headers: { Authorization: "Bearer non.un.token" } });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid_token" });
  });

  it("con un token valido un client MCP si collega, e il server sa chi è l'utente", async () => {
    const token = await sign("user-anna");
    const client = new Client({ name: "test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });

    await client.connect(transport);

    expect(client.getServerVersion()?.name).toBe("klokshift");
    expect(usersSeen.at(-1)?.userId).toBe("user-anna");
    await client.close();
  });
});
