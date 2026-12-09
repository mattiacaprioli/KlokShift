import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ProposalError, type ApproveResult, type ProposalPage, type ProposalStore, type ProposalView } from "@copilot/db";
import { z } from "zod";
import { type AuthenticatedRequest, SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";

// Le bozze dei turni (ADR-0005): la dashboard le legge e il manager decide.
// Approva e rifiuta il database, con il token di chi chiede: qui si traducono solo
// i suoi "no" in risposte HTTP chiare.

/** Uno store per richiesta, con il token di chi chiede. */
export const PROPOSAL_STORES = Symbol("PROPOSAL_STORES");
export type ProposalStores = (token: string) => ProposalStore;

const STATUSES = ["pending", "approved", "partially_approved", "rejected", "superseded", "expired"] as const;
const listQuery = z.object({
  venueId: z.uuid().optional(),
  // «decided» = lo storico: tutto tranne «da decidere».
  status: z.enum([...STATUSES, "decided"]).optional(),
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});
// Senza indici si approva tutto; con gli indici solo quelle assegnazioni (0-based, come nella bozza).
const approveBody = z.object({ indexes: z.array(z.number().int().min(0)).min(1).max(500).optional() }).strict();
const rejectBody = z.object({ note: z.string().trim().max(500).optional() }).strict();

function parseId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new BadRequestException({ error: "invalid_request" });
  return id;
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value ?? {});
  if (!parsed.success) throw new BadRequestException({ error: "invalid_request" });
  return parsed.data;
}

/**
 * I "no" del database:
 * - 403 non puoi (sede non gestita, bozza non tua, azienda in sola lettura);
 * - 409 la bozza non si può più decidere così (già decisa, conflitti con le regole);
 * - 400 indici fuori dalla bozza.
 */
async function translated<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (!(err instanceof ProposalError)) throw err;
    switch (err.code) {
      case "not_allowed":
      case "workspace_read_only":
        throw new ForbiddenException({ error: err.code });
      case "proposal_not_pending":
        throw new ConflictException({ error: err.code });
      case "proposal_conflicts":
        throw new ConflictException({ error: err.code, conflicts: err.conflicts });
      case "proposal_invalid":
        throw new BadRequestException({ error: err.code });
    }
  }
}

@Controller("copilot/proposals")
@UseGuards(SupabaseAuthGuard)
export class ProposalsController {
  constructor(@Inject(PROPOSAL_STORES) private readonly stores: ProposalStores) {}

  /** Le bozze dalla più nuova, a pagine: senza sede, tutte quelle che puoi vedere. */
  @Get()
  async list(@Query() query: unknown, @Req() req: AuthenticatedRequest): Promise<ProposalPage> {
    return translated(this.stores(req.user.token).list(parse(listQuery, query)));
  }

  @Get(":id")
  async get(@Param("id") id: string, @Req() req: AuthenticatedRequest): Promise<ProposalView> {
    const proposal = await translated(this.stores(req.user.token).get(parseId(id)));
    if (!proposal) throw new NotFoundException({ error: "not_found" });
    return proposal;
  }

  @Post(":id/approve")
  @HttpCode(200)
  async approve(@Param("id") id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest): Promise<ApproveResult> {
    const { indexes } = parse(approveBody, body);
    const result = await translated(this.stores(req.user.token).approve(parseId(id), indexes));
    // La settimana è già iniziata: il database l'ha segnata scaduta, niente è stato scritto.
    if (result.status === "expired") throw new ConflictException({ error: "proposal_expired" });
    return result;
  }

  @Post(":id/reject")
  @HttpCode(200)
  async reject(@Param("id") id: string, @Body() body: unknown, @Req() req: AuthenticatedRequest): Promise<{ status: "rejected" }> {
    const { note } = parse(rejectBody, body);
    await translated(this.stores(req.user.token).reject(parseId(id), note || undefined));
    return { status: "rejected" };
  }
}
