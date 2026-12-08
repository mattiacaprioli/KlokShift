import { createUserClient, verifyAccessToken } from "@copilot/db";
import { createRemoteJWKSet } from "jose";
import { loadConfig } from "./config.js";
import { createMcpHttpServer } from "./http.js";
import { buildServer } from "./server.js";

const config = loadConfig();
const issuer = `${config.supabaseUrl}/auth/v1`;
const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
const supabaseConfig = { url: config.supabaseUrl, publishableKey: config.supabasePublishableKey };

const httpServer = createMcpHttpServer({
  verify: (token) => verifyAccessToken(token, { jwks, issuer }),
  buildServer: (user) => buildServer(user, createUserClient(supabaseConfig, user.token)),
});

httpServer.listen(config.port, () => console.log(`copilot-mcp su http://localhost:${config.port}/mcp`));
