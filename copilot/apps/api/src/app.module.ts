import { Module } from "@nestjs/common";
import { createChatModel, loadLlmConfig } from "@copilot/llm";
import { verifyAccessToken } from "@copilot/db";
import { createRemoteJWKSet } from "jose";
import { openKlokshiftTools } from "./agent/mcp-tools.js";
import { streamCopilotReply } from "./agent/stream.js";
import { SupabaseAuthGuard, TOKEN_VERIFIER, type TokenVerifier } from "./auth/supabase-auth.guard.js";
import { COPILOT_RUNNER, CopilotController, type CopilotRunner } from "./copilot/copilot.controller.js";
import { HealthController } from "./health.controller.js";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variabile d'ambiente mancante: ${name}`);
  return value;
}

@Module({
  controllers: [HealthController, CopilotController],
  providers: [
    SupabaseAuthGuard,
    {
      // Token verificato con le chiavi pubbliche del progetto Supabase (ADR-0002).
      provide: TOKEN_VERIFIER,
      useFactory: (): TokenVerifier => {
        const issuer = `${required("SUPABASE_URL")}/auth/v1`;
        const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
        return (token) => verifyAccessToken(token, { jwks, issuer });
      },
    },
    {
      // Chi risponde: modello dal .env (ADR-0006), tool dal server MCP con il token dell'utente.
      provide: COPILOT_RUNNER,
      useFactory: (): CopilotRunner => {
        const model = createChatModel(loadLlmConfig());
        const mcpUrl = process.env.MCP_URL ?? "http://localhost:3101/mcp";
        return (input) => streamCopilotReply(input, { model, openTools: (token) => openKlokshiftTools({ url: mcpUrl, token }) });
      },
    },
  ],
})
export class AppModule {}
