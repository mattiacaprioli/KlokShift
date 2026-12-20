import { Controller, Get } from "@nestjs/common";

export interface HealthStatus {
  status: "ok";
  service: "copilot-api";
}

// Risponde solo il servizio. Il controllo del server MCP (503 se non risponde) arriva con il rilascio (M6).
@Controller()
export class HealthController {
  @Get("health")
  health(): HealthStatus {
    return { status: "ok", service: "copilot-api" };
  }
}
