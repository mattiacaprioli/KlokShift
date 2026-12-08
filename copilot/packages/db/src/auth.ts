import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";

// Chi sta chiamando? Ogni richiesta al Copilot porta il token Supabase dell'utente.
// Lo verifichiamo con le chiavi pubbliche del progetto (JWKS, ADR-0002): la firma la
// può creare solo Supabase, quindi un token valido dice con certezza chi è l'utente.

export type AuthErrorCode = "missing_token" | "invalid_token";

export class AuthError extends Error {
  constructor(public readonly code: AuthErrorCode) {
    super(code);
    this.name = "AuthError";
  }
}

export interface VerifiedUser {
  userId: string;
  // Il token resta con l'utente: lo useremo per leggere i dati con la RLS (passo successivo).
  token: string;
}

/** Prende il token da `Authorization: Bearer <token>`; qualsiasi altra forma è "token mancante". */
export function extractBearerToken(header: string | undefined): string {
  const token = header?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) throw new AuthError("missing_token");
  return token;
}

/**
 * Valido solo se: firma giusta (chiavi JWKS del progetto), non scaduto,
 * emesso dal nostro progetto (`issuer`) e per un utente loggato (`audience`).
 */
export async function verifyAccessToken(
  token: string,
  opts: { jwks: JWTVerifyGetKey; issuer: string },
): Promise<VerifiedUser> {
  try {
    const { payload } = await jwtVerify(token, opts.jwks, {
      issuer: opts.issuer,
      audience: "authenticated",
    });
    if (!payload.sub) throw new AuthError("invalid_token");
    return { userId: payload.sub, token };
  } catch (err) {
    // Tutti i motivi (firma, scadenza, issuer…) diventano lo stesso errore verso fuori:
    // a chi chiama non diciamo cosa non va nel token.
    if (err instanceof AuthError) throw err;
    if (err instanceof errors.JOSEError) throw new AuthError("invalid_token");
    throw err;
  }
}
