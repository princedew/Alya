import type { RequestHandler } from "express";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { config } from "../config.js";
import { HttpError } from "../errors.js";
import { loginUser, loginWithOAuth, logoutUser, registerUser, rotateRefreshToken } from "../services/auth.js";

const credentialsSchema = z.object({ email: z.email().max(255), password: z.string().min(1).max(1024) });
const registerSchema = credentialsSchema.extend({ password: z.string().min(12).max(1024),
  name: z.string().min(1).max(20).default("user") });
const refreshSchema = z.object({ refreshToken: z.string().min(1) });
const oauthSchema = z.object({
  provider: z.enum(["google", "github"]),
  providerAccountId: z.string().min(1).max(255),
  email: z.email().max(255),
  name: z.string().max(100).default("user"),
});

export const oauthExchangeController: RequestHandler = async (req, res) => {
  const expected = config.OAUTH_BRIDGE_SECRET;
  const supplied = /^Bearer (\S+)$/i.exec(req.header("authorization") ?? "")?.[1];
  if (!expected) throw new HttpError(503, "OAuth sign-in is not configured");
  if (!supplied || Buffer.byteLength(supplied) !== Buffer.byteLength(expected) ||
    !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected)))
    throw new HttpError(401, "Invalid OAuth exchange credential");
  res.json(await loginWithOAuth(oauthSchema.parse(req.body)));
};

export const registerController: RequestHandler = async (req, res) => {
  res.status(201).json(await registerUser(registerSchema.parse(req.body)));
};

export const loginController: RequestHandler = async (req, res) => {
  res.json(await loginUser(credentialsSchema.parse(req.body)));
};

export const refreshController: RequestHandler = async (req, res) => {
  const { refreshToken } = refreshSchema.parse(req.body);
  res.json(await rotateRefreshToken(refreshToken));
};

export const logoutController: RequestHandler = async (req, res) => {
  const { refreshToken } = refreshSchema.parse(req.body);
  await logoutUser(refreshToken);
  res.sendStatus(204);
};
