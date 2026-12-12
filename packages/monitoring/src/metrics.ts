import { createServer, type Server } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export const registry = new Registry();
registry.setDefaultLabels({ service: process.env.OTEL_SERVICE_NAME ?? "unknown" });
collectDefaultMetrics({ register: registry, prefix: "voice_process_" });

const buckets = [0.025, 0.05, 0.1, 0.2, 0.4, 0.8, 1.5, 3, 5, 10, 20];
export const voiceStageSeconds = new Histogram({ name: "voice_stage_duration_seconds", help: "Observed voice pipeline stage duration", labelNames: ["stage", "provider", "model"] as const, buckets, registers: [registry] });
export const voiceTurns = new Counter({ name: "voice_turns_total", help: "User turns by outcome", labelNames: ["outcome"] as const, registers: [registry] });
export const conversations = new Counter({ name: "voice_conversations_total", help: "Conversations by outcome", labelNames: ["outcome"] as const, registers: [registry] });
export const conversationStarts = new Counter({ name: "voice_conversation_starts_total", help: "Successfully started conversations", registers: [registry] });
export const conversationStartFailures = new Counter({ name: "voice_conversation_start_failures_total", help: "Conversation start failures", registers: [registry] });
export const activeConversations = new Gauge({ name: "voice_active_conversations", help: "Active conversations in this process", registers: [registry] });
export const conversationDuration = new Histogram({ name: "voice_conversation_duration_seconds", help: "Conversation duration", buckets: [10, 30, 60, 120, 300, 600, 1800, 3600], registers: [registry] });
export const providerRequests = new Counter({ name: "voice_provider_requests_total", help: "Provider requests by result", labelNames: ["stage", "provider", "model", "result"] as const, registers: [registry] });
export const providerTokens = new Counter({ name: "voice_provider_tokens_total", help: "Reported provider tokens", labelNames: ["provider", "model", "direction"] as const, registers: [registry] });
export const estimatedCost = new Counter({ name: "voice_estimated_cost_usd_total", help: "Estimated provider cost in USD; excludes unconfigured pricing", labelNames: ["stage", "provider", "model"] as const, registers: [registry] });
export const conversationCost = new Histogram({ name: "voice_conversation_estimated_cost_usd", help: "Estimated conversation cost in USD for priced usage only", buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 20], registers: [registry] });
export const workerSessions = new Gauge({ name: "voice_worker_active_sessions", help: "Active worker sessions", registers: [registry] });
export const workerCapacity = new Gauge({ name: "voice_worker_capacity", help: "Maximum concurrent worker sessions", registers: [registry] });
export const workerConnected = new Gauge({ name: "voice_worker_connected", help: "Worker is registered with orchestrator", registers: [registry] });
export const workerConnections = new Gauge({ name: "voice_orchestrator_connected_workers", help: "Workers connected to this orchestrator", registers: [registry] });
export const jobAssignmentSeconds = new Histogram({ name: "voice_job_assignment_seconds", help: "Job assignment duration", buckets, registers: [registry] });
export const httpRequests = new Counter({ name: "voice_http_requests_total", help: "HTTP requests", labelNames: ["method", "route", "status"] as const, registers: [registry] });
export const httpDuration = new Histogram({ name: "voice_http_request_seconds", help: "HTTP request duration", labelNames: ["method", "route"] as const, buckets, registers: [registry] });
export const databaseQuerySeconds = new Histogram({ name: "voice_database_operation_seconds", help: "Database operation duration at instrumented call sites", labelNames: ["operation", "result"] as const, buckets, registers: [registry] });
export const audioDisconnects = new Counter({ name: "voice_audio_disconnections_total", help: "Unexpected LiveKit room disconnections", registers: [registry] });
export const audioInterruptions = new Counter({ name: "voice_audio_interruptions_total", help: "Agent speech interruptions", registers: [registry] });
export const toolCalls = new Counter({ name: "voice_tool_calls_total", help: "Tool calls by result", labelNames: ["result"] as const, registers: [registry] });
export const qualityEvents = new Counter({ name: "voice_quality_events_total", help: "Observable quality events from LiveKit", labelNames: ["event"] as const, registers: [registry] });

export function observeStage(stage: string, durationMs: number, provider = "unknown", model = "unknown"): void {
  if (Number.isFinite(durationMs) && durationMs >= 0) voiceStageSeconds.observe({ stage, provider, model }, durationMs / 1000);
}
export async function timeDatabaseOperation<T>(operation: string, fn: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    const value = await fn();
    databaseQuerySeconds.observe({ operation, result: "success" }, (performance.now() - started) / 1000);
    return value;
  } catch (error) {
    databaseQuerySeconds.observe({ operation, result: "failure" }, (performance.now() - started) / 1000);
    throw error;
  }
}

let metricsServer: Server | undefined;
export function startMetricsServer(port: number, host = "127.0.0.1", token?: string): Server {
  if (metricsServer) return metricsServer;
  if (host !== "127.0.0.1" && host !== "::1" && !token) throw new Error("METRICS_TOKEN is required when metrics bind beyond loopback");
  metricsServer = createServer((request, response) => {
    if (request.url !== "/metrics") { response.writeHead(404).end(); return; }
    if (token) {
      const received = Buffer.from(request.headers.authorization ?? "");
      const expected = Buffer.from(`Bearer ${token}`);
      if (received.length !== expected.length || !timingSafeEqual(received, expected)) { response.writeHead(401).end(); return; }
    }
    void registry.metrics().then((body) => {
      response.writeHead(200, { "Content-Type": registry.contentType }); response.end(body);
    }).catch(() => response.writeHead(503).end());
  });
  metricsServer.on("error", () => { metricsServer = undefined; });
  metricsServer.listen(port, host);
  return metricsServer;
}

export async function stopMetricsServer(): Promise<void> {
  if (!metricsServer) return;
  const server = metricsServer; metricsServer = undefined;
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
