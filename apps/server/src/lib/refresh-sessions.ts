import { randomUUID } from "node:crypto";
import { createTransactionalDb } from "@voice-agent/db";
import { authRefreshFamily, authRefreshToken } from "@voice-agent/db/schema";
import { config } from "../config.js";
import { issueAccessToken, issueRefreshToken, REFRESH_TTL_MS } from "./auth-tokens.js";

export const authDatabase = createTransactionalDb(config.DATABASE_URL);
type AuthTransaction = Parameters<Parameters<typeof authDatabase.db.transaction>[0]>[0];
export type AuthTokens = { userId: string; accessToken: string; refreshToken: string; tokenType: "Bearer"; expiresIn: number };

export async function createRefreshSession(tx: AuthTransaction, userId: string): Promise<AuthTokens> {
  const familyId = randomUUID();
  const tokenId = randomUUID();
  await tx.insert(authRefreshFamily).values({ id: familyId, userId });
  await tx.insert(authRefreshToken).values({ id: tokenId, familyId, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) });
  return { userId, accessToken: issueAccessToken(userId, familyId), refreshToken: issueRefreshToken(userId, tokenId),
    tokenType: "Bearer", expiresIn: 15 * 60 };
}
