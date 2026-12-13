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
import { fakeConversationStore } from "../testing/fake-conversation-store.js";
import { CopilotController } from "./copilot.controller.js";
import { CONVERSATION_STORES, COPILOT_RUNNER, CopilotService, type CopilotRunner } from "./copilot.service.js";

const ISSUER = "https://test.supabase.co/auth/v1";
const VENUE = "22222222-2222-4222-8222-222222222222";
const FORBIDDEN_VENUE = "00000000-0000-4000-8000-00000000dead";
const UNKNOWN = "33333333-3333-4333-8333-333333333333";

let app: INestApplication;
let token: string;
const { store, messages } = fakeConversationStore();
const storeTokens: string[] = [];
const inputs: CopilotInput[] = [];
const reply = (conversationId: string): SseEvent[] => [
  { type: "meta", conversationId, messageId: "m-1" },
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
    yield* reply(input.conversationId);
  };

  const moduleRef = await Test.createTestingModule({
    controllers: [CopilotController],
    providers: [
      SupabaseAuthGuard,
      CopilotService,
      { provide: TOKEN_VERIFIER, useValue: verifier },
      { provide: COPILOT_RUNNER, useValue: runner },
      { provide: CONVERSATION_STORES, useValue: (t: string) => (storeTokens.push(t), store) },
    ],
  }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});

afterAll(async () => {
  await app.close();
});

const api = () => request(app.getHttpServer());
const auth = () => ({ Authorization: `Bearer ${token}` });

describe("API del Copilot", () => {
  it("senza token risponde 401", async () => {
    expect((await api().post("/copilot/conversations").send({ venueId: VENUE })).status).toBe(401);
    expect((await api().get(`/copilot/conversations/${UNKNOWN}`)).status).toBe(401);
  });

  it("apre una conversazione e la legge, con il token dell'utente", async () => {
    const created = await api().post("/copilot/conversations").set(auth()).send({ venueId: VENUE });
    expect(created.status).toBe(201);

    const read = await api().get(`/copilot/conversations/${created.body.id}`).set(auth());
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ id: created.body.id, venueId: VENUE, messages: [] });
    expect(storeTokens.every((t) => t === token)).toBe(true);
  });

  it("lo storico elenca le conversazioni dall'ultima usata", async () => {
    const first = await api().post("/copilot/conversations").set(auth()).send({ venueId: VENUE });
    const second = await api().post("/copilot/conversations").set(auth()).send({ venueId: VENUE });
    const res = await api().get("/copilot/conversations").set(auth());
    expect(res.status).toBe(200);
    const ids = res.body.conversations.map((c: { id: string }) => c.id);
    expect(ids.indexOf(second.body.id)).toBeLessThan(ids.indexOf(first.body.id));
    expect((await api().get("/copilot/conversations")).status).toBe(401);
  });

  it("su una sede non gestita risponde 403 con il motivo", async () => {
    const res = await api().post("/copilot/conversations").set(auth()).send({ venueId: FORBIDDEN_VENUE });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: "not_allowed" });
  });

  it("input sbagliati: 400", async () => {
    expect((await api().post("/copilot/conversations").set(auth()).send({ venueId: "centro" })).status).toBe(400);
    expect((await api().get("/copilot/conversations/non-un-uuid").set(auth())).status).toBe(400);
  });

  it("elimina una conversazione: 204, poi non c'è più (404)", async () => {
    const { body } = await api().post("/copilot/conversations").set(auth()).send({ venueId: VENUE });
    expect((await api().delete(`/copilot/conversations/${body.id}`).set(auth())).status).toBe(204);
    expect((await api().get(`/copilot/conversations/${body.id}`).set(auth())).status).toBe(404);
    expect((await api().delete(`/copilot/conversations/${body.id}`).set(auth())).status).toBe(404);
    expect((await api().delete("/copilot/conversations/non-un-uuid").set(auth())).status).toBe(400);
  });

  it("una conversazione che non vedi: 404", async () => {
    expect((await api().get(`/copilot/conversations/${UNKNOWN}`).set(auth())).status).toBe(404);
    const res = await api().post(`/copilot/conversations/${UNKNOWN}/messages`).set(auth()).send({ text: "ciao" });
    expect(res.status).toBe(404);
  });

  it("il messaggio risponde in SSE e domanda e risposta finiscono nello storico", async () => {
    const { body } = await api().post("/copilot/conversations").set(auth()).send({ venueId: VENUE });
    const url = `/copilot/conversations/${body.id}/messages`;

    expect((await api().post(url).set(auth()).send({ text: "   " })).status).toBe(400);

    const res = await api().post(url).set(auth()).send({ text: "Quali sedi gestisco?" });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    expect(res.text).toBe(reply(body.id).map(encodeSseEvent).join(""));
    expect(inputs.at(-1)).toMatchObject({ conversationId: body.id, venueId: VENUE, text: "Quali sedi gestisco?", token });

    const saved = messages.filter((m) => m.conversationId === body.id).map((m) => [m.role, m.content]);
    expect(saved).toEqual([
      ["user", "Quali sedi gestisco?"],
      ["assistant", "Gestisci la sede Centro."],
    ]);
  });
});
