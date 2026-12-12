import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { authRefreshFamily, authRefreshToken, oauthIdentity, users } from "@voice-agent/db/schema";
import { HttpError } from "../errors.js";
import { issueAccessToken, issueRefreshToken, REFRESH_TTL_MS, verifyRefreshToken } from "../lib/auth-tokens.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { authDatabase, createRefreshSession, type AuthTokens } from "../lib/refresh-sessions.js";

export async function registerUser(input: { email: string; password: string; name: string }): Promise<AuthTokens> {
  const email = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);
  try {
    return await authDatabase.db.transaction(async (tx) => {
      const [user] = await tx.insert(users).values({ email, name: input.name, hashPassword: passwordHash })
        .returning({ id: users.id });
      if (!user) throw new Error("Could not create user");
      return createRefreshSession(tx, user.id);
    });
  } catch (error) {
    const cause = error && typeof error === "object" && "cause" in error ? error.cause : error;
    if (cause && typeof cause === "object" && "code" in cause && cause.code === "23505")
      throw new HttpError(409, "Email already registered");
    throw error;
  }
}

export async function loginUser(input: { email: string; password: string }): Promise<AuthTokens> {
  const [user] = await authDatabase.db.select({ id: users.id, hashPassword: users.hashPassword }).from(users)
    .where(eq(users.email, input.email.trim().toLowerCase())).limit(1);
  if (!(await verifyPassword(input.password, user?.hashPassword))) throw new HttpError(401, "Invalid email or password");
  if (!user) throw new HttpError(401, "Invalid email or password");
  return authDatabase.db.transaction((tx) => createRefreshSession(tx, user.id));
}

export async function loginWithOAuth(input: { provider: "google" | "github"; providerAccountId: string; email: string; name: string }): Promise<AuthTokens> {
  const email = input.email.trim().toLowerCase();
  try {
    return await authDatabase.db.transaction(async (tx) => {
      const [identity] = await tx.select({ userId: oauthIdentity.userId }).from(oauthIdentity)
        .where(and(eq(oauthIdentity.provider, input.provider), eq(oauthIdentity.providerAccountId, input.providerAccountId))).limit(1);
      if (identity) return createRefreshSession(tx, identity.userId);

      // Never silently attach an OAuth identity to an email/password account.
      const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
      if (existing) throw new HttpError(409, "Email already registered with another sign-in method");

      const [user] = await tx.insert(users).values({
        email,
        name: input.name.trim().slice(0, 20) || "user",
        hashPassword: await hashPassword(randomBytes(32).toString("hex")),
      }).returning({ id: users.id });
      if (!user) throw new Error("Could not create OAuth user");
      await tx.insert(oauthIdentity).values({ userId: user.id, provider: input.provider, providerAccountId: input.providerAccountId });
      return createRefreshSession(tx, user.id);
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const cause = error && typeof error === "object" && "cause" in error ? error.cause : error;
    if (cause && typeof cause === "object" && "code" in cause && cause.code === "23505")
      throw new HttpError(409, "This email or OAuth identity is already registered");
    throw error;
  }
}

export async function rotateRefreshToken(token: string): Promise<AuthTokens> {
  let identity: ReturnType<typeof verifyRefreshToken>;
  try { identity = verifyRefreshToken(token); }
  catch { throw new HttpError(401, "Invalid or expired refresh token"); }
  const outcome = await authDatabase.db.transaction(async (tx) => {
    const [tokenRecord] = await tx.select({ familyId: authRefreshToken.familyId }).from(authRefreshToken)
      .where(eq(authRefreshToken.id, identity.tokenId)).limit(1);
    if (!tokenRecord) return { kind: "invalid" } as const;
    // Lock the family before rereading the token so parallel refreshes cannot both rotate it.
    const [family] = await tx.select().from(authRefreshFamily).where(eq(authRefreshFamily.id, tokenRecord.familyId))
      .for("update").limit(1);
    if (!family || family.userId !== identity.userId || family.revokedAt) return { kind: "invalid" } as const;
    const [stored] = await tx.select().from(authRefreshToken).where(eq(authRefreshToken.id, identity.tokenId)).limit(1);
    if (!stored) return { kind: "invalid" } as const;
    if (stored.consumedAt) {
      await tx.update(authRefreshFamily).set({ revokedAt: new Date() }).where(eq(authRefreshFamily.id, family.id));
      return { kind: "reused" } as const;
    }
    if (stored.expiresAt <= new Date()) return { kind: "invalid" } as const;
    const [consumed] = await tx.update(authRefreshToken).set({ consumedAt: new Date() })
      .where(and(eq(authRefreshToken.id, stored.id), isNull(authRefreshToken.consumedAt))).returning({ id: authRefreshToken.id });
    if (!consumed) return { kind: "invalid" } as const;
    const nextId = randomUUID();
    await tx.insert(authRefreshToken).values({ id: nextId, familyId: family.id,
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS) });
    return { kind: "rotated", nextId, familyId: family.id } as const;
  });
  if (outcome.kind !== "rotated") throw new HttpError(401, outcome.kind === "reused"
    ? "Refresh token reuse detected; session revoked" : "Invalid or expired refresh token");
  return { userId: identity.userId, accessToken: issueAccessToken(identity.userId, outcome.familyId),
    refreshToken: issueRefreshToken(identity.userId, outcome.nextId), tokenType: "Bearer", expiresIn: 15 * 60 };
}

export async function logoutUser(token: string): Promise<void> {
  let identity: ReturnType<typeof verifyRefreshToken>;
  try { identity = verifyRefreshToken(token); }
  catch { throw new HttpError(401, "Invalid or expired refresh token"); }
  const found = await authDatabase.db.transaction(async (tx) => {
    const [stored] = await tx.select().from(authRefreshToken).where(eq(authRefreshToken.id, identity.tokenId)).limit(1);
    if (!stored) return false;
    const [family] = await tx.select().from(authRefreshFamily).where(eq(authRefreshFamily.id, stored.familyId))
      .for("update").limit(1);
    if (!family || family.userId !== identity.userId) return false;
    if (!family.revokedAt) await tx.update(authRefreshFamily).set({ revokedAt: new Date() })
      .where(eq(authRefreshFamily.id, family.id));
    return true;
  });
  if (!found) throw new HttpError(401, "Invalid or expired refresh token");
}
