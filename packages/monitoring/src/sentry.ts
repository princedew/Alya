import * as Sentry from "@sentry/node";
import type { MonitoringConfig } from "./config.js";

let enabled = false;
export function initializeSentry(config: MonitoringConfig): void {
  if (enabled || !config.SENTRY_DSN) return;
  try {
    Sentry.init({
      dsn: config.SENTRY_DSN,
      environment: config.MONITORING_ENVIRONMENT,
      release: process.env.APP_RELEASE,
      tracesSampleRate: config.SENTRY_TRACES_SAMPLE_RATE,
      sendDefaultPii: false,
      defaultIntegrations: false,
      integrations: [Sentry.onUncaughtExceptionIntegration(), Sentry.onUnhandledRejectionIntegration()],
      beforeSend(event) {
        delete event.request;
        delete event.user;
        delete event.breadcrumbs;
        delete event.extra;
        delete event.contexts;
        delete event.message;
        for (const value of event.exception?.values ?? []) value.value = "Application error";
        return event;
      },
    });
    enabled = true;
  } catch { /* Error reporting must not stop a service. */ }
}
export function captureError(error: unknown, category: string): void {
  if (!enabled) return;
  try {
    const kind = error instanceof Error ? error.name : "UnknownError";
    Sentry.captureException(new Error(`${category}: ${kind}`), { tags: { category } });
  } catch { /* Best effort. */ }
}
export async function flushSentry(): Promise<void> {
  if (!enabled) return;
  try { await Sentry.flush(2000); } catch { /* Best effort. */ }
}
