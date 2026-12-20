import { Module, type OnApplicationShutdown } from "@nestjs/common";
import { stopTelemetry } from "@copilot/telemetry";
import { createChatModel, loadLlmConfig } from "@copilot/llm";
import { createConversationStore, createProposalStore, createUserClient, prepareWeek, verifyAccessToken } from "@copilot/db";
import { createRemoteJWKSet } from "jose";
import { openKlokshiftTools } from "./agent/mcp-tools.js";
import { streamCopilotReply } from "./agent/stream.js";
import { SupabaseAuthGuard, TOKEN_VERIFIER, type TokenVerifier } from "./auth/supabase-auth.guard.js";
import { CopilotController } from "./copilot/copilot.controller.js";
import {
  CONVERSATION_STORES,
  COPILOT_RUNNER,
  type ConversationStores,
  CopilotService,
  type CopilotRunner,
} from "./copilot/copilot.service.js";
import { HealthController } from "./health.controller.js";
import {
  PROPOSAL_STORES,
  ProposalsController,
  type ProposalStores,
  WEEK_PREPARERS,
  type WeekPreparers,
} from "./proposals/proposals.controller.js";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variabile d'ambiente mancante: ${name}`);
  return value;
}

@Module({
  controllers: [HealthController, CopilotController, ProposalsController],
  providers: [
    SupabaseAuthGuard,
    CopilotService,
    {
      // Storico con il client dell'utente: valgono la sua RLS e le sue RPC.
      provide: CONVERSATION_STORES,
      useFactory: (): ConversationStores => {
        const config = { url: required("SUPABASE_URL"), publishableKey: required("SUPABASE_PUBLISHABLE_KEY") };
        return (token) => createConversationStore(createUserClient(config, token));
      },
    },
    {
      // Bozze dei turni, anche loro con il client dell'utente: decide la sua RLS.
      provide: PROPOSAL_STORES,
      useFactory: (): ProposalStores => {
        const config = { url: required("SUPABASE_URL"), publishableKey: required("SUPABASE_PUBLISHABLE_KEY") };
        return (token) => createProposalStore(createUserClient(config, token));
      },
    },
    {
      // Il pulsante «Prepara con il Copilot»: pianificatore deterministico, client dell'utente.
      provide: WEEK_PREPARERS,
      useFactory: (): WeekPreparers => {
        const config = { url: required("SUPABASE_URL"), publishableKey: required("SUPABASE_PUBLISHABLE_KEY") };
        return (token) => (input) => prepareWeek(createUserClient(config, token), input);
      },
    },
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
export class AppModule implements OnApplicationShutdown {
  /** Le ultime tracce partono prima che il processo si chiuda. */
  async onApplicationShutdown(): Promise<void> {
    await stopTelemetry();
  }
}
