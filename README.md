# Voice agent v1

Fresh Bun/Turborepo starter for the architecture in [`z.plan.md`](./z.plan.md).

## Apps

- `apps/server`: Express API, conversation lifecycle, LiveKit room setup, and gRPC client.
- `apps/orchestrator`: gRPC API and worker stream, scheduling, and PostgreSQL job state.
- `apps/agent-worker`: gRPC worker client and LiveKit voice sessions.
- `packages/db`: Drizzle schema, Neon connection helper, and migration config.

The server implements the conversation lifecycle. The orchestrator assigns jobs and tracks worker capacity. Each worker connects to the orchestrator, joins its assigned LiveKit room, and runs an `AgentSession` with OpenAI STT, LLM, and TTS.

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

The server connects to `ORCHESTRATOR_GRPC_ADDRESS` (default `localhost:50051`). Set the same `ORCHESTRATOR_WORKER_TOKEN` on the orchestrator and workers. Give each worker a stable `WORKER_ID` UUID. The worker registers over `WorkerControl.Connect`, sends a heartbeat every five seconds, and reports job progress on that stream. It reconnects if the stream drops. After 25 seconds without the orchestrator, it closes its sessions and exits so it cannot outlive their leases. Apply the generated database migration before starting the services.

The worker reads the companion's `systemPrompt`, name, communication style, nature, and `voiceConfig` from PostgreSQL. Supported `voiceConfig` keys are `voice`, `sttModel`, `llmModel`, and `ttsModel`. Model defaults and the OpenAI key are set through the environment variables in `.env.example`.
