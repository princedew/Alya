import { NextResponse } from "next/server";
import { authRequest } from "@/lib/server-api";

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { email, password, name } = body as Record<string, unknown>;
  if (typeof email !== "string" || typeof password !== "string" || typeof name !== "string")
    return NextResponse.json({ error: "Enter your name, email, and password" }, { status: 400 });
  try {
    const result = await authRequest("/auth/register", { email, password, name });
    // Registration issues a token family; revoke it before the normal NextAuth sign-in.
    const { revokeServerSession } = await import("@/lib/server-api");
    await revokeServerSession(result.refreshToken);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not create account" }, { status: 400 });
  }
}
