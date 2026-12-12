import { trace } from "@opentelemetry/api";
import { createHmac } from "node:crypto";

export function pseudonymizeUserId(userId: string, secret: string): string {
  return createHmac("sha256", secret).update(userId).digest("hex").slice(0, 24);
}

const secretKey = /authorization|token|password|secret|api.?key|transcript|audio|prompt|message/i;
function safeFields(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, secretKey.test(key) ? "[redacted]" : value instanceof Error ? { name: value.name } : value]));
}
export function log(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}): void {
  const span = trace.getActiveSpan()?.spanContext();
  const body = { timestamp: new Date().toISOString(), level, event, ...(span ? { traceId: span.traceId } : {}), ...safeFields(fields) };
  try { process.stdout.write(`${JSON.stringify(body)}\n`); } catch { /* Telemetry must not affect calls. */ }
}
