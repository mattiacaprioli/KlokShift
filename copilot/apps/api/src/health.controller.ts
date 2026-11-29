import { Controller, Get } from "@nestjs/common";

export interface HealthStatus {
  status: "ok";
  service: "copilot-api";
}

// In M0 risponde solo il servizio; da M1 controlla anche Redis e il server MCP (503 se manca qualcosa).
@Controller()
export class HealthController {
  @Get("health")
  health(): HealthStatus {
    return { status: "ok", service: "copilot-api" };
  }
}
