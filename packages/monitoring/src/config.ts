import { z } from "zod";

const optionalUrl = z.url().optional();
export const monitoringSchema = z.object({
  MONITORING_ENABLED: z.enum(["true", "false"]).default("true"),
  MONITORING_ENVIRONMENT: z.string().default("development"),
  OTEL_EXPORTER_OTLP_ENDPOINT: optionalUrl,
  PROMETHEUS_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  PROMETHEUS_HOST: z.string().default("127.0.0.1"),
  METRICS_TOKEN: z.string().min(32).optional(),
  MONITORING_PRICING_JSON: z.string().optional(),
  SENTRY_DSN: optionalUrl,
  SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.1),
  LANGFUSE_PUBLIC_KEY: z.string().optional(),
  LANGFUSE_SECRET_KEY: z.string().optional(),
  LANGFUSE_BASE_URL: optionalUrl,
});
export type MonitoringConfig = z.infer<typeof monitoringSchema>;

export function readMonitoringConfig(env: NodeJS.ProcessEnv = process.env): MonitoringConfig {
  return monitoringSchema.parse(env);
}
