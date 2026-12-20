import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import bcrypt from "bcryptjs";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
const state = vi.hoisted(() => ({ db: null as PGlite | null }));
vi.mock("server-only", () => ({}));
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
import { deleteCustomerAccount } from "@/lib/customer-account";
import { authenticateCustomerToken } from "@/lib/customer-auth";
import { tokenHash } from "@/lib/customer-auth-crypto";

const id = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const token = `zca_${"a".repeat(43)}`;
const resetSql = [
  "TRUNCATE customer_auth.credentials CASCADE",
  "TRUNCATE auth.users CASCADE",
  "TRUNCATE public.profiles",
  "TRUNCATE customer_auth.throttles",
  "TRUNCATE admin.customer_push_tokens",
  "TRUNCATE admin.customer_notifications",
  "TRUNCATE admin.customer_booking_details",
  "TRUNCATE public.customer_wishlist",
].join(";");

describe("customer account soft delete", () => {
  beforeAll(async () => {
    state.db = new PGlite();
    await state.db.exec(readFileSync("backend/database/bootstrap.sql", "utf8"));
    await state.db.exec(
      readFileSync(
        "prisma/migrations/20261203120000_customer_auth/migration.sql",
        "utf8",
      ),
    );
    await state.db.exec(`
      CREATE SCHEMA admin;
      CREATE TABLE admin.customer_push_tokens(token text PRIMARY KEY, user_id uuid NOT NULL);
      CREATE TABLE admin.customer_notifications(id text PRIMARY KEY, user_id text NOT NULL);
      CREATE TABLE admin.customer_booking_details(user_id text PRIMARY KEY, phone text);
      CREATE TABLE public.customer_wishlist(user_id uuid NOT NULL, vendor_id text NOT NULL);
    `);
    vi.stubEnv("CUSTOMER_AUTH_PROVIDER", "custom");
    vi.stubEnv("CUSTOMER_AUTH_SECRET", "s".repeat(64));
  });
  beforeEach(async () => {
    const db = state.db!;
    await db.exec(resetSql);
    const hash = await bcrypt.hash("right-password", 4);
    for (const [uid, mail] of [
      [id, "reader@example.com"],
      [other, "other@example.com"],
    ]) {
      await db.query("INSERT INTO auth.users(id,email) VALUES($1,$2)", [
        uid,
        mail,
      ]);
      await db.query(
        "INSERT INTO public.profiles(id,full_name) VALUES($1,'Reader')",
        [uid],
      );
      await db.query(
        "INSERT INTO customer_auth.credentials(user_id,email,password_hash,email_verified_at) VALUES($1,$2,$3,now())",
        [uid, mail, hash],
      );
      await db.query("INSERT INTO admin.customer_push_tokens VALUES($1,$2)", [
        `push-${uid}`,
        uid,
      ]);
      await db.query("INSERT INTO admin.customer_notifications VALUES($1,$2)", [
        `n-${uid}`,
        uid,
      ]);
      await db.query(
        "INSERT INTO admin.customer_booking_details VALUES($1,'+919999999999')",
        [uid],
      );
      await db.query("INSERT INTO public.customer_wishlist VALUES($1,'v1')", [
        uid,
      ]);
    }
    await db.query(
      "INSERT INTO customer_auth.sessions(id,user_id,access_hash,access_expires_at,expires_at) VALUES('33333333-3333-4333-8333-333333333333',$1,$2,now()+interval '10 minutes',now()+interval '1 day')",
      [id, tokenHash(token)],
    );
  });
  afterAll(async () => {
    await state.db?.close();
    vi.unstubAllEnvs();
  });
  const count = async (sql: string) =>
    Number((await state.db!.query<{ n: string }>(sql)).rows[0].n);

  it("rejects a wrong password and changes nothing", async () => {
    await expect(
      deleteCustomerAccount(id, { password: "wrong" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await authenticateCustomerToken(token)).toEqual({ id });
    expect(
      await count("SELECT count(*) n FROM public.profiles WHERE is_active"),
    ).toBe(2);
  });

  it("soft-deletes only the caller: blocks access, drops personal data, frees the email", async () => {
    await expect(authenticateCustomerToken(token)).resolves.toEqual({ id });
    await deleteCustomerAccount(id, { password: "right-password" });
    await expect(authenticateCustomerToken(token)).rejects.toThrow(
      "Not authenticated",
    );
    const profile = (
      await state.db!.query<{ is_active: boolean; full_name: string }>(
        "SELECT is_active,full_name FROM public.profiles WHERE id=$1",
        [id],
      )
    ).rows[0];
    expect(profile).toEqual({ is_active: false, full_name: "Deleted user" });
    expect(
      await count(
        `SELECT count(*) n FROM customer_auth.credentials WHERE user_id='${id}' AND disabled AND password_hash IS NULL AND email NOT LIKE 'reader%'`,
      ),
    ).toBe(1);
    expect(
      await count(
        "SELECT count(*) n FROM auth.users WHERE email='reader@example.com'",
      ),
    ).toBe(0);
    for (const table of [
      "customer_auth.sessions",
      "admin.customer_push_tokens",
      "admin.customer_notifications",
      "admin.customer_booking_details",
      "public.customer_wishlist",
    ])
      expect(
        await count(
          `SELECT count(*) n FROM ${table} WHERE user_id::text='${id}'`,
        ),
      ).toBe(0);
    // The other customer is untouched.
    expect(
      await count(
        `SELECT count(*) n FROM public.profiles WHERE id='${other}' AND is_active`,
      ),
    ).toBe(1);
    expect(
      await count(
        `SELECT count(*) n FROM admin.customer_push_tokens WHERE user_id='${other}'`,
      ),
    ).toBe(1);
    // A deleted account cannot be deleted again.
    await expect(
      deleteCustomerAccount(id, { password: "right-password" }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
