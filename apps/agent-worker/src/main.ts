import { initializeLogger } from "@livekit/agents";
import { OrchestratorClient } from "./orchestrator/client.js";
import { initializeMonitoring, shutdownMonitoring, workerCapacity } from "@voice-agent/monitoring";
import { config } from "./config.js";

initializeLogger({ pretty: process.env.NODE_ENV !== "production", level: "info" });
initializeMonitoring("voice-worker");
workerCapacity.set(config.WORKER_MAX_CONCURRENT_JOBS);

const client = new OrchestratorClient();
client.start();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void client.stop().finally(() => { void shutdownMonitoring().finally(() => process.exit(0)); });
  });
}
