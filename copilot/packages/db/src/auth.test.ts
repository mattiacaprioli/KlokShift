import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { AuthError, extractBearerToken, verifyAccessToken } from "./auth.js";

const ISSUER = "https://test.supabase.co/auth/v1";
const now = () => Math.floor(Date.now() / 1000);

let privateKey: CryptoKey;
let otherKey: CryptoKey;
let jwks: JWTVerifyGetKey;

beforeAll(async () => {
  const pair = await generateKeyPair("ES256");
  privateKey = pair.privateKey;
  otherKey = (await generateKeyPair("ES256")).privateKey;
  const publicJwk = { ...(await exportJWK(pair.publicKey)), kid: "test-key", alg: "ES256" };
  jwks = createLocalJWKSet({ keys: [publicJwk] });
});

function sign(opts: { issuer?: string; exp?: number; key?: CryptoKey } = {}) {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "test-key" })
    .setIssuer(opts.issuer ?? ISSUER)
    .setAudience("authenticated")
    .setSubject("user-1")
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? now() + 3600)
    .sign(opts.key ?? privateKey);
}

describe("extractBearerToken", () => {
  it("prende il token dall'header Authorization", () => {
    expect(extractBearerToken("Bearer abc.def.ghi")).toBe("abc.def.ghi");
  });

  it.each([undefined, "", "abc.def.ghi", "Basic abc"])("rifiuta %j con missing_token", (header) => {
    expect(() => extractBearerToken(header)).toThrow(AuthError);
    try {
      extractBearerToken(header);
    } catch (err) {
      expect((err as AuthError).code).toBe("missing_token");
    }
  });
});

describe("verifyAccessToken", () => {
  it("accetta un token valido e restituisce l'id dell'utente", async () => {
    const token = await sign();
    await expect(verifyAccessToken(token, { jwks, issuer: ISSUER })).resolves.toEqual({ userId: "user-1", token });
  });

  it("rifiuta un token scaduto", async () => {
    const token = await sign({ exp: now() - 60 });
    await expect(verifyAccessToken(token, { jwks, issuer: ISSUER })).rejects.toMatchObject({ code: "invalid_token" });
  });

  it("rifiuta un token di un altro progetto (issuer diverso)", async () => {
    const token = await sign({ issuer: "https://altro.supabase.co/auth/v1" });
    await expect(verifyAccessToken(token, { jwks, issuer: ISSUER })).rejects.toMatchObject({ code: "invalid_token" });
  });

  it("rifiuta un token firmato con un'altra chiave", async () => {
    const token = await sign({ key: otherKey });
    await expect(verifyAccessToken(token, { jwks, issuer: ISSUER })).rejects.toMatchObject({ code: "invalid_token" });
  });
});
