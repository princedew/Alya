export type ServerTokens = {
  userId: string;
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
};

const serverUrl = (process.env.VOICE_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export async function authRequest(path: string, body: Record<string, unknown>, bridge = false): Promise<ServerTokens> {
  let response: Response;
  try { response = await fetch(`${serverUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(bridge ? { Authorization: `Bearer ${process.env.OAUTH_BRIDGE_SECRET ?? ""}` } : {}),
    },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  }); } catch {
    throw new Error("Voice API is unavailable. Check that the server is running on port 4000.");
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data && typeof data === "object" && "error" in data && typeof data.error === "string"
      ? data.error : "Authentication request failed";
    throw new Error(message);
  }
  if (!data || typeof data !== "object" || !("accessToken" in data) || !("refreshToken" in data) || !("userId" in data))
    throw new Error("Unexpected authentication response");
  return data as ServerTokens;
}

export async function revokeServerSession(refreshToken: string): Promise<void> {
  await fetch(`${serverUrl}/auth/logout`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }), cache: "no-store", signal: AbortSignal.timeout(10000),
  });
}
