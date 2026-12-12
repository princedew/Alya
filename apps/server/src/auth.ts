import type { RequestHandler } from "express";
import { authRefreshFamily } from "@voice-agent/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { HttpError } from "./errors.js";
import { verifyAccessToken } from "./lib/auth-tokens.js";
import { authDatabase } from "./lib/refresh-sessions.js";

declare global {
  namespace Express {
    interface Request { userId?: string }
  }
}

export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = /^Bearer (\S+)$/i.exec(req.header("authorization") ?? "")?.[1];
  if (!token) { next(new HttpError(401, "Bearer access token required")); return; }
  let identity: ReturnType<typeof verifyAccessToken>;
  try {
    identity = verifyAccessToken(token);
  } catch {
    next(new HttpError(401, "Invalid or expired access token"));
    return;
  }
  const [family] = await authDatabase.db.select({ id: authRefreshFamily.id }).from(authRefreshFamily)
    .where(and(eq(authRefreshFamily.id, identity.familyId), eq(authRefreshFamily.userId, identity.userId),
      isNull(authRefreshFamily.revokedAt))).limit(1);
  if (!family) { next(new HttpError(401, "Session revoked")); return; }
  req.userId = identity.userId;
  next();
};
