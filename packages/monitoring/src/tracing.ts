import { context, propagation, trace, SpanStatusCode, type Context, type Span, type SpanOptions } from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";
import type { MonitoringConfig } from "./config.js";

let provider: NodeTracerProvider | undefined;
export function initializeTracing(service: string, config: MonitoringConfig): void {
  if (provider) return;
  const processors: BatchSpanProcessor[] = [];
  if (config.OTEL_EXPORTER_OTLP_ENDPOINT) {
    const endpoint = config.OTEL_EXPORTER_OTLP_ENDPOINT;
    const tracesUrl = endpoint.endsWith("/v1/traces") ? endpoint : `${endpoint.replace(/\/$/, "")}/v1/traces`;
    processors.push(new BatchSpanProcessor(new OTLPTraceExporter({ url: tracesUrl })));
  }
  if (config.LANGFUSE_PUBLIC_KEY && config.LANGFUSE_SECRET_KEY) {
    const base = config.LANGFUSE_BASE_URL ?? "https://cloud.langfuse.com";
    const auth = Buffer.from(`${config.LANGFUSE_PUBLIC_KEY}:${config.LANGFUSE_SECRET_KEY}`).toString("base64");
    processors.push(new BatchSpanProcessor(new OTLPTraceExporter({
      url: `${base.replace(/\/$/, "")}/api/public/otel/v1/traces`,
      headers: { Authorization: `Basic ${auth}`, "x-langfuse-ingestion-version": "4" },
    })));
  }
  provider = new NodeTracerProvider({ resource: resourceFromAttributes({ "service.name": service }), spanProcessors: processors });
  provider.register();
}

function tracer() { return trace.getTracer("voice-agent"); }
export function recordPipelineSpan(details: { stage: string; conversationId: string; turnId?: string; provider?: string; model?: string; durationMs: number; failed?: boolean }, carrier?: Record<string, string>): void {
  try {
    if (!Number.isFinite(details.durationMs) || details.durationMs < 0) return;
    const ended = Date.now();
    const span = tracer().startSpan(`voice.${details.stage}`, { startTime: ended - details.durationMs }, carrier ? extractContext(carrier) : context.active());
    span.setAttributes({ "conversation.id": details.conversationId, "voice.stage": details.stage,
      ...(details.turnId ? { "turn.id": details.turnId } : {}),
      ...(details.provider ? { "provider.name": details.provider } : {}),
      ...(details.model ? { "provider.model": details.model } : {}) });
    if (details.failed) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end(ended);
  } catch { /* Best effort. */ }
}
export function recordGeneration(details: { conversationId: string; turnId?: string; provider: string; model: string; durationMs: number; inputTokens: number; outputTokens: number; cancelled: boolean }, carrier?: Record<string, string>): void {
  try {
    const ended = Date.now();
    const span = tracer().startSpan("llm.generation", { startTime: ended - Math.max(0, details.durationMs) }, carrier ? extractContext(carrier) : context.active());
    span.setAttributes({
      "conversation.id": details.conversationId,
      "langfuse.session.id": details.conversationId,
      "langfuse.observation.type": "generation",
      "gen_ai.system": details.provider,
      "gen_ai.request.model": details.model,
      "gen_ai.usage.input_tokens": details.inputTokens,
      "gen_ai.usage.output_tokens": details.outputTokens,
      "gen_ai.response.cancelled": details.cancelled,
      ...(details.turnId ? { "turn.id": details.turnId } : {}),
    });
    span.end(ended);
  } catch { /* Observability is best effort. */ }
}
export function extractContext(carrier: Record<string, string>): Context { return propagation.extract(context.active(), carrier); }
export function injectContext(target: Record<string, string>): Record<string, string> { propagation.inject(context.active(), target); return target; }
export async function withSpan<T>(name: string, fn: (span: Span) => Promise<T>, parent?: Context, options?: SpanOptions): Promise<T> {
  return tracer().startActiveSpan(name, options ?? {}, parent ?? context.active(), async (span) => {
    try { return await fn(span); }
    catch (error) { if (error instanceof Error) span.recordException(error); span.setStatus({ code: SpanStatusCode.ERROR }); throw error; }
    finally { span.end(); }
  });
}
export async function flushTracing(): Promise<void> { await provider?.forceFlush(); await provider?.shutdown(); provider = undefined; }
