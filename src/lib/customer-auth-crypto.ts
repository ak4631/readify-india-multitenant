import "server-only";
import {
  createHash,
  createHmac,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";

export function authSecret() {
  const secret = process.env.CUSTOMER_AUTH_SECRET ?? "";
  if (secret.length < 32)
    throw new Error("CUSTOMER_AUTH_SECRET must have at least 32 characters");
  return secret;
}
export function tokenHash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
export function newToken(prefix: string) {
  return prefix + randomBytes(32).toString("base64url");
}
export function challengeHash(userId: string, purpose: string, token: string) {
  return createHmac("sha256", authSecret())
    .update(`${userId}:${purpose}:${token}`)
    .digest("hex");
}
function mailKey() {
  return createHash("sha256").update(authSecret()).digest();
}
export function encryptMail(value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", mailKey(), iv);
  const body = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}
export function decryptMail(value: string): {
  to: string;
  subject: string;
  text: string;
  html?: string;
} {
  const data = Buffer.from(value, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    mailKey(),
    data.subarray(0, 12),
  );
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([
      decipher.update(data.subarray(28)),
      decipher.final(),
    ]).toString("utf8"),
  );
}
