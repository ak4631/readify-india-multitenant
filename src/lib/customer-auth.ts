import "server-only";
import bcrypt from "bcryptjs";
import { randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import {
  authSecret,
  challengeHash,
  encryptMail,
  newToken,
  tokenHash,
} from "./customer-auth-crypto";
import { authMailConfig } from "./customer-auth-mail";

export class CustomerAuthError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
const emailSchema = z.email().trim().toLowerCase().max(320);
// bcrypt only processes the first 72 UTF-8 bytes. Reject longer new passwords.
const passwordSchema = z
  .string()
  .min(8)
  .max(72)
  .refine(
    (p) => Buffer.byteLength(p, "utf8") <= 72,
    "Password must be at most 72 UTF-8 bytes",
  );
const refreshSchema = z.string().regex(/^zcr_[A-Za-z0-9_-]{43}$/);
export const customerAuthInput = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("signup"),
      email: emailSchema,
      password: passwordSchema,
      fullName: z.string().trim().min(1).max(200),
    })
    .strict(),
  z
    .object({
      action: z.literal("login"),
      email: emailSchema,
      password: z.string().min(1).max(1024),
    })
    .strict(),
  z.object({ action: z.literal("recover"), email: emailSchema }).strict(),
  z
    .object({ action: z.literal("resend_confirmation"), email: emailSchema })
    .strict(),
  z
    .object({
      action: z.literal("reset_password"),
      email: emailSchema,
      code: z.string().regex(/^\d{6}$/),
      password: passwordSchema,
    })
    .strict(),
  z
    .object({ action: z.literal("refresh"), refreshToken: refreshSchema })
    .strict(),
  z
    .object({ action: z.literal("logout"), refreshToken: refreshSchema })
    .strict(),
]);
type Account = {
  id: string;
  email: string;
  passwordHash: string | null;
  verifiedAt: Date | null;
  disabled: boolean;
  active: boolean;
  fullName: string | null;
};
const GENERIC_MAIL_RESULT = {
  message:
    "If this address can receive account emails, instructions will arrive shortly.",
};
const ACCESS_MS = 15 * 60_000;
const SESSION_MS = 30 * 24 * 60 * 60_000;
// A fixed bcrypt hash gives absent-account logins the same password work.
const dummyHash = bcrypt.hashSync("unused-customer-password", 12);

