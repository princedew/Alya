import { readMonitoringConfig } from "./config.js";
import { initializeTracing, flushTracing } from "./tracing.js";
import { registry, startMetricsServer, stopMetricsServer } from "./metrics.js";
import { initializeSentry, flushSentry } from "./sentry.js";
import { configurePricing } from "./cost.js";

let initialized = false;
export function initializeMonitoring(service: string): void {
  if (initialized) return;
  try {
    const config = readMonitoringConfig();
    if (config.MONITORING_ENABLED === "false") return;
    initialized = true;
    registry.setDefaultLabels({ service });
    initializeTracing(service, config);
    initializeSentry(config);
    configurePricing(config.MONITORING_PRICING_JSON);
    const defaultPorts: Record<string, number> = { "voice-server": 9101, "voice-orchestrator": 9102, "voice-worker": 9103 };
    const port = config.PROMETHEUS_PORT ?? defaultPorts[service];
    if (port) startMetricsServer(port, config.PROMETHEUS_HOST, config.METRICS_TOKEN);
  } catch { /* Exporters cannot stop a real-time service. */ }
}

export async function shutdownMonitoring(): Promise<void> {
  await Promise.allSettled([flushTracing(), flushSentry(), stopMetricsServer()]); initialized = false;
}
export * from "./config.js";
export * from "./logging.js";
export * from "./metrics.js";
export * from "./tracing.js";
export * from "./sentry.js";
export * from "./cost.js";
