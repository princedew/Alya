# Vela web

The web app includes the public landing page, authentication, a signed-in companion workspace at `/app`, and live voice rooms at `/app/conversations/[id]`.

## Run locally

From the repository root, install dependencies with `bun install`. Copy the root `.env.example` to the root `.env`, replace its dummy credentials, and set `AUTH_SECRET`, `VOICE_API_URL`, and `OAUTH_BRIDGE_SECRET` there. The web app and backend use this same private file.

Apply database migrations and run `bun run db:seed` for the initial companion presets. Start the Express server, orchestrator, worker, and a configured LiveKit server for live conversations. Start the web app with `bun run --cwd apps/web dev`.

## Authentication

NextAuth manages the web session. Email/password sign-in calls the Express `/auth/login` route, and registration calls `/auth/register`. Server access and refresh tokens remain in NextAuth's encrypted session cookie. A token refresh is requested before the access token expires. Signing out revokes the server refresh-token family.

Google and GitHub sign-in are enabled when both provider credentials and `OAUTH_BRIDGE_SECRET` are configured in the root `.env`. Their callback URLs are `/api/auth/callback/google` and `/api/auth/callback/github`. The web app exchanges a verified OAuth identity with the Express server, which creates or finds the corresponding user and issues the same server token pair. Apply the generated database migration before enabling OAuth. An OAuth identity is not silently linked to an existing password account with the same email.

The browser calls only Next.js `/api` routes. Express access and refresh tokens stay in the encrypted Auth.js cookie; the route handlers use them server side. The LiveKit participant token is returned to the browser only for its active conversation room.

Run `bun run --cwd apps/web build` and `bun run --cwd apps/web lint` to check the app.
