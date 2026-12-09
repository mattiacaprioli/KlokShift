import "reflect-metadata";
import { ProposalError, type ApproveResult, type ProposalStore, type ProposalView, verifyAccessToken } from "@copilot/db";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SupabaseAuthGuard, TOKEN_VERIFIER, type TokenVerifier } from "../auth/supabase-auth.guard.js";
import { PROPOSAL_STORES, ProposalsController } from "./proposals.controller.js";

const ISSUER = "https://test.supabase.co/auth/v1";
const VENUE = "22222222-2222-4222-8222-222222222222";
const PENDING = "44444444-4444-4444-8444-444444444444";
const DECIDED = "55555555-5555-4555-8555-555555555555";
const CONFLICTING = "66666666-6666-4666-8666-666666666666";
const STARTED = "77777777-7777-4777-8777-777777777777";
const NOT_MINE = "88888888-8888-4888-8888-888888888888";

const VIEW: ProposalView = {
  id: PENDING,
  venueId: VENUE,
  weekStart: "2026-12-14",
  version: 1,
  status: "pending",
  source: "chat",
  createdAt: "2026-12-09T10:00:00Z",
  decidedAt: null,
  covered: 1,
  uncoveredPositions: 0,
  warnings: 0,
  conversationId: null,
  decisionNote: null,
  assignments: [],
  uncovered: [],
};
const CONFLICTS = [{ rule: "R3", message: "Emma Rossi è assente in quella data.", shiftId: "s-1", venueMemberId: "vm-emma" }];

/** Uno store finto che risponde come il database, bozza per bozza. */
const calls: { method: string; args: unknown[]; token: string }[] = [];
function fakeStore(token: string): ProposalStore {
  const log = (method: string, ...args: unknown[]) => calls.push({ method, args, token });
  const decide = (id: string) => {
    if (id === NOT_MINE) throw new ProposalError("not_allowed");
    if (id === DECIDED) throw new ProposalError("proposal_not_pending");
    if (id === CONFLICTING) throw new ProposalError("proposal_conflicts", CONFLICTS);
  };
  return {
    async list(options) {
      log("list", options);
      if (options?.cursor === "rotto") throw new ProposalError("proposal_invalid");
      return { proposals: [VIEW], nextCursor: "c2" };
    },
    async get(id) {
      log("get", id);
      return id === PENDING ? VIEW : null;
    },
    async approve(id, indexes): Promise<ApproveResult> {
      log("approve", id, indexes);
      decide(id);
      if (id === STARTED) return { status: "expired", applied: [] };
      if (indexes?.includes(9)) throw new ProposalError("proposal_invalid");
      return { status: indexes ? "partially_approved" : "approved", applied: [] };
    },
    async reject(id, note) {
      log("reject", id, note);
      decide(id);
    },
  };
}

