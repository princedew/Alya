import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { config } from "../config.js";

export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ACCESS_TTL_SECONDS = 15 * 60;
const headerSchema = z.object({ alg: z.literal("HS256"), typ: z.literal("JWT") });
const accessClaimsSchema = z.object({ sub: z.uuid(), exp: z.number().int(), tokenType: z.literal("access"), familyId: z.uuid() });
const refreshClaimsSchema = z.object({ sub: z.uuid(), exp: z.number().int(), tokenType: z.literal("refresh"), jti: z.uuid() });

function sign(claims: object, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

function verify(token: string, secret: string): unknown {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid JWT structure");
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) throw new Error("Invalid JWT structure");
  headerSchema.parse(JSON.parse(Buffer.from(header, "base64url").toString("utf8")) as unknown);
  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error("Invalid JWT signature");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as unknown;
}

export function issueAccessToken(userId: string, familyId: string): string {
  return sign({ sub: userId, familyId, exp: Math.floor(Date.now() / 1000) + ACCESS_TTL_SECONDS,
    tokenType: "access" }, config.AUTH_JWT_SECRET);
}

export function issueRefreshToken(userId: string, tokenId: string): string {
  return sign({ sub: userId, jti: tokenId, exp: Math.floor((Date.now() + REFRESH_TTL_MS) / 1000), tokenType: "refresh" },
    config.AUTH_REFRESH_JWT_SECRET);
}

export function verifyAccessToken(token: string): { userId: string; familyId: string } {
  const claims = accessClaimsSchema.parse(verify(token, config.AUTH_JWT_SECRET));
  if (claims.exp <= Math.floor(Date.now() / 1000)) throw new Error("Expired access token");
  return { userId: claims.sub, familyId: claims.familyId };
}

export function verifyRefreshToken(token: string): { userId: string; tokenId: string } {
  const claims = refreshClaimsSchema.parse(verify(token, config.AUTH_REFRESH_JWT_SECRET));
  if (claims.exp <= Math.floor(Date.now() / 1000)) throw new Error("Expired refresh token");
  return { userId: claims.sub, tokenId: claims.jti };
}
