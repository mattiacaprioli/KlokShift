import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { encodeSseEvent } from "@copilot/contracts";
import { ConversationError } from "@copilot/db";
import type { Response } from "express";
import { z } from "zod";
import { type AuthenticatedRequest, SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { CopilotService } from "./copilot.service.js";

const createBody = z.object({ venueId: z.uuid() });
const messageBody = z.object({ text: z.string().trim().min(1).max(2000) });

function parseId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new BadRequestException({ error: "invalid_request" });
  return id;
}

/** Il database ha detto no → 403 con il motivo (not_allowed, workspace_read_only). */
async function orForbidden<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (err instanceof ConversationError) throw new ForbiddenException({ error: err.code });
    throw err;
  }
}

@Controller("copilot")
@UseGuards(SupabaseAuthGuard)
export class CopilotController {
  constructor(private readonly copilot: CopilotService) {}

  @Post("conversations")
  async create(@Body() body: unknown, @Req() req: AuthenticatedRequest): Promise<{ id: string }> {
    const parsed = createBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ error: "invalid_request" });
    return { id: await orForbidden(this.copilot.create(req.user.token, parsed.data.venueId)) };
  }

  @Get("conversations")
  async list(@Req() req: AuthenticatedRequest) {
    return { conversations: await this.copilot.list(req.user.token) };
  }

  @Get("conversations/:id")
  async transcript(@Param("id") id: string, @Req() req: AuthenticatedRequest) {
    const conversation = await this.copilot.transcript(req.user.token, parseId(id));
    if (!conversation) throw new NotFoundException({ error: "not_found" });
    return conversation;
  }

  /** Il manager elimina una sua conversazione, con domande e risposte. */
  @Delete("conversations/:id")
  @HttpCode(204)
  async remove(@Param("id") id: string, @Req() req: AuthenticatedRequest): Promise<void> {
    try {
      await this.copilot.remove(req.user.token, parseId(id));
    } catch (err) {
      if (err instanceof ConversationError && err.code === "not_found") throw new NotFoundException({ error: "not_found" });
      throw err;
    }
  }

  @Post("conversations/:id/messages")
  async message(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const conversationId = parseId(id);
    const parsed = messageBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ error: "invalid_request" });

    // Se il manager chiude la chat, fermiamo anche il modello (e smettiamo di pagare token).
    const abort = new AbortController();
    res.on("close", () => abort.abort());

    // Prima dello stream: qui si può ancora rispondere 404 o 403 con un normale JSON.
    const events = await orForbidden(
      this.copilot.reply({ token: req.user.token, conversationId, text: parsed.data.text, signal: abort.signal }),
    );
    if (!events) throw new NotFoundException({ error: "not_found" });

    // Da qui la risposta è uno stream SSE: gli header partono subito, gli eventi uno alla volta.
    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // dietro un proxy (es. nginx) niente buffer
    });
    res.flushHeaders();

    for await (const event of events) {
      if (abort.signal.aborted) break;
      res.write(encodeSseEvent(event));
    }
    res.end();
  }
}
