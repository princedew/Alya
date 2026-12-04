import { createHmac, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { z } from "zod";
import { config } from "./config.js";
import { HttpError } from "./errors.js";

const claimsSchema = z.object({
  sub: z.uuid(),
  exp: z.number().int(),
});

declare global {
  namespace Express {
    interface Request { userId?: string }
  }
}

export const authenticate: RequestHandler = (req, res, next) => {
  const token = /^Bearer (\S+)$/i.exec(req.header("authorization") ?? "")?.[1];
  if (!token) { next(new HttpError(401, "Bearer token required")); return; }

  const parts = token.split(".");
  if (parts.length !== 3) { next(new HttpError(401, "Invalid token")); return; }
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) { next(new HttpError(401, "Invalid token")); return; }
  try {
    z.object({ alg: z.literal("HS256"), typ: z.literal("JWT") })
      .parse(JSON.parse(Buffer.from(header, "base64url").toString("utf8")) as unknown);
    const expected = createHmac("sha256", config.AUTH_JWT_SECRET).update(`${header}.${payload}`).digest();
    const actual = Buffer.from(signature!, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error("Invalid signature");
    const claims = claimsSchema.parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as unknown);
    if (claims.exp <= Math.floor(Date.now() / 1000)) throw new Error("Expired token");
    req.userId = claims.sub;
    next();
  } catch {
    next(new HttpError(401, "Invalid or expired token"));
  }
};
