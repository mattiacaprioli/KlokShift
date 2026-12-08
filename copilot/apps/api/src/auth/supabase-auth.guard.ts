import { type CanActivate, type ExecutionContext, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { AuthError, extractBearerToken, type VerifiedUser } from "@copilot/db";
import type { Request } from "express";

// La porta d'ingresso dell'API (come il 401 del server MCP, passo 3 di M1):
// senza un token Supabase valido nessuna rotta protetta viene eseguita.

export const TOKEN_VERIFIER = Symbol("TOKEN_VERIFIER");
export type TokenVerifier = (token: string) => Promise<VerifiedUser>;

export type AuthenticatedRequest = Request & { user: VerifiedUser };

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(@Inject(TOKEN_VERIFIER) private readonly verify: TokenVerifier) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    try {
      request.user = await this.verify(extractBearerToken(request.headers.authorization));
      return true;
    } catch (err) {
      if (err instanceof AuthError) throw new UnauthorizedException({ error: err.code });
      throw err;
    }
  }
}
