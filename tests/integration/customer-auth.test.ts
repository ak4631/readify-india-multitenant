import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import bcrypt from "bcryptjs";
const state = vi.hoisted(() => ({
  db: null as PGlite | null,
  sendMail: vi.fn(),
  close: vi.fn(),
  transport: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("nodemailer", () => ({
  default: { createTransport: state.transport },
}));
vi.mock("@/lib/prisma", () => {
  const raw = async (parts: TemplateStringsArray, ...values: unknown[]) =>
    (
      await state.db!.query(
        parts.reduce((sql, part, i) => sql + (i ? `$${i}` : "") + part, ""),
        values,
      )
    ).rows;
  const tx = { $queryRaw: raw, $executeRaw: raw };
  return {
    prisma: {
      ...tx,
      $transaction: async (fn: (value: typeof tx) => Promise<unknown>) => {
        await state.db!.exec("BEGIN");
        try {
          const result = await fn(tx);
          await state.db!.exec("COMMIT");
          return result;
        } catch (error) {
          await state.db!.exec("ROLLBACK");
          throw error;
        }
      },
    },
  };
});
import {
  confirmCustomerEmail,
  customerAuthInput,
  executeCustomerAuth,
  throttleAuth,
} from "@/lib/customer-auth";
import { requireCustomer } from "@/lib/customer-api";
import { decryptMail } from "@/lib/customer-auth-crypto";
import { deliverAuthEmails } from "@/lib/customer-auth-mail";
import { POST } from "@/app/api/customer/auth/route";
import {
  GET as confirmationPage,
  HEAD as confirmationHead,
  POST as confirmationPost,
} from "@/app/api/customer/auth/confirm/route";
import {
  importAuthRows,
  validateAuthImport,
} from "../../scripts/backend-import-auth.mjs";
const email = "reader@example.com",
  password = "correct-password";
type AuthResult = Awaited<ReturnType<typeof executeCustomerAuth>>;
type SessionResult = Extract<AuthResult, { session: unknown }>;
function auth(input: {
  action: "login" | "refresh" | "reset_password";
  [key: string]: unknown;
}): Promise<SessionResult>;
function auth(input: unknown): Promise<AuthResult>;
function auth(input: unknown) {
  return executeCustomerAuth(customerAuthInput.parse(input));
}
async function mail() {
  const result = await state.db!.query<{ payload: string }>(
    "SELECT payload FROM customer_auth.mail_outbox ORDER BY valid_until DESC LIMIT 1",
  );
  return decryptMail(result.rows[0].payload);
}
async function signup() {
  await auth({ action: "signup", email, password, fullName: "Reader" });
  const text = (await mail()).text;
  return new URL(text.match(/https:\/\/[^\s]+/)![0]);
}
async function confirmed() {
  const link = await signup();
  await confirmCustomerEmail(
    link.searchParams.get("userId")!,
    link.searchParams.get("token")!,
  );
  return (await auth({ action: "login", email, password })).session;
}
function request(token: string) {
  return new Request("https://api.test.invalid", {
    headers: { authorization: `Bearer ${token}` },
  });
}

describe("custom customer authentication on private PostgreSQL", () => {
  beforeAll(async () => {
    state.db = new PGlite();
    await state.db.exec(readFileSync("backend/database/bootstrap.sql", "utf8"));
    await state.db.exec(
      readFileSync(
        "prisma/migrations/20261203120000_customer_auth/migration.sql",
        "utf8",
      ),
    );
    vi.stubEnv("CUSTOMER_AUTH_PROVIDER", "custom");
    vi.stubEnv("CUSTOMER_AUTH_SECRET", "s".repeat(64));
    vi.stubEnv("CUSTOMER_AUTH_PUBLIC_URL", "https://api.test.invalid");
    vi.stubEnv("SMTP_HOST", "mail.test.invalid");
    vi.stubEnv("SMTP_FROM", "accounts@test.invalid");
    vi.stubEnv("CUSTOMER_AUTH_IP_HEADER", "");
  });
  beforeEach(async () => {
    await state.db!.exec(
      "TRUNCATE customer_auth.credentials CASCADE; TRUNCATE auth.users CASCADE; TRUNCATE public.profiles; TRUNCATE customer_auth.throttles; TRUNCATE customer_auth.mail_outbox;",
    );
    vi.clearAllMocks();
    state.sendMail.mockResolvedValue({});
    state.transport.mockReturnValue({
      sendMail: state.sendMail,
      close: state.close,
    });
  });
  afterAll(async () => {
    await state.db?.close();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("verifies directly on GET without a password, and rejects reusing the link", async () => {
    const link = await signup();
    const row = (
      await state.db!.query<{ password_hash: string }>(
        "SELECT password_hash FROM customer_auth.credentials",
      )
    ).rows[0];
    expect(row.password_hash).not.toBe(password);
    expect(await bcrypt.compare(password, row.password_hash)).toBe(true);
    expect(confirmationHead().status).toBe(200);
    await expect(
      auth({ action: "login", email, password }),
    ).rejects.toMatchObject({ status: 403 });
    const verified = await confirmationPage(new Request(link));
    expect(verified.status).toBe(200);
    const html = await verified.text();
    expect(html).toContain("Email verified");
    expect(html).not.toContain("<input");
    expect(html).not.toContain(link.searchParams.get("token")!);
    expect(verified.headers.get("cache-control")).toBe("private, no-store");
    const reused = await confirmationPage(new Request(link));
    expect(reused.status).toBe(400);
    expect(await reused.text()).toContain("Verification link expired");
    const { session } = await auth({ action: "login", email, password });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        throw new Error("Supabase must not be contacted");
      }),
    );
    expect(await requireCustomer(request(session.access_token))).toEqual({
      id: session.user.id,
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.stringify(session)).not.toContain("password_hash");
    expect(
      (
        await state.db!.query<{ access_hash: string }>(
          "SELECT access_hash FROM customer_auth.sessions",
        )
      ).rows[0].access_hash,
    ).not.toBe(session.access_token);
  });
  it("shows an expired-link page for expired, forged, malformed and cross-account links", async () => {
    const link = await signup();
    const forged = new URL(link);
    forged.searchParams.set("token", "zcv_" + "A".repeat(43));
    const otherAccount = new URL(link);
    otherAccount.searchParams.set(
      "userId",
      "11111111-1111-4111-8111-111111111111",
    );
    const malformed = new URL(
      "https://api.test.invalid/api/customer/auth/confirm?token=bad",
    );
    for (const url of [forged, otherAccount, malformed]) {
      const result = await confirmationPage(new Request(url));
      expect(result.status).toBe(400);
      expect(result.headers.get("content-type")).toContain("text/html");
      expect(await result.text()).toContain("Verification link expired");
    }
    await state.db!.exec(
      "UPDATE customer_auth.challenges SET expires_at=now()-interval '1 second'",
    );
    const expired = await confirmationPage(new Request(link));
    expect(expired.status).toBe(400);
    expect(await expired.text()).toContain("Verification link expired");
    const row = await state.db!.query<{ email_verified_at: string | null }>(
      "SELECT email_verified_at FROM customer_auth.credentials",
    );
    expect(row.rows[0].email_verified_at).toBeNull();
  });

  it("replaces the old confirmation link on resend and accepts legacy forms without a password", async () => {
    const oldLink = await signup();
    await state.db!.exec("DELETE FROM customer_auth.mail_outbox");
    await auth({ action: "resend_confirmation", email });
    const newLink = new URL((await mail()).text.match(/https:\/\/[^\s]+/)![0]);
    expect((await confirmationPage(new Request(oldLink))).status).toBe(400);
    const result = await confirmationPost(
      new Request(newLink.origin + newLink.pathname, {
        method: "POST",
        body: new URLSearchParams(newLink.searchParams),
      }),
    );
    expect(result.status).toBe(200);
    await expect(
      auth({ action: "login", email, password }),
    ).resolves.toHaveProperty("session");
  });

  it("rotates refresh tokens, invalidates the previous access token and revokes the family on replay", async () => {
    const first = await confirmed();
    const second = (
      await auth({ action: "refresh", refreshToken: first.refresh_token })
    ).session;
    await expect(requireCustomer(request(first.access_token))).rejects.toThrow(
      "Not authenticated",
    );
    expect(await requireCustomer(request(second.access_token))).toEqual({
      id: first.user.id,
    });
    await expect(
      auth({ action: "refresh", refreshToken: first.refresh_token }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(requireCustomer(request(second.access_token))).rejects.toThrow(
      "Not authenticated",
    );
    await expect(
      auth({ action: "refresh", refreshToken: second.refresh_token }),
    ).rejects.toMatchObject({ status: 401 });
  });
  it("resets the password atomically, consumes the code and revokes existing sessions", async () => {
    const first = await confirmed();
    await state.db!.exec("DELETE FROM customer_auth.mail_outbox");
    await auth({ action: "recover", email });
    await expect(
      auth({ action: "recover", email: "absent@example.com" }),
    ).rejects.toMatchObject({
      message: "No account found with this email address.",
      status: 404,
    });
    const code = (await mail()).text.match(/code is (\d{6})/)![1];
    const result = await auth({
      action: "reset_password",
      email,
      code,
      password: "replacement-password",
    });
    expect(result.session.user.id).toBe(first.user.id);
    await expect(requireCustomer(request(first.access_token))).rejects.toThrow(
      "Not authenticated",
    );
    await expect(
      auth({ action: "reset_password", email, code, password }),
    ).rejects.toThrow("Invalid or expired");
    await expect(auth({ action: "login", email, password })).rejects.toThrow(
      "Invalid email or password",
    );
    expect(
      (await auth({ action: "login", email, password: "replacement-password" }))
        .session.user.id,
    ).toBe(first.user.id);
  });
  it("commits failed recovery attempts and rejects a correct code after five failures", async () => {
    await confirmed();
    await state.db!.exec("DELETE FROM customer_auth.mail_outbox");
    await auth({ action: "recover", email });
    const code = (await mail()).text.match(/code is (\d{6})/)![1];
    const wrong = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++)
      await expect(
        auth({ action: "reset_password", email, code: wrong, password }),
      ).rejects.toThrow("Invalid or expired");
    expect(
      (
        await state.db!.query<{ attempts: number }>(
          "SELECT attempts FROM customer_auth.challenges WHERE purpose='recovery'",
        )
      ).rows[0].attempts,
    ).toBe(5);
    await expect(
      auth({ action: "reset_password", email, code, password }),
    ).rejects.toThrow("Invalid or expired");
  });
  it("rejects expired credentials and suspended profiles, and revokes a logout session", async () => {
    const session = await confirmed();
    await state.db!.exec(
      "UPDATE customer_auth.sessions SET access_expires_at=now()-interval '1 second'",
    );
    await expect(
      requireCustomer(request(session.access_token)),
    ).rejects.toThrow("Not authenticated");
    const fresh = (
      await auth({ action: "refresh", refreshToken: session.refresh_token })
    ).session;
    await state.db!.exec("UPDATE public.profiles SET is_active=false");
    await expect(requireCustomer(request(fresh.access_token))).rejects.toThrow(
      "Not authenticated",
    );
    await expect(auth({ action: "login", email, password })).rejects.toThrow(
      "Invalid email or password",
    );
    await state.db!.exec("UPDATE public.profiles SET is_active=true");
    await auth({ action: "logout", refreshToken: fresh.refresh_token });
    await expect(requireCustomer(request(fresh.access_token))).rejects.toThrow(
      "Not authenticated",
    );
  });
  it("encrypts queued emails, delivers them through SMTP and removes sent secrets", async () => {
    await signup();
    const row = (
      await state.db!.query<{ payload: string }>(
        "SELECT payload FROM customer_auth.mail_outbox",
      )
    ).rows[0];
    expect(row.payload).not.toContain(email);
    expect(row.payload).not.toContain("zcv_");
    expect(await deliverAuthEmails()).toEqual({ sent: 1, failed: 0 });
    expect(state.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: email,
        from: "accounts@test.invalid",
        html: expect.stringContaining("Verify email address"),
        text: expect.stringContaining("https://api.test.invalid"),
      }),
    );
    expect(
      (await state.db!.query("SELECT * FROM customer_auth.mail_outbox")).rows,
    ).toHaveLength(0);
  });
  it("bounds requests and rate limits accounts with resettable windows", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(4097)));
        controller.close();
      },
    });
    const result = await POST(
      new Request("https://api.test.invalid/api/customer/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        duplex: "half",
      } as RequestInit),
    );
    expect(result.status).toBe(413);
    for (let i = 0; i < 3; i++) await throttleAuth("test-limit", 3);
    await expect(throttleAuth("test-limit", 3)).rejects.toMatchObject({
      status: 429,
    });
    await state.db!.exec(
      "UPDATE customer_auth.throttles SET expires_at=now()-interval '1 second'",
    );
    await expect(throttleAuth("test-limit", 3)).resolves.toBeUndefined();
    expect(() =>
      customerAuthInput.parse({
        action: "signup",
        email,
        password: "界".repeat(25),
        fullName: "Reader",
      }),
    ).toThrow();
  });
  it("imports existing UUIDs and bcrypt hashes without overwriting a changed password on rerun", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const hash = await bcrypt.hash(password, 10);
    const rows = [
      {
        id,
        email: "Reader@example.com",
        password_hash: hash,
        email_verified_at: new Date(),
        full_name: "Existing Reader",
      },
    ];
    expect(await importAuthRows(state.db!, rows)).toEqual({
      imported: 1,
      skipped: 0,
    });
    expect(
      (await auth({ action: "login", email, password })).session.user.id,
    ).toBe(id);
    await state.db!.query(
      "UPDATE customer_auth.credentials SET password_hash='changed'",
    );
    expect(await importAuthRows(state.db!, rows)).toEqual({
      imported: 0,
      skipped: 1,
    });
    expect(
      (
        await state.db!.query<{ password_hash: string }>(
          "SELECT password_hash FROM customer_auth.credentials",
        )
      ).rows[0].password_hash,
    ).toBe("changed");
    expect(() => validateAuthImport([{ ...rows[0], has_mfa: true }])).toThrow(
      "MFA/SSO",
    );
    expect(() =>
      validateAuthImport([
        rows[0],
        { ...rows[0], id: "22222222-2222-4222-8222-222222222222" },
      ]),
    ).toThrow("Duplicate");
  });

  it("preserves imported suspension state and rolls back conflicting identity imports", async () => {
    const hash = await bcrypt.hash(password, 10);
    const id = "11111111-1111-4111-8111-111111111111";
    await importAuthRows(state.db!, [
      {
        id,
        email,
        password_hash: hash,
        email_verified_at: new Date(),
        is_active: false,
      },
    ]);
    await expect(auth({ action: "login", email, password })).rejects.toThrow(
      "Invalid email or password",
    );
    const secondId = "22222222-2222-4222-8222-222222222222";
    await expect(
      importAuthRows(state.db!, [
        { id: secondId, email: "new@example.com", password_hash: hash },
        {
          id: "33333333-3333-4333-8333-333333333333",
          email,
          password_hash: hash,
        },
      ]),
    ).rejects.toThrow("identity conflicts");
    expect(
      (
        await state.db!.query("SELECT * FROM auth.users WHERE id=$1", [
          secondId,
        ])
      ).rows,
    ).toHaveLength(0);
  });

  it("fails closed without a trusted production client address and rejects arbitrary bearer tokens", async () => {
    const previous = process.env.NODE_ENV;
    vi.stubEnv("NODE_ENV", "production");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = await POST(
        new Request("https://api.test.invalid/api/customer/auth", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "login", email, password }),
        }),
      );
      expect(result.status).toBe(503);
      expect(await result.text()).not.toContain(password);
    } finally {
      vi.stubEnv("NODE_ENV", previous ?? "test");
      log.mockRestore();
    }
    await expect(
      requireCustomer(request("a-legacy-jwt-or-forged-token")),
    ).rejects.toThrow("Not authenticated");
  });
});
