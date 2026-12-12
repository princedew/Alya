import type { RequestHandler } from "express";
import { z } from "zod";
import { HttpError } from "../errors.js";
import {
  endConversation,
  getConversationDetail,
  getConversationStatus,
  joinConversation,
  listCompanions,
  listConversations,
  startConversation,
} from "../services/conversations.js";

const idParams = z.object({ id: z.uuid() });
const startBody = z.object({ companionId: z.uuid() });
const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) });

function userIdFrom(req: Parameters<RequestHandler>[0]): string {
  if (!req.userId) throw new HttpError(401, "Authentication required");
  return req.userId;
}

export const startConversationController: RequestHandler = async (req, res) => {
  const { companionId } = startBody.parse(req.body);
  res.status(201).json(await startConversation(userIdFrom(req), companionId));
};

export const getConversationController: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  res.json(await getConversationDetail(id, userIdFrom(req)));
};

export const listCompanionsController: RequestHandler = async (_req, res) => {
  res.json(await listCompanions());
};

export const listConversationsController: RequestHandler = async (req, res) => {
  const { limit } = listQuery.parse(req.query);
  res.json(await listConversations(userIdFrom(req), limit));
};

export const joinConversationController: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  res.json(await joinConversation(id, userIdFrom(req)));
};

export const getConversationStatusController: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  res.json(await getConversationStatus(id, userIdFrom(req)));
};

export const endConversationController: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  res.json(await endConversation(id, userIdFrom(req)));
};
