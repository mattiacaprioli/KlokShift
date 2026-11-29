import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";

const port = Number(process.env.PORT ?? 3100);
// La dashboard sta su un'altra origine: solo quella può chiamare le API.
const dashboardOrigin = process.env.DASHBOARD_ORIGIN ?? "http://localhost:5173";

const app = await NestFactory.create(AppModule);
app.enableCors({ origin: dashboardOrigin });
app.enableShutdownHooks();
await app.listen(port);
console.log(`copilot-api su http://localhost:${port}`);
