# Voice agent v1

Fresh Bun/Turborepo starter for the architecture in [`z.plan.md`](./z.plan.md).

## Apps

- `apps/server`: Express API, conversation lifecycle, LiveKit room setup, and gRPC client.
- `apps/orchestrator`: gRPC API, WebSocket worker registry, scheduling, and job state.
- `apps/agent-worker`: WebSocket worker client and LiveKit `AgentSession`.
- `packages/db`: Drizzle schema, Neon connection helper, and migration config.

The entry points are intentionally minimal so the application logic can be written by hand.

## Start

Install [Bun](https://bun.com), then run `bun install` and `bun run dev` from the repository root. The server health endpoint is `http://localhost:4000/health`. Edit the local `.env` for your Neon and LiveKit credentials; `.env.example` lists the expected values.

Run `bun run check-types` or `bun run build` to check the workspace. Define tables in `packages/db/src/schema.ts`, then use `bun run db:generate` and `bun run db:migrate` to manage schema changes.
