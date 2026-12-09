import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
it("migrates existing staff grants safely and can be applied idempotently", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE SCHEMA admin;
      CREATE TABLE admin.roles (id text PRIMARY KEY,name text UNIQUE);
      CREATE TABLE admin.permissions (id text PRIMARY KEY,key text UNIQUE,description text);
      CREATE TABLE admin.role_permissions (role_id text REFERENCES admin.roles,permission_id text REFERENCES admin.permissions,PRIMARY KEY(role_id,permission_id));
      INSERT INTO admin.roles VALUES ('employee','PARTNER_EMPLOYEE'),('owner','PARTNER_ADMIN'),('custom','CUSTOM');
      INSERT INTO admin.permissions VALUES ('edit','vendor.update','Edit listing');
      INSERT INTO admin.role_permissions VALUES ('employee','edit'),('owner','edit'),('custom','edit');`);
    const sql = readFileSync(
      "prisma/migrations/20261209120000_employee_payment_permissions/migration.sql",
      "utf8",
    );
    await db.exec(sql);
    await db.exec(sql);
    const { rows } = await db.query<{ role: string; permission: string }>(
      `SELECT r.name AS role,p.key AS permission FROM admin.role_permissions rp JOIN admin.roles r ON r.id=rp.role_id JOIN admin.permissions p ON p.id=rp.permission_id ORDER BY r.name,p.key`,
    );
    expect(
      rows
        .filter((r) => r.role === "PARTNER_EMPLOYEE")
        .map((r) => r.permission),
    ).toEqual(["payment.confirm", "payment.review"]);
    expect(
      rows.filter((r) => r.role === "PARTNER_ADMIN").map((r) => r.permission),
    ).toEqual(["payment.confirm", "payment.review", "vendor.update"]);
    expect(
      rows.filter((r) => r.role === "CUSTOM").map((r) => r.permission),
    ).toEqual(["vendor.update"]);
  } finally {
    await db.close();
  }
});
