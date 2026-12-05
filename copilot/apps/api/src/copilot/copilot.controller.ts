import { Body, Controller, Inject, Param, Post, Req, Res, UseGuards } from "@nestjs/common";
import { encodeSseEvent, type SseEvent } from "@copilot/contracts";
import type { Response } from "express";
import { z } from "zod";
import type { CopilotInput } from "../agent/stream.js";
import { type AuthenticatedRequest, SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";

export const COPILOT_RUNNER = Symbol("COPILOT_RUNNER");
export type CopilotRunner = (input: CopilotInput) => AsyncIterable<SseEvent>;

const messageBody = z.object({ text: z.string().trim().min(1).max(2000) });

@Controller("copilot")
@UseGuards(SupabaseAuthGuard)
export class CopilotController {
  constructor(@Inject(COPILOT_RUNNER) private readonly runner: CopilotRunner) {}

  @Post("conversations/:id/messages")
  async message(
    @Param("id") conversationId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const parsed = messageBody.safeParse(body);
    if (!z.uuid().safeParse(conversationId).success || !parsed.success) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }

    // Da qui la risposta è uno stream SSE: gli header partono subito, gli eventi uno alla volta.
    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // dietro un proxy (es. nginx) niente buffer
    });
    res.flushHeaders();

    // Se il manager chiude la chat, fermiamo anche il modello (e smettiamo di pagare token).
    const abort = new AbortController();
    res.on("close", () => abort.abort());

    for await (const event of this.runner({ conversationId, text: parsed.data.text, token: req.user.token, signal: abort.signal })) {
      if (abort.signal.aborted) break;
      res.write(encodeSseEvent(event));
    }
    res.end();
  }
}
