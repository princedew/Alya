import { startGrpcServer } from "./grpc/server.js";

const port = Number(process.env.ORCHESTRATOR_GRPC_PORT ?? 50051);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid ORCHESTRATOR_GRPC_PORT");
await startGrpcServer(port);