export function assertCustomAuth() {
  if ((process.env.CUSTOMER_AUTH_PROVIDER ?? "custom") !== "custom")
    throw new CustomerAuthError("Customer authentication is unavailable", 503);
  authSecret();
}
export async function throttleAuth(key: string, limit: number, seconds = 900) {
  const hash = tokenHash(key);
  const [row] = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO customer_auth.throttles(key,count,expires_at) VALUES(${hash},1,now()+${seconds}*interval '1 second')
    ON CONFLICT(key) DO UPDATE SET
      count=CASE WHEN throttles.expires_at<=now() THEN 1 ELSE throttles.count+1 END,
      expires_at=CASE WHEN throttles.expires_at<=now() THEN EXCLUDED.expires_at ELSE throttles.expires_at END RETURNING count`;
  if (row.count > limit)
    throw new CustomerAuthError(
      "Too many attempts. Please try again later.",
      429,
    );
}
async function findAccount(
  tx: Prisma.TransactionClient,
  email: string,
  lock = false,
) {
  const rows = lock
    ? await tx.$queryRaw<
        Account[]
      >`SELECT c.user_id::text AS id,c.email,c.password_hash AS "passwordHash",c.email_verified_at AS "verifiedAt",c.disabled,p.is_active AS active,p.full_name AS "fullName"
        FROM customer_auth.credentials c JOIN public.profiles p ON p.id=c.user_id WHERE c.email=${email} FOR UPDATE OF c`
    : await tx.$queryRaw<
        Account[]
      >`SELECT c.user_id::text AS id,c.email,c.password_hash AS "passwordHash",c.email_verified_at AS "verifiedAt",c.disabled,p.is_active AS active,p.full_name AS "fullName"
        FROM customer_auth.credentials c JOIN public.profiles p ON p.id=c.user_id WHERE c.email=${email}`;
  return rows[0];
}
function user(account: Account) {
  return {
    id: account.id,
    email: account.email,
    user_metadata: { full_name: account.fullName },
  };
}
async function issueSession(tx: Prisma.TransactionClient, account: Account) {
  const id = randomUUID(),
    access = newToken("zca_"),
    refresh = newToken("zcr_");
  const expires = new Date(Date.now() + ACCESS_MS);
  await tx.$executeRaw`INSERT INTO customer_auth.sessions(id,user_id,access_hash,access_expires_at,expires_at)
    VALUES(${id}::uuid,${account.id}::uuid,${tokenHash(access)},${expires},${new Date(Date.now() + SESSION_MS)})`;
  await tx.$executeRaw`INSERT INTO customer_auth.refresh_tokens(token_hash,session_id) VALUES(${tokenHash(refresh)},${id}::uuid)`;
  return {
    access_token: access,
    refresh_token: refresh,
    token_type: "bearer",
    expires_in: ACCESS_MS / 1000,
    expires_at: Math.floor(expires.getTime() / 1000),
    user: user(account),
  };
}
function publicAuthOrigin() {
  const url = new URL(process.env.CUSTOMER_AUTH_PUBLIC_URL ?? "");
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (url.protocol !== "https:" &&
      (process.env.NODE_ENV === "production" ||
        !["localhost", "127.0.0.1"].includes(url.hostname)))
  )
    throw new Error(
      "CUSTOMER_AUTH_PUBLIC_URL must be the trusted HTTPS API origin",
    );
  return url.origin;
}
async function enqueueChallenge(
  tx: Prisma.TransactionClient,
  account: Account,
  purpose: "confirmation" | "recovery",
) {
  const token =
    purpose === "recovery"
      ? String(randomInt(0, 1_000_000)).padStart(6, "0")
      : newToken("zcv_");
  const expires = new Date(
    Date.now() + (purpose === "recovery" ? 10 * 60_000 : 24 * 60 * 60_000),
  );
  await tx.$executeRaw`INSERT INTO customer_auth.challenges(user_id,purpose,token_hash,expires_at) VALUES(${account.id}::uuid,${purpose},${challengeHash(account.id, purpose, token)},${expires})
    ON CONFLICT(user_id,purpose) DO UPDATE SET token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at,attempts=0`;
  const link =
    purpose === "confirmation"
      ? `${publicAuthOrigin()}/api/customer/auth/confirm?userId=${account.id}&token=${token}`
      : "";
  const text =
    purpose === "recovery"
      ? `Your ZEROTHAM password reset code is ${token}. It expires in 10 minutes. If you did not request this, ignore this email.`
      : `Confirm your ZEROTHAM email address by opening this link and selecting Confirm email:\n${link}\nThis link expires in 24 hours. If you did not create an account, ignore this email.`;
  const payload = encryptMail({
    to: account.email,
    subject:
      purpose === "recovery"
        ? "Reset your ZEROTHAM password"
        : "Confirm your ZEROTHAM email",
    text,
  });
  await tx.$executeRaw`INSERT INTO customer_auth.mail_outbox(id,payload,valid_until) VALUES(${randomUUID()}::uuid,${payload},${expires})`;
}
async function consumeChallenge(
  tx: Prisma.TransactionClient,
  account: Account,
  purpose: string,
  token: string,
  additionalProof = true,
) {
  const [row] = await tx.$queryRaw<
    { token_hash: string; expires_at: Date; attempts: number }[]
  >`
    SELECT token_hash,expires_at,attempts FROM customer_auth.challenges WHERE user_id=${account.id}::uuid AND purpose=${purpose} FOR UPDATE`;
  if (
    !row ||
    row.attempts >= 5 ||
    new Date(row.expires_at).getTime() <= Date.now()
  )
    return false;
  await tx.$executeRaw`UPDATE customer_auth.challenges SET attempts=attempts+1 WHERE user_id=${account.id}::uuid AND purpose=${purpose}`;
  const hash = challengeHash(account.id, purpose, token);
  if (
    !timingSafeEqual(Buffer.from(row.token_hash), Buffer.from(hash)) ||
    !additionalProof
  )
    return false;
  await tx.$executeRaw`DELETE FROM customer_auth.challenges WHERE user_id=${account.id}::uuid AND purpose=${purpose}`;
  return true;
}

export async function authenticateCustomerToken(token: string) {
  if (!/^zca_[A-Za-z0-9_-]{43}$/.test(token))
    throw new Error("Not authenticated");
  const [row] = await prisma.$queryRaw<{ id: string }[]>`
    SELECT c.user_id::text AS id FROM customer_auth.sessions s
    JOIN customer_auth.credentials c ON c.user_id=s.user_id JOIN public.profiles p ON p.id=c.user_id
    WHERE s.access_hash=${tokenHash(token)} AND s.access_expires_at>now() AND s.expires_at>now()
      AND c.email_verified_at IS NOT NULL AND NOT c.disabled AND p.is_active=true`;
  if (!row) throw new Error("Not authenticated");
  return row;
}

export async function executeCustomerAuth(
  input: z.infer<typeof customerAuthInput>,
) {
  assertCustomAuth();
  if ("email" in input) {
    // Shared across issue/resend operations so attackers cannot multiply mail limits.
    const purpose = ["signup", "recover", "resend_confirmation"].includes(
      input.action,
    )
      ? "mail"
      : input.action;
    await throttleAuth(
      `${purpose}:${input.email}`,
      purpose === "mail" ? 5 : 10,
    );
  } else await throttleAuth(`${input.action}:${input.refreshToken}`, 30, 60);

  if (input.action === "signup") {
    authMailConfig();
    publicAuthOrigin();
    const passwordHash = await bcrypt.hash(input.password, 12);
    await prisma.$transaction(async (tx) => {
      // Serializes signups, including a concurrent request for an absent address.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"customer-signup:" + input.email},0))`;
      const existing = await findAccount(tx, input.email, true);
      if (existing) {
        // Existing owners explicitly resend or recover. Another signup must
        // not confirm an account registered with somebody else's password.
        return;
      }
      // Refuse to create a second identity when application data was restored
      // but the corresponding credential import has not happened yet.
      const mirrored = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id::text FROM auth.users WHERE lower(email)=${input.email} LIMIT 1`;
      if (mirrored.length) return;
      const id = randomUUID();
      await tx.$executeRaw`INSERT INTO auth.users(id,email) VALUES(${id}::uuid,${input.email})`;
      await tx.$executeRaw`INSERT INTO public.profiles(id,full_name) VALUES(${id}::uuid,${input.fullName})`;
      await tx.$executeRaw`INSERT INTO customer_auth.credentials(user_id,email,password_hash) VALUES(${id}::uuid,${input.email},${passwordHash})`;
      await enqueueChallenge(
        tx,
        {
          id,
          email: input.email,
          passwordHash,
          verifiedAt: null,
          disabled: false,
          active: true,
          fullName: input.fullName,
        },
        "confirmation",
      );
    });
    return GENERIC_MAIL_RESULT;
  }
  if (input.action === "login") {
    const account = await findAccount(prisma, input.email);
    const valid = await bcrypt.compare(
      input.password,
      account?.passwordHash?.replace(/^\$2y\$/, "$2b$") ?? dummyHash,
    );
    if (!valid || !account || account.disabled || !account.active)
      throw new CustomerAuthError("Invalid email or password", 401);
    if (!account.verifiedAt)
      throw new CustomerAuthError("Confirm your email before logging in.", 403);
    const session = await prisma.$transaction(async (tx) => {
      const current = await findAccount(tx, input.email, true);
      if (
        !current ||
        current.passwordHash !== account.passwordHash ||
        !current.active ||
        current.disabled ||
        !current.verifiedAt
      )
        return null;
      return issueSession(tx, current);
    });
    if (!session) throw new CustomerAuthError("Invalid email or password", 401);
    return { session };
  }
  if (input.action === "recover" || input.action === "resend_confirmation") {
    authMailConfig();
    if (input.action === "resend_confirmation") publicAuthOrigin();
    await prisma.$transaction(async (tx) => {
      const account = await findAccount(tx, input.email, true);
      if (
        account &&
        account.active &&
        !account.disabled &&
        (input.action === "recover" || !account.verifiedAt)
      )
        await enqueueChallenge(
          tx,
          account,
          input.action === "recover" ? "recovery" : "confirmation",
        );
    });
    return GENERIC_MAIL_RESULT;
  }
  if (input.action === "reset_password") {
    const passwordHash = await bcrypt.hash(input.password, 12);
    const session = await prisma.$transaction(async (tx) => {
      const account = await findAccount(tx, input.email, true);
      if (
        !account ||
        !account.active ||
        account.disabled ||
        !(await consumeChallenge(tx, account, "recovery", input.code))
      )
        return null;
      await tx.$executeRaw`UPDATE customer_auth.credentials SET password_hash=${passwordHash},email_verified_at=coalesce(email_verified_at,now()) WHERE user_id=${account.id}::uuid`;
      await tx.$executeRaw`DELETE FROM customer_auth.sessions WHERE user_id=${account.id}::uuid`;
      await tx.$executeRaw`DELETE FROM customer_auth.challenges WHERE user_id=${account.id}::uuid`;
      return issueSession(tx, account);
    });
    // Invalid-code attempts are committed rather than rolled back with an error.
    if (!session)
      throw new CustomerAuthError("Invalid or expired reset code", 400);
    return { session };
  }
  if (input.action === "logout") {
    await prisma.$executeRaw`DELETE FROM customer_auth.sessions WHERE id IN (SELECT session_id FROM customer_auth.refresh_tokens WHERE token_hash=${tokenHash(input.refreshToken)})`;
    return { success: true };
  }
  // Lock credentials first, then the session: the same order as password reset.
  const session = await prisma.$transaction(async (tx) => {
    const [owner] = await tx.$queryRaw<
      { email: string }[]
    >`SELECT c.email FROM customer_auth.refresh_tokens r JOIN customer_auth.sessions s ON s.id=r.session_id JOIN customer_auth.credentials c ON c.user_id=s.user_id WHERE r.token_hash=${tokenHash(input.refreshToken)}`;
    if (!owner) return null;
    const account = await findAccount(tx, owner.email, true);
    const [row] = await tx.$queryRaw<
      { id: string; used_at: Date | null; expires_at: Date }[]
    >`SELECT s.id::text,r.used_at,s.expires_at FROM customer_auth.refresh_tokens r JOIN customer_auth.sessions s ON s.id=r.session_id WHERE r.token_hash=${tokenHash(input.refreshToken)} FOR UPDATE OF s,r`;
    if (!row) return null;
    if (
      !account ||
      !account.active ||
      account.disabled ||
      !account.verifiedAt ||
      row.used_at ||
      new Date(row.expires_at).getTime() <= Date.now()
    ) {
      await tx.$executeRaw`DELETE FROM customer_auth.sessions WHERE id=${row.id}::uuid`;
      return null;
    }
    const access = newToken("zca_"),
      refresh = newToken("zcr_"),
      expires = new Date(Date.now() + ACCESS_MS);
    await tx.$executeRaw`UPDATE customer_auth.refresh_tokens SET used_at=now() WHERE token_hash=${tokenHash(input.refreshToken)}`;
    await tx.$executeRaw`UPDATE customer_auth.sessions SET access_hash=${tokenHash(access)},access_expires_at=${expires} WHERE id=${row.id}::uuid`;
    await tx.$executeRaw`INSERT INTO customer_auth.refresh_tokens(token_hash,session_id) VALUES(${tokenHash(refresh)},${row.id}::uuid)`;
    return {
      access_token: access,
      refresh_token: refresh,
      token_type: "bearer",
      expires_in: ACCESS_MS / 1000,
      expires_at: Math.floor(expires.getTime() / 1000),
      user: user(account),
    };
  });
  if (!session)
    throw new CustomerAuthError("Session expired. Please log in again.", 401);
  return { session };
}

export async function confirmCustomerEmail(
  userId: string,
  token: string,
  password: string,
) {
  assertCustomAuth();
  z.uuid().parse(userId);
  z.string()
    .regex(/^zcv_[A-Za-z0-9_-]{43}$/)
    .parse(token);
  z.string().min(1).max(1024).parse(password);
  await throttleAuth(`confirmation:${userId}`, 10);
  const confirmed = await prisma.$transaction(async (tx) => {
    const [identity] = await tx.$queryRaw<
      { email: string }[]
    >`SELECT email FROM customer_auth.credentials WHERE user_id=${userId}::uuid`;
    const account = identity && (await findAccount(tx, identity.email, true));
    if (
      !account ||
      account.disabled ||
      !account.active ||
      !(await consumeChallenge(
        tx,
        account,
        "confirmation",
        token,
        await bcrypt.compare(
          password,
          account.passwordHash?.replace(/^\$2y\$/, "$2b$") ?? dummyHash,
        ),
      ))
    )
      return false;
    await tx.$executeRaw`UPDATE customer_auth.credentials SET email_verified_at=coalesce(email_verified_at,now()) WHERE user_id=${userId}::uuid`;
    return true;
  });
  if (!confirmed)
    throw new CustomerAuthError(
      "This confirmation link is invalid or expired. Request another email.",
    );
}
