import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import GitHub from "next-auth/providers/github";
import { authRequest, revokeServerSession, type ServerTokens } from "@/lib/server-api";

const googleReady = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET && process.env.OAUTH_BRIDGE_SECRET);
const githubReady = Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET && process.env.OAUTH_BRIDGE_SECRET);
const refreshes = new Map<string, Promise<ServerTokens>>();

export async function refreshOnce(refreshToken: string): Promise<ServerTokens> {
  const existing = refreshes.get(refreshToken);
  if (existing) return existing;
  const request = authRequest("/auth/refresh", { refreshToken }).finally(() => refreshes.delete(refreshToken));
  refreshes.set(refreshToken, request);
  return request;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  pages: { signIn: "/auth" },
  session: { strategy: "jwt" },
  providers: [
    Credentials({
      credentials: { email: { type: "email" }, password: { type: "password" } },
      async authorize(credentials) {
        const email = String(credentials.email ?? "").trim().toLowerCase();
        const password = String(credentials.password ?? "");
        if (!email || !password) return null;
        try {
          const serverTokens = await authRequest("/auth/login", { email, password });
          return { id: serverTokens.userId, email, serverTokens };
        } catch {
          return null;
        }
      },
    }),
    ...(googleReady ? [Google] : []),
    ...(githubReady ? [GitHub] : []),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "credentials") return true;
      if (!account || (account.provider !== "google" && account.provider !== "github")) return false;
      if (account.provider === "google" && profile?.email_verified !== true) return false;
      try {
        if (account.provider === "github") {
          if (!account.access_token) return false;
          const emailResponse = await fetch("https://api.github.com/user/emails", {
            headers: { Authorization: `Bearer ${account.access_token}`, "User-Agent": "Vela" },
            signal: AbortSignal.timeout(10000),
          });
          if (!emailResponse.ok) return false;
          const emails: unknown = await emailResponse.json();
          if (!Array.isArray(emails)) return false;
          const verified = emails.find((item) => item && typeof item === "object" && item.primary === true && item.verified === true)
            ?? emails.find((item) => item && typeof item === "object" && item.verified === true);
          if (!verified || typeof verified.email !== "string") return false;
          user.email = verified.email;
        }
        if (!user.email) return false;
        user.serverTokens = await authRequest("/auth/oauth/exchange", {
          provider: account.provider,
          providerAccountId: account.providerAccountId,
          email: user.email,
          name: user.name ?? "user",
        }, true);
        user.id = user.serverTokens.userId;
        return true;
      } catch {
        return false;
      }
    },
    async jwt({ token, user }) {
      if (user?.serverTokens) {
        token.userId = user.serverTokens.userId;
        token.accessToken = user.serverTokens.accessToken;
        token.refreshToken = user.serverTokens.refreshToken;
        token.accessTokenExpires = Date.now() + user.serverTokens.expiresIn * 1000;
        delete token.error;
        return token;
      }
      const refreshToken = token.refreshToken;
      const expires = token.accessTokenExpires;
      if (typeof refreshToken !== "string" || typeof expires !== "number" || Date.now() < expires - 30000) return token;
      try {
        const next = await refreshOnce(refreshToken);
        token.accessToken = next.accessToken;
        token.refreshToken = next.refreshToken;
        token.accessTokenExpires = Date.now() + next.expiresIn * 1000;
        delete token.error;
      } catch {
        token.error = "RefreshTokenError";
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && typeof token.userId === "string") session.user.id = token.userId;
      if (token.error === "RefreshTokenError") session.error = token.error;
      return session;
    },
  },
  events: {
    async signOut(message) {
      if ("token" in message && typeof message.token?.refreshToken === "string") {
        await revokeServerSession(message.token.refreshToken).catch(() => undefined);
      }
    },
  },
});
