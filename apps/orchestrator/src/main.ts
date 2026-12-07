import { startGrpcServer } from "./grpc/server.js";
import { detectExpiredJobs, initialize, monitorWorkerHealth, shutdown } from "./state.js";

const port = Number(process.env.ORCHESTRATOR_GRPC_PORT ?? 50051);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid ORCHESTRATOR_GRPC_PORT");
await initialize();
const server = await startGrpcServer(port);
const monitor = setInterval(() => {
  void Promise.all([monitorWorkerHealth(), detectExpiredJobs()]).catch(console.error);
}, 5000);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => {
  clearInterval(monitor);
  void shutdown().finally(() => server.tryShutdown(() => process.exit(0)));
});
