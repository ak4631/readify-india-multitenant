import { afterAll, beforeAll, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import type { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { launchDatabase } from "../helpers/launch-database";

vi.mock("server-only", () => ({}));

let db: PGlite;
let server: PGLiteSocketServer;
const login = async () => {
  const { signInEmployee } = await import("@/lib/employee-sessions");
  const result = await signInEmployee("staff@test.invalid", "secret", true);
  return (result as { refreshToken: string }).refreshToken;
};

beforeAll(async () => {
  db = await launchDatabase();
  await db.query(
    `INSERT INTO admin.users(id,name,email,password_hash,updated_at) VALUES('staff','Employee','staff@test.invalid',$1,now())`,
    [await bcrypt.hash("secret", 4)],
  );
  await db.exec(`
    INSERT INTO admin.partners(id,name,created_by,updated_at) VALUES('partner','Partner','staff',now());
    UPDATE admin.users SET partner_id='partner' WHERE id='staff';
    INSERT INTO admin.roles(id,name,updated_at) VALUES('employee-role','PARTNER_EMPLOYEE',now()) ON CONFLICT(name) DO NOTHING;
    INSERT INTO admin.user_roles(user_id,role_id) SELECT 'staff',id FROM admin.roles WHERE name='PARTNER_EMPLOYEE';
  `);
  server = new PGLiteSocketServer({
    db,
    port: 0,
    host: "127.0.0.1",
    maxConnections: 10,
  });
  await server.start();
  process.env.DATABASE_URL = `postgresql://postgres:postgres@${server.getServerConn()}/postgres?sslmode=disable`;
  process.env.EMPLOYEE_MOBILE_SECRET = "x".repeat(40);
  delete process.env.BACKEND_URL;
}, 60000);
afterAll(async () => {
  const { prisma } = await import("@/lib/prisma");
  await prisma.$disconnect();
  await server?.stop();
  await db?.close();
});

it("gives older app builds the long token and no refresh token", async () => {
  const { signInEmployee } = await import("@/lib/employee-sessions");
  const result = await signInEmployee("staff@test.invalid", "secret", false);
  expect(result).not.toHaveProperty("refreshToken");
  expect(result!.expiresAt - Date.now()).toBeGreaterThan(7 * 3600_000);
});

it("issues a short access token and rotates the refresh token", async () => {
  const { refreshEmployeeSession } = await import("@/lib/employee-sessions");
  const { verifyEmployeeMobileToken } =
    await import("@/lib/employee-mobile-auth");
  const first = await login();
  const next = await refreshEmployeeSession(first);
  expect(next!.refreshToken).not.toBe(first);
  expect(next!.expiresAt - Date.now()).toBeLessThanOrEqual(15 * 60_000);
  expect(verifyEmployeeMobileToken(next!.token)?.id).toBe("staff");
  // Replaying the spent token kills the session, including the newer token.
  expect(await refreshEmployeeSession(first)).toBeNull();
  expect(await refreshEmployeeSession(next!.refreshToken)).toBeNull();
});

it("ends the session on logout, password change or deactivation", async () => {
  const { refreshEmployeeSession, signOutEmployee } =
    await import("@/lib/employee-sessions");
  const loggedOut = await login();
  await signOutEmployee(loggedOut);
  expect(await refreshEmployeeSession(loggedOut)).toBeNull();

  const beforeReset = await login();
  await db.query(`UPDATE admin.users SET password_hash=$1 WHERE id='staff'`, [
    await bcrypt.hash("changed", 4),
  ]);
  expect(await refreshEmployeeSession(beforeReset)).toBeNull();

  await db.query(`UPDATE admin.users SET password_hash=$1 WHERE id='staff'`, [
    await bcrypt.hash("secret", 4),
  ]);
  const beforeDeactivation = await login();
  await db.exec(`UPDATE admin.users SET status='SUSPENDED' WHERE id='staff'`);
  expect(await refreshEmployeeSession(beforeDeactivation)).toBeNull();
});
