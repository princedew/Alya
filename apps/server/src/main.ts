import express, { type ErrorRequestHandler } from "express";
import { status as grpcStatus } from "@grpc/grpc-js";
import { ZodError } from "zod";
import { authenticate } from "./auth.js";
import { config } from "./config.js";
import {
  endConversationController,
  getConversationController,
  getConversationStatusController,
  startConversationController,
} from "./controllers/conversations.js";
import { HttpError } from "./errors.js";

const app = express();
app.use(express.json());
app.get("/health", (_req, res) => res.json({ status: "ok" }));
app.post("/conversations", authenticate, startConversationController);
app.get("/conversations/:id", authenticate, getConversationController);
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
  console.error(`${req.method} ${req.path}`, error);
  res.status(500).json({ error: "Internal server error" });
};
app.use(handleError);

app.listen(config.SERVER_PORT, () => console.log(`Server listening on ${config.SERVER_PORT}`));
