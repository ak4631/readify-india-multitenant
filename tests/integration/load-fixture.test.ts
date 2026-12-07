import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { describe, it, expect } from "vitest";
import { migrationSql } from "../../backend/database/migration-sql.mjs";
import {
  buildFixtureSql,
  buildCleanupSql,
} from "../../scripts/build-load-fixture.mjs";

const source = {
  vendors: [
    {
      id: "source",
      name: "Library ' example $fixture$",
      description: "Source description",
      status: "PUBLISHED",
      category_slug: "library",
      time_zone: "Asia/Kolkata",
    },
  ],
  addresses: [
    {
      vendor_id: "source",
      address_line_1: "Source road",
      city: "Pune",
      state: "Maharashtra",
      pincode: "411001",
      latitude: "18.5204",
      longitude: "73.8567",
    },
  ],
  plans: [
    {
      vendor_id: "source",
      name: "Monthly",
      price: "1500.00",
      duration_value: 1,
      duration_unit: "MONTHS",
      daily_hours: 8,
      daily_start: "08:00",
      status: "ACTIVE",
    },
  ],
  facilities: [{ vendor_id: "source", name: "WiFi" }],
  media: [
    {
      vendor_id: "source",
      media_url: "https://example.com/test.jpg",
      media_type: "IMAGE",
      is_primary: true,
      sort_order: 0,
    },
  ],
};

describe("Supabase-based load fixture", () => {
  it("loads consistent records, skips a complete rerun and cleans up without changing the admin", async () => {
    const db = new PGlite({ extensions: { btree_gist } });
    try {
      await db.exec(readFileSync("backend/database/bootstrap.sql", "utf8"));
      for (const name of readdirSync("prisma/migrations")
        .filter((n) => /^\d{14}_/.test(n))
        .sort()) {
        await db.exec(
          migrationSql(
            name,
            readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8"),
          ),
        );
      }
      await db.exec(`
        INSERT INTO admin.users(id,name,email,password_hash,updated_at) VALUES('existing-admin','Admin','admin@test.invalid','unchanged',now());
        INSERT INTO admin.roles(id,name,updated_at) VALUES('super','SUPER_ADMIN',now());
        INSERT INTO admin.user_roles(user_id,role_id) VALUES('existing-admin','super');
        INSERT INTO admin.vendor_categories(id,name,slug,launch_enabled,updated_at) VALUES('library','Library','library',true,now());
        INSERT INTO admin.facilities(id,name) VALUES('wifi','WiFi');
      `);
      const sql = buildFixtureSql(source);
      await db.exec(sql);
      const counts = async () =>
        (
          await db.query<{
            listings: number;
            bookings: number;
            customers: number;
            payments: number;
          }>(`
        SELECT (SELECT count(*)::int FROM admin.vendors) AS listings,
          (SELECT count(*)::int FROM admin.bookings) AS bookings,
          (SELECT count(*)::int FROM public.profiles) AS customers,
          (SELECT count(*)::int FROM admin.payment_orders) AS payments
      `)
        ).rows[0];
      expect(await counts()).toEqual({
        listings: 100,
        bookings: 1000,
        customers: 100,
        payments: 1000,
      });
      expect(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM public.published_listings",
          )
        ).rows[0],
      ).toEqual({ n: 100 });
      expect(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM customer_auth.credentials",
          )
        ).rows[0],
      ).toEqual({ n: 0 });
      expect(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM admin.payment_orders WHERE payment_method<>'OFFLINE' OR gateway_order_id IS NOT NULL",
          )
        ).rows[0],
      ).toEqual({ n: 0 });
      await db.exec(sql);
      expect(await counts()).toEqual({
        listings: 100,
        bookings: 1000,
        customers: 100,
        payments: 1000,
      });
      await db.exec(buildCleanupSql());
      expect(await counts()).toEqual({
        listings: 0,
        bookings: 0,
        customers: 0,
        payments: 0,
      });
      expect(
        (
          await db.query(
            "SELECT password_hash FROM admin.users WHERE id='existing-admin'",
          )
        ).rows[0],
      ).toEqual({ password_hash: "unchanged" });
      expect(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM admin.seat_reservations",
          )
        ).rows[0],
      ).toEqual({ n: 0 });
    } finally {
      await db.close();
    }
  }, 60000);
  it("rejects source snapshots without a published library template", () => {
    expect(() => buildFixtureSql({ vendors: [] })).toThrow(
      "No source listings",
    );
    expect(() =>
      buildFixtureSql({
        vendors: [{ status: "DRAFT", category_slug: "library" }],
      }),
    ).toThrow("published library");
  });
});
