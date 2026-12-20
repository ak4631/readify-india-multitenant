import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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
      $transaction: async (fn: (value: typeof tx) => Promise<unknown>) =>
        fn(tx),
    },
  };
});
import { executeCustomerAuth, customerAuthInput } from "@/lib/customer-auth";
import {
  seedReviewAccount,
  validateInput,
} from "../../scripts/seed-review-account.mjs";
import { bookingDetailsSchema } from "@/lib/booking-details-policy";

const base = {
  REVIEW_EMAIL: "Review@Example.com",
  REVIEW_PASSWORD: "a-long-unique-password",
};
const login = (email: string, password: string) =>
  executeCustomerAuth(
    customerAuthInput.parse({ action: "login", email, password }),
  );

describe("Play review account seed script", () => {
  beforeAll(async () => {
    state.db = new PGlite();
    await state.db.exec(readFileSync("backend/database/bootstrap.sql", "utf8"));
    await state.db.exec(
      readFileSync(
        "prisma/migrations/20261203120000_customer_auth/migration.sql",
        "utf8",
      ),
    );
    await state.db.exec(
      "CREATE SCHEMA admin; CREATE TABLE admin.customer_booking_details(user_id text PRIMARY KEY, full_name text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '', education text NOT NULL DEFAULT '', purpose text NOT NULL DEFAULT '', requirements text NOT NULL DEFAULT '');",
    );
    vi.stubEnv("CUSTOMER_AUTH_PROVIDER", "custom");
    vi.stubEnv("CUSTOMER_AUTH_SECRET", "s".repeat(64));
  });
  afterAll(async () => {
    await state.db?.close();
    vi.unstubAllEnvs();
  });

  it("creates a confirmed, complete account that can log in immediately", async () => {
    const result = await seedReviewAccount(state.db, base);
    expect(result).toMatchObject({
      created: true,
      email: "review@example.com",
    });
    const session = await login("review@example.com", base.REVIEW_PASSWORD);
    expect(
      (session as { session?: { user: { email: string } } }).session?.user
        .email,
    ).toBe("review@example.com");
    const details = (
      await state.db!.query<Record<string, string>>(
        'SELECT full_name AS "fullName",phone,education,purpose,requirements FROM admin.customer_booking_details WHERE user_id=$1',
        [result.id],
      )
    ).rows[0];
    expect(bookingDetailsSchema.safeParse(details).success).toBe(true);
  });

  it("is safe to re-run: resets the password, re-confirms and re-activates", async () => {
    const first = await seedReviewAccount(state.db, base);
    await state.db!.query(
      "UPDATE customer_auth.credentials SET disabled=true,email_verified_at=NULL WHERE user_id=$1::uuid",
      [first.id],
    );
    await state.db!.query(
      "UPDATE public.profiles SET is_active=false WHERE id=$1::uuid",
      [first.id],
    );
    await expect(
      login("review@example.com", base.REVIEW_PASSWORD),
    ).rejects.toThrow();
    const again = await seedReviewAccount(state.db, {
      ...base,
      REVIEW_PASSWORD: "another-long-password",
    });
    expect(again).toMatchObject({ created: false, id: first.id });
    await expect(
      login("review@example.com", base.REVIEW_PASSWORD),
    ).rejects.toThrow();
    await expect(
      login("review@example.com", "another-long-password"),
    ).resolves.toHaveProperty("session");
  });

  it("rejects weak or malformed input before touching the database", () => {
    expect(() =>
      validateInput({ ...base, REVIEW_PASSWORD: "short" }),
    ).toThrow();
    expect(() => validateInput({ ...base, REVIEW_EMAIL: "nope" })).toThrow();
    expect(() => validateInput({ ...base, REVIEW_PHONE: "12345" })).toThrow();
  });
});
