import "server-only";
import { refreshOnce } from "@/auth";
import { encode, getToken } from "next-auth/jwt";
import { cookies } from "next/headers";

const serverUrl = (process.env.VOICE_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export async function voiceApi(request: Request, path: string, method = "GET", body?: unknown): Promise<Response> {
  const cookieName = (request.headers.get("cookie") ?? "").includes("__Secure-authjs.session-token")
    ? "__Secure-authjs.session-token" : "authjs.session-token";
  // Decode only on the server. The public NextAuth session never contains these credentials.
  const token = await getToken({ req: request, secret: process.env.AUTH_SECRET, cookieName });
  if (!token || typeof token.userId !== "string" || typeof token.accessToken !== "string" || typeof token.refreshToken !== "string")
    return Response.json({ error: "Sign in again to continue" }, { status: 401 });
  let accessToken = token.accessToken;
  if (typeof token.accessTokenExpires === "number" && Date.now() >= token.accessTokenExpires - 30000) {
    try {
      const next = await refreshOnce(token.refreshToken);
      token.accessToken = next.accessToken;
      token.refreshToken = next.refreshToken;
      token.accessTokenExpires = Date.now() + next.expiresIn * 1000;
      accessToken = next.accessToken;
      const encrypted = await encode({ token, secret: process.env.AUTH_SECRET!, salt: cookieName });
      (await cookies()).set(cookieName, encrypted, { httpOnly: true, secure: cookieName.startsWith("__Secure-"),
        sameSite: "lax", path: "/" });
    } catch { return Response.json({ error: "Session expired. Sign in again." }, { status: 401 }); }
  }
  try {
    const upstream = await fetch(`${serverUrl}${path}`, {
      method, cache: "no-store", signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${accessToken}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data: unknown = await upstream.json().catch(() => null);
    return Response.json(data ?? { error: "Unexpected server response" }, { status: upstream.status,
      headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Could not reach the voice service. Try again." }, { status: 503 });
  }
}

export function validId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}
