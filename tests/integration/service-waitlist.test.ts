import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { launchDatabase } from "../helpers/launch-database";
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type PermissionKey,
} from "@/config/permissions";
import { visibleNavigation } from "@/config/nav";

const guard = vi.fn(async () => ({}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/rbac", () => ({ requireSuperAdmin: () => guard() }));

let db: PGlite;
let server: PGLiteSocketServer;

beforeAll(async () => {
  db = await launchDatabase();
  await db.exec(`
    INSERT INTO admin.vendor_categories(id,name,slug,updated_at) VALUES('gym','Gym','gym',now())
    ON CONFLICT (slug) DO NOTHING;
    INSERT INTO admin.service_interests(id,category_id,contact_key,email,area,city,source)
    SELECT v.id, c.id, v.email, v.email, v.area, v.city, v.source
    FROM (VALUES
      ('1','a@x.com',NULL,'Pune','website'),
      ('2','b@x.com',NULL,'pune','website'),
      ('3','c@x.com','Baner, Pune, Maharashtra',NULL,'app')
    ) AS v(id,email,area,city,source)
    JOIN admin.vendor_categories c ON c.slug='gym';
  `);
  server = new PGLiteSocketServer({
    db,
    port: 0,
    host: "127.0.0.1",
    maxConnections: 10,
  });
  await server.start();
  process.env.DATABASE_URL = `postgresql://postgres:postgres@${server.getServerConn()}/postgres?sslmode=disable`;
  delete process.env.BACKEND_URL;
}, 60_000);
afterAll(async () => {
  await server.stop();
  await db.close();
});

const load = async (filters = {}) => {
  const { getServiceWaitlist } = await import(
    "@/server/actions/service-interests.actions"
  );
  return getServiceWaitlist(filters);
};

it("totals demand by service and area, ignoring letter case", async () => {
  const data = await load();
  expect(data.services.find((s) => s.slug === "gym")?.count).toBe(3);
  expect(data.areas[0]).toMatchObject({ service: "Gym", count: 2 });
  expect(data.entries.total).toBe(3);
  expect(data.entries.items[0].updatedAt).toBeInstanceOf(Date);
});

it("filters by location and service", async () => {
  expect((await load({ q: "baner", service: "gym" })).entries.total).toBe(1);
  expect((await load({ q: "%" })).entries.total).toBe(0);
  expect((await load({ service: "library" })).entries.total).toBe(0);
});

it("returns nothing to anyone but a super admin", async () => {
  guard.mockRejectedValueOnce(new Error("Super admin access required"));
  await expect(load()).rejects.toThrow("Super admin");
});

it("shows the menu entry to super admins only", () => {
  const has = (role: string, permissions: PermissionKey[]) =>
    visibleNavigation(permissions, [role]).some((i) => i.href === "/waitlist");
  expect(
    has(
      "SUPER_ADMIN",
      PERMISSIONS.map((p) => p.key),
    ),
  ).toBe(true);
  for (const role of ["ADMIN", "PARTNER_ADMIN", "SUPPORT"])
    expect(has(role, ROLE_PERMISSIONS[role] as PermissionKey[])).toBe(false);
});
