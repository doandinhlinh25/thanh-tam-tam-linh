import "dotenv/config";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { registerErrorHandler } from "@saas/http";
import { SERVICE_NAME } from "./configs/service.config";
import { registerHealthRoutes } from "./routes/health.route";
import { notificationError, notificationRouter } from "./routes/notification.route";
import { NotificationRepository } from "./repositories/notification.repository";
import { NotificationConfig, NotificationService } from "./services/notification.service";

async function start() {
  const config: NotificationConfig = {
    enabled: process.env.NOTIFICATIONS_ENABLED === "true", workerEnabled: process.env.NOTIFICATION_WORKER_ENABLED === "true",
    documentDeletedEnabled: process.env.NOTIFICATION_DOCUMENT_DELETED_ENABLED === "true",
    tenantUrl: process.env.TENANT_SERVICE_URL || "", tenantToken: process.env.TENANT_NOTIFICATION_TOKEN || "",
    documentUrl: process.env.DOCUMENT_SERVICE_URL || "", documentToken: process.env.DOCUMENT_NOTIFICATION_TOKEN || "",
    allowedOrigins: (process.env.ALLOWED_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean)
  };
  const port = Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT không hợp lệ");
  if (config.enabled || config.workerEnabled) {
    if (!process.env.MONGODB_URI || config.tenantToken.length < 32 || !config.allowedOrigins.length) throw new Error("Thiếu cấu hình Notification");
    for (const url of [config.tenantUrl, ...(config.workerEnabled ? [config.documentUrl] : [])]) {
      const parsed = new URL(url);
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") throw new Error("URL dịch vụ phải là origin");
    }
    if (config.workerEnabled && config.documentToken.length < 32) throw new Error("Thiếu Document token");
    await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DATABASE || "notification", serverSelectionTimeoutMS: 3000 });
  }
  const repository = new NotificationRepository(mongoose.connection);
  if (config.enabled || config.workerEnabled) await repository.indexes();
  const service = new NotificationService(repository, config);
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: config.allowedOrigins, credentials: true, methods: ["GET", "PATCH", "OPTIONS"], allowedHeaders: ["Content-Type", "X-CSRF-Token"] }));
  app.use(express.json({ limit: "8kb" }));
  registerHealthRoutes(app, SERVICE_NAME);
  app.get("/health/ready", async (_request, response) => {
    try { if (config.enabled || config.workerEnabled) await mongoose.connection.db!.admin().ping(); response.json({ code: "success" }); }
    catch { response.status(503).json({ code: "error" }); }
  });
  app.use(notificationRouter(service));
  app.use(notificationError);
  registerErrorHandler(app);
  let stopped = false;
  let working: Promise<void> | undefined;
  const tick = () => {
    if (stopped || working) return;
    working = (async () => {
      for (const source of ["tenant", "document"] as const) {
        try { await service.drain(source); }
        catch { console.error("NOTIFICATION_DELIVERY_DELAYED", source); }
      }
    })().finally(() => { working = undefined; });
  };
  const timer = config.workerEnabled ? setInterval(tick, 5000) : undefined;
  if (config.workerEnabled) tick();
  const server = app.listen(port, process.env.HOST || "0.0.0.0");
  const shutdown = () => {
    stopped = true;
    if (timer) clearInterval(timer);
    server.close(() => { void Promise.resolve(working).finally(() => mongoose.disconnect()); });
  };
  server.on("error", () => { console.error("NOTIFICATION_START_FAILED"); process.exitCode = 1; shutdown(); });
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
start().catch(async () => { console.error("NOTIFICATION_START_FAILED"); process.exitCode = 1; await mongoose.disconnect(); });
