import type { DefaultSession } from "next-auth";
import type { ServerTokens } from "@/lib/server-api";

declare module "next-auth" {
  interface User { serverTokens?: ServerTokens }
  interface Session { user: DefaultSession["user"] & { id: string }; error?: "RefreshTokenError" }
}

declare module "next-auth/jwt" {
  interface JWT {
    userId?: string;
    accessToken?: string;
    refreshToken?: string;
    accessTokenExpires?: number;
    error?: "RefreshTokenError";
  }
}
