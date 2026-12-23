import { registerHealthRoutes } from "./routes/health.route";
import { SERVICE_NAME } from "./configs/service.config";
import express, { Request, Response, NextFunction } from "express";
import dotenv from "dotenv";
import cors from "cors";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";
import { connectDB } from "./config/database";
import adminRoutes from "./routes/admin/index.route";
import internalRoutes from "./routes/internal.route";
import reportingRoutes from "./routes/reporting.route";
import { createActivityRouter } from "./routes/activity.route";
import storageRoutes from "./routes/storage.route";
import actorDelegationRoutes from "./routes/internal/actor-delegation.route";
import { ACTOR_DELEGATION } from "./configs/actor-delegation.config";
import { delegationErrorResponse } from "./helpers/actor-delegation.helper";
import { errorResponse } from "./helpers/error.helper";
import { createPublicTenantCourseRouter } from "./routes/public-tenant-course.route";
import { publicTenantCourseController } from "./controllers/public-tenant-course.controller";

if (process.env.NODE_ENV !== "test") dotenv.config();

const app = express();
const port = Number(process.env.PORT || 4002);
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Cấu hình CORS, JSON và cookie.
app.disable("x-powered-by");
app.use(createPublicTenantCourseRouter(publicTenantCourseController(), allowedOrigins));
app.use(createActivityRouter(allowedOrigins));
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token"]
  })
);
app.use(express.json({ limit: "32kb" }));
app.use(cookieParser());
app.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

// Thiết lập đường dẫn.
app.use("/admin", adminRoutes);
// Gateway-facing management namespace. It deliberately reuses the same
// session, Origin and CSRF middleware as the legacy admin routes; this is only
// a stable public prefix, not a second authorization implementation.
app.use("/api/v1/admin", adminRoutes);
app.use("/internal", actorDelegationRoutes);
app.use("/internal", internalRoutes);
app.use(reportingRoutes);
app.use(storageRoutes);
registerHealthRoutes(app, SERVICE_NAME);
app.get("/health/live", (_req, res) => res.json({ code: "success", service: SERVICE_NAME }));
app.get("/health/ready", async (_req, res) => {
  try {
    await mongoose.connection.db!.admin().ping();
    const auth = await fetch(new URL("/health/ready", process.env.AUTH_SERVICE_URL), {
      signal: AbortSignal.timeout(3000)
    });
    if (!auth.ok) throw new Error();
    res.json({ code: "success", message: "Sẵn sàng!" });
  } catch {
    res.status(503).json({ code: "error", message: "MongoDB hoặc Auth chưa sẵn sàng!" });
  }
});
app.use((_req, res) => {
  res.status(404).json({ code: "error", message: "Không tìm thấy đường dẫn!" });
});
app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
  if (req.path.toLowerCase().replace(/\/+$/, "") === ACTOR_DELEGATION.path) {
    delegationErrorResponse(error, req, res, next);
  } else errorResponse(res, error);
});

const start = async () => {
  if (
    !process.env.AUTH_SERVICE_URL ||
    !allowedOrigins.length ||
    !process.env.AUTH_TENANT_TOKEN ||
    process.env.AUTH_TENANT_TOKEN.length < 32
  ) {
    throw new Error("Thiếu cấu hình Auth hoặc CORS!");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT không hợp lệ!");
  const gatewayToken = process.env.GATEWAY_TENANT_TOKEN;
  const otherCredentials = ["AUTH_TENANT_TOKEN", "DOCUMENT_SERVICE_TOKEN", "CHAT_SERVICE_TOKEN",
    "RETRIEVAL_SERVICE_TOKEN", "DOCUMENT_REPORTING_TOKEN", "CHAT_REPORTING_TOKEN"];
  if (gatewayToken && (gatewayToken.length < 32 ||
    otherCredentials.some((name) => process.env[name] === gatewayToken))) {
    throw new Error("Gateway credential phải riêng và có ít nhất 32 ký tự!");
  }
  await connectDB();
  const server = app.listen(port, () => console.log("Tenant service đang chạy trên cổng " + port));
  server.on("error", () => {
    process.exitCode = 1;
    void mongoose.disconnect();
  });
  const shutdown = () =>
    server.close(() => {
      void mongoose.disconnect();
    });
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
};

start().catch(async () => {
  console.error("Không thể khởi động Tenant service, kiểm tra cấu hình MongoDB!");
  process.exitCode = 1;
  await mongoose.disconnect();
});