let app: INestApplication;
let token: string;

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

  const moduleRef = await Test.createTestingModule({
    controllers: [ProposalsController],
    providers: [
      SupabaseAuthGuard,
      { provide: TOKEN_VERIFIER, useValue: verifier },
      { provide: PROPOSAL_STORES, useValue: fakeStore },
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

describe("API delle bozze", () => {
  it("senza token risponde 401", async () => {
    expect((await api().get(`/copilot/proposals?venueId=${VENUE}`)).status).toBe(401);
    expect((await api().post(`/copilot/proposals/${PENDING}/approve`).send({})).status).toBe(401);
  });

  it("elenca le bozze a pagine, con filtri e il token dell'utente", async () => {
    const res = await api()
      .get(`/copilot/proposals?venueId=${VENUE}&status=decided&weekStart=2026-12-14&cursor=c1&limit=10`)
      .set(auth());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ proposals: [{ id: PENDING }], nextCursor: "c2" });
    expect(calls.at(-1)).toEqual({
      method: "list",
      args: [{ venueId: VENUE, status: "decided", weekStart: "2026-12-14", cursor: "c1", limit: 10 }],
      token,
    });

    // Senza sede: tutte quelle che l'utente può vedere.
    expect((await api().get("/copilot/proposals?status=pending").set(auth())).status).toBe(200);
    expect(calls.at(-1)?.args).toEqual([{ status: "pending" }]);
  });

  it("legge una bozza; se non la vedi è 404", async () => {
    expect((await api().get(`/copilot/proposals/${PENDING}`).set(auth())).body).toMatchObject({ id: PENDING });
    expect((await api().get(`/copilot/proposals/${NOT_MINE}`).set(auth())).status).toBe(404);
  });

  it("approva tutto, o solo alcune assegnazioni", async () => {
    const all = await api().post(`/copilot/proposals/${PENDING}/approve`).set(auth()).send({});
    expect(all.status).toBe(200);
    expect(all.body).toEqual({ status: "approved", applied: [] });

    const some = await api().post(`/copilot/proposals/${PENDING}/approve`).set(auth()).send({ indexes: [0, 2] });
    expect(some.body.status).toBe("partially_approved");
    expect(calls.at(-1)?.args).toEqual([PENDING, [0, 2]]);
  });

  it("i conflitti tornano con il 409 e l'elenco, così la dashboard li mostra", async () => {
    const res = await api().post(`/copilot/proposals/${CONFLICTING}/approve`).set(auth()).send({});
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "proposal_conflicts", conflicts: CONFLICTS });
  });

  it("bozza già decisa o settimana già iniziata: 409 con il motivo", async () => {
    const decided = await api().post(`/copilot/proposals/${DECIDED}/reject`).set(auth()).send({});
    expect(decided.status).toBe(409);
    expect(decided.body).toEqual({ error: "proposal_not_pending" });

    const started = await api().post(`/copilot/proposals/${STARTED}/approve`).set(auth()).send({});
    expect(started.status).toBe(409);
    expect(started.body).toEqual({ error: "proposal_expired" });
  });

  it("una bozza di un'altra sede: 403", async () => {
    const res = await api().post(`/copilot/proposals/${NOT_MINE}/approve`).set(auth()).send({});
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "not_allowed" });
  });

  it("rifiuta con la nota (spazi tolti, vuota = nessuna nota)", async () => {
    const res = await api().post(`/copilot/proposals/${PENDING}/reject`).set(auth()).send({ note: "  Troppi avvisi " });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "rejected" });
    expect(calls.at(-1)?.args).toEqual([PENDING, "Troppi avvisi"]);

    await api().post(`/copilot/proposals/${PENDING}/reject`).set(auth()).send({ note: "   " });
    expect(calls.at(-1)?.args).toEqual([PENDING, undefined]);
  });

  it("input sbagliati: 400", async () => {
    const bad = [
      api().get("/copilot/proposals?venueId=centro").set(auth()),
      api().get("/copilot/proposals?limit=500").set(auth()),
      api().get("/copilot/proposals?cursor=rotto").set(auth()),
      api().get(`/copilot/proposals?venueId=${VENUE}&status=boh`).set(auth()),
      api().get("/copilot/proposals/non-un-uuid").set(auth()),
      api().post(`/copilot/proposals/${PENDING}/approve`).set(auth()).send({ indexes: [] }),
      api().post(`/copilot/proposals/${PENDING}/approve`).set(auth()).send({ indexes: [-1] }),
      api().post(`/copilot/proposals/${PENDING}/approve`).set(auth()).send({ indexes: [9] }),
      api().post(`/copilot/proposals/${PENDING}/approve`).set(auth()).send({ all: true }),
      api().post(`/copilot/proposals/${PENDING}/reject`).set(auth()).send({ note: "x".repeat(501) }),
    ];
    expect((await Promise.all(bad)).map((r) => r.status)).toEqual([400, 400, 400, 400, 400, 400, 400, 400, 400, 400]);
  });
});
