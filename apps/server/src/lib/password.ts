import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("base64url");
  const hash = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${hash.toString("base64url")}`;
}

export async function verifyPassword(password: string, storedHash: string | undefined): Promise<boolean> {
  const parts = storedHash?.split("$");
  const salt = parts?.[0] === "scrypt" && parts.length === 3 ? parts[1] : undefined;
  const expected = salt && parts?.[2] ? Buffer.from(parts[2], "base64url") : Buffer.alloc(64);
  const actual = (await scrypt(password, salt ?? "invalid-user", 64)) as Buffer;
  return !!salt && expected.length === actual.length && timingSafeEqual(actual, expected);
}
