import "reflect-metadata";
import { encodeSseEvent, type SseEvent } from "@copilot/contracts";
import { verifyAccessToken } from "@copilot/db";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CopilotInput } from "../agent/stream.js";
import { SupabaseAuthGuard, TOKEN_VERIFIER, type TokenVerifier } from "../auth/supabase-auth.guard.js";
import { COPILOT_RUNNER, CopilotController, type CopilotRunner } from "./copilot.controller.js";

const ISSUER = "https://test.supabase.co/auth/v1";
const CONVERSATION = "11111111-1111-4111-8111-111111111111";

let app: INestApplication;
let token: string;
const inputs: CopilotInput[] = [];
const reply: SseEvent[] = [
  { type: "meta", conversationId: CONVERSATION, messageId: "m-1" },
  { type: "token", text: "Gestisci la sede Centro." },
  { type: "done" },
];

beforeAll(async () => {
  const pair = await generateKeyPair("ES256");
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: "k", alg: "ES256" }] });
  token = await new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "k" })
    .setIssuer(ISSUER)
    .setAudience("authenticated")
    .setSubject("user-anna")
    .setExpirationTime("1h")
    .sign(pair.privateKey);

  const verifier: TokenVerifier = (t) => verifyAccessToken(t, { jwks, issuer: ISSUER });
  // Un "Copilot" finto: registra cosa riceve e risponde sempre con gli stessi eventi.
  const runner: CopilotRunner = async function* (input) {
    inputs.push(input);
    yield* reply;
  };

  const moduleRef = await Test.createTestingModule({
    controllers: [CopilotController],
    providers: [SupabaseAuthGuard, { provide: TOKEN_VERIFIER, useValue: verifier }, { provide: COPILOT_RUNNER, useValue: runner }],
  }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});

afterAll(async () => {
  await app.close();
});

const url = `/copilot/conversations/${CONVERSATION}/messages`;

describe("POST /copilot/conversations/:id/messages", () => {
  it("senza token risponde 401", async () => {
    const res = await request(app.getHttpServer()).post(url).send({ text: "ciao" });
    expect(res.status).toBe(401);
  });

  it("con un messaggio vuoto risponde 400", async () => {
    const res = await request(app.getHttpServer()).post(url).set("Authorization", `Bearer ${token}`).send({ text: "   " });
    expect(res.status).toBe(400);
  });

  it("risponde in streaming SSE, e passa al Copilot il token dell'utente", async () => {
    const res = await request(app.getHttpServer()).post(url).set("Authorization", `Bearer ${token}`).send({ text: "Quali sedi gestisco?" });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    expect(res.text).toBe(reply.map(encodeSseEvent).join(""));
    expect(inputs.at(-1)).toMatchObject({ conversationId: CONVERSATION, text: "Quali sedi gestisco?", token });
  });
});
