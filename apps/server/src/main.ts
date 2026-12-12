import express, { type ErrorRequestHandler } from "express";
import { status as grpcStatus } from "@grpc/grpc-js";
import { ZodError } from "zod";
import { captureError, initializeMonitoring, shutdownMonitoring, httpRequests, httpDuration, log, withSpan } from "@voice-agent/monitoring";
import { authenticate } from "./auth.js";
import { loginController, logoutController, oauthExchangeController, refreshController, registerController } from "./controllers/auth.js";
import { config } from "./config.js";
import {
  endConversationController,
  getConversationController,
  getConversationStatusController,
  joinConversationController,
  listCompanionsController,
  listConversationsController,
  startConversationController,
} from "./controllers/conversations.js";
import { HttpError } from "./errors.js";

initializeMonitoring("voice-server");
const app = express();
app.use((req, res, next) => {
  const started = performance.now();
  void withSpan("http.request", async (span) => {
    span.setAttribute("http.request.method", req.method);
    await new Promise<void>((resolve) => {
      let finished = false;
      const complete = () => {
        if (finished) return;
        finished = true;
        const route = req.route?.path ?? "unmatched";
        const label = typeof route === "string" ? route : "unknown";
        httpRequests.inc({ method: req.method, route: label, status: String(res.statusCode) });
        httpDuration.observe({ method: req.method, route: label }, (performance.now() - started) / 1000);
        resolve();
      };
      res.once("finish", complete);
      res.once("close", complete);
      next();
    });
  }).catch(() => undefined);
});
app.use(express.json());

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.post("/auth/register", registerController);
app.post("/auth/login", loginController);
app.post("/auth/oauth/exchange", oauthExchangeController);
app.post("/auth/refresh", refreshController);
app.post("/auth/logout", logoutController);

app.post("/conversations", authenticate, startConversationController);
app.get("/companions", authenticate, listCompanionsController);
app.get("/conversations", authenticate, listConversationsController);
app.get("/conversations/:id", authenticate, getConversationController);
app.post("/conversations/:id/join", authenticate, joinConversationController);
app.get("/conversations/:id/status", authenticate, getConversationStatusController);
app.delete("/conversations/:id", authenticate, endConversationController);

const handleError: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  if (error instanceof ZodError) { res.status(400).json({ error: "Invalid request", details: error.issues }); return; }
  if (error instanceof HttpError) { res.status(error.status).json({ error: error.message }); return; }
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = error.code;
    if (code === grpcStatus.UNAVAILABLE || code === grpcStatus.UNIMPLEMENTED || code === grpcStatus.DEADLINE_EXCEEDED) {
      res.status(503).json({ error: "Orchestrator unavailable" }); return;
    }
  }
  log("error", "http.request.failed", { method: req.method, route: req.route?.path ?? "unknown", error });
  captureError(error, "http.request.failed");
  res.status(500).json({ error: "Internal server error" });
};
app.use(handleError);

const server = app.listen(config.SERVER_PORT, () => log("info", "server.started", { port: config.SERVER_PORT }));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => {
  server.close(() => { void shutdownMonitoring().finally(() => process.exit(0)); });
});
