import { startGrpcServer } from "./grpc/server.js";
import { initializeMonitoring, log, shutdownMonitoring } from "@voice-agent/monitoring";
import { closeDatabase, detectExpiredJobs, initialize, monitorWorkerHealth, shutdown } from "./state.js";

const port = Number(process.env.ORCHESTRATOR_GRPC_PORT ?? 50051);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid ORCHESTRATOR_GRPC_PORT");
initializeMonitoring("voice-orchestrator");
await initialize();
const server = await startGrpcServer(port);
const monitor = setInterval(() => {
  void Promise.all([monitorWorkerHealth(), detectExpiredJobs()]).catch((error) => log("error", "orchestrator.health_check.failed", { error }));
}, 5000);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => {
  clearInterval(monitor);
  void shutdown().finally(() => server.tryShutdown(() => {
    void closeDatabase().finally(() => { void shutdownMonitoring().finally(() => process.exit(0)); });
  }));
});
