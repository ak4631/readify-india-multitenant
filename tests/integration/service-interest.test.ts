import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { launchDatabase } from "../helpers/launch-database";

const customer = "11111111-1111-4111-8111-111111111111";
let db: PGlite;

vi.mock("server-only", () => ({}));
vi.mock("@/lib/customer-auth", () => ({
  CustomerAuthError: class extends Error {},
  assertCustomAuth: () => {},
  throttleAuth: async () => {},
  authenticateCustomerToken: async (token: string) => {
    if (token !== "good") throw new Error("Not authenticated");
    return { id: customer };
  },
}));
// Runs the module's real SQL against the migrated database.
vi.mock("@/lib/prisma", () => {
  const run = async (parts: TemplateStringsArray, ...values: unknown[]) =>
    db.query(
      parts.reduce((sql, part, i) => `${sql}$${i}${part}`),
      values,
    );
  return {
    prisma: {
      $queryRaw: async (p: TemplateStringsArray, ...v: unknown[]) =>
        (await run(p, ...v)).rows,
      $executeRaw: async (p: TemplateStringsArray, ...v: unknown[]) =>
        (await run(p, ...v)).affectedRows,
    },
  };
});

beforeAll(async () => {
  db = await launchDatabase();
  await db.exec(`
    INSERT INTO admin.vendor_categories(id,name,slug,updated_at) VALUES
      ('gym','Gym test','gym',now()),('cowork','Cowork test','co-working-space',now())
    ON CONFLICT (slug) DO NOTHING;
    INSERT INTO auth.users(id,email) VALUES('${customer}','Asha@Example.com');
  `);
}, 60_000);
afterAll(() => db.close());
beforeEach(async () => {
  await db.exec(
    "DELETE FROM admin.service_interests; DELETE FROM admin.request_throttles",
  );
});

async function post(body: unknown, token?: string) {
  const { POST } = await import("@/app/api/customer/service-interest/route");
  return POST(
    new Request("http://test/api/customer/service-interest", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}
const rows = async () =>
  (
    await db.query<Record<string, unknown>>(
      "SELECT * FROM admin.service_interests ORDER BY created_at",
    )
  ).rows;

it("records a website visitor once and ignores anonymous overwrites", async () => {
  const body = { service: "gym", email: " Ravi@Example.com ", city: "Pune" };
  const first = await post(body);
  expect(first.status).toBe(200);
  expect(first.headers.get("access-control-allow-origin")).toBe("*");
  expect((await post({ ...body, city: "Delhi" })).status).toBe(200);
  expect(await rows()).toMatchObject([
    { email: "ravi@example.com", city: "Pune", source: "website" },
  ]);
});

it("treats differently typed phone numbers as one person", async () => {
  await post({ service: "gym", phone: "+91 98765-43210", pincode: "411045" });
  await post({ service: "gym", phone: "9876543210", pincode: "411045" });
  expect(await rows()).toMatchObject([{ phone: "9876543210" }]);
});

it("uses the account email for app customers and lets them move", async () => {
  await post(
    { service: "co_working_space", latitude: 18.5, longitude: 73.8 },
    "good",
  );
  await post(
    { service: "co_working_space", area: "Baner, Pune", email: "x@y.com" },
    "good",
  );
  expect(await rows()).toMatchObject([
    {
      email: "asha@example.com",
      customer_id: customer,
      area: "Baner, Pune",
      latitude: null,
      source: "app",
    },
  ]);
});

it.each([
  [{ service: "gym", city: "Pune" }],
  [{ service: "gym", email: "a@b.com" }],
  [{ service: "spa", email: "a@b.com", city: "Pune" }],
  [{ service: "gym", email: "a@b.com", latitude: 18 }],
  ["not json"],
])("rejects %j", async (body) => {
  expect((await post(body)).status).toBe(400);
  expect(await rows()).toHaveLength(0);
});

it("rejects a bad token and limits repeated anonymous requests", async () => {
  const body = { service: "gym", email: "a@b.com", city: "Pune" };
  expect((await post(body, "bad")).status).toBe(401);
  for (let i = 0; i < 10; i++) expect((await post(body)).status).toBe(200);
  expect((await post(body)).status).toBe(429);
});
