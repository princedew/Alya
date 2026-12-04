# Voice agent v1

Fresh Bun/Turborepo starter for the architecture in [`z.plan.md`](./z.plan.md).

## Apps

- `apps/server`: Express API, conversation lifecycle, LiveKit room setup, and gRPC client.
- `apps/orchestrator`: gRPC API, WebSocket worker registry, scheduling, and job state.
- `apps/agent-worker`: WebSocket worker client and LiveKit `AgentSession`.
- `packages/db`: Drizzle schema, Neon connection helper, and migration config.

The server implements the conversation lifecycle. The orchestrator exposes the three gRPC methods as documented `UNIMPLEMENTED` stubs; worker scheduling and execution remain to be built.

## Start

Install [Bun](https://bun.com), then run `bun install` and `bun run dev` from the repository root. The server health endpoint is `http://localhost:4000/health`. Edit the local `.env` for your Neon and LiveKit credentials; `.env.example` lists the expected values.

Run `bun run check-types` or `bun run build` to check the workspace. Define tables in `packages/db/src/schema.ts`, then use `bun run db:generate` and `bun run db:migrate` to manage schema changes.

## Conversation API

Set `AUTH_JWT_SECRET` to at least 32 characters. Protected routes accept an HS256 JWT with `typ: "JWT"`, a `sub` containing an existing user UUID, and a future `exp` timestamp. The server validates the token but does not issue one; connect it to your authentication flow.

| Route | Purpose |
|---|---|
| `POST /conversations` with `{ "companionId": "<uuid>" }` | Create a conversation and LiveKit room, start an agent job, and return the participant token and room details. |
| `GET /conversations/:id` | Get the user's conversation record. |
| `GET /conversations/:id/status` | Get conversation and orchestrator job status. |
| `DELETE /conversations/:id` | Cancel the job, end the conversation, and delete the LiveKit room. |

The server connects to `ORCHESTRATOR_GRPC_ADDRESS` (default `localhost:50051`). Both apps use the protobuf gRPC contract in `packages/grpc-contract/proto/agent_jobs.proto`. Until the orchestrator handlers are implemented, the start, status, and end flows that call them return HTTP 503.
