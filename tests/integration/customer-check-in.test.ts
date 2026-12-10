import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { launchDatabase } from "../helpers/launch-database";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/imagekit", () => ({
  getSignedDocumentUrl: async () => "https://signed.test/photo",
}));
vi.mock("@/lib/rbac", () => ({
  requireVendorAccess: async () => ({ user: { id: "staff" } }),
}));

let db: PGlite;
let server: PGLiteSocketServer;
// One base time per test, so back-to-back slots share an exact boundary.
let base = Date.now();
const minutes = (n: number) => new Date(base + n * 60_000);

// Bookings are CANCELLED so the ledger trigger adds nothing; windows are set here.
async function booking(
  id: string,
  from: number,
  to: number,
  options: { parent?: string; paid?: boolean; seat?: string } = {},
) {
  const { parent = null, paid = true, seat = "seat-1" } = options;
  await db.query(
    `INSERT INTO admin.flex_bookings(id,user_id,vendor_id,plan_id,parent_id,seat_id,start_date,days,slot_start,slot_hours,amount,booking_code,status,updated_at)
     VALUES($1,'customer','vendor','plan',$2,$3,current_date,1,'10:00',4,100,$4,'CANCELLED',now())`,
    [id, parent, seat, `code-${id}`],
  );
  await db.query(
    `INSERT INTO admin.payment_orders(id,user_id,vendor_id,target_type,target_id,amount_paise,idempotency_key,request_hash,starts_at,expires_at,updated_at,status)
     VALUES($1,'customer','vendor','flex',$1,100,$1,'hash',now(),now()+interval '1 day',now(),$2)`,
    [id, paid ? "CAPTURED" : "CREATED"],
  );
  await window(id, from, to, seat);
}
const window = (id: string, from: number, to: number, seat = "seat-1") =>
  db.query(
    `INSERT INTO admin.seat_reservations(seat_id,source,source_id,"window") VALUES($1,'flex',$2,tstzrange($3,$4,'[)'))`,
    [seat, id, minutes(from), minutes(to)],
  );
const checkIn = async (id: string) => {
  const { checkInByCode } = await import("@/server/actions/attendance.actions");
  return checkInByCode(`code-${id}`);
};
const visits = async () =>
  (
    await db.query<{
      target_id: string;
      checked_out_at: Date | null;
      released_by: string | null;
    }>(
      `SELECT target_id,checked_out_at,released_by FROM admin.attendance_visits ORDER BY checked_in_at`,
    )
  ).rows;

beforeAll(async () => {
  db = await launchDatabase();
  // Prisma's pg adapter assumes a UTC session, as in the production image.
  await db.exec(`SET TIME ZONE 'UTC'`);
  await db.exec(`
    INSERT INTO admin.users(id,name,email,password_hash,updated_at) VALUES('staff','Employee','staff@test.invalid','hash',now());
    INSERT INTO admin.partners(id,name,created_by,updated_at) VALUES('partner','Partner','staff',now());
    INSERT INTO admin.vendor_categories(id,name,slug,launch_enabled,updated_at) VALUES('library','Library','library',true,now());
    INSERT INTO admin.vendors(id,name,slug,phone,category_id,partner_id,status,created_by,updated_at) VALUES('vendor','Test Library','test-library','9999999999','library','partner','PUBLISHED','staff',now());
    INSERT INTO admin.library_seat_types(id,vendor_id,name,total_count) VALUES('type','vendor','Standard',2);
    INSERT INTO admin.membership_plans(id,vendor_id,name,price,duration_value,duration_unit,daily_hours,daily_start,updated_at) VALUES('plan','vendor','Flex',100,1,'DAYS',4,'10:00',now());
    INSERT INTO admin.library_seats(id,vendor_id,seat_type_id,label,is_active) VALUES('seat-1','vendor','type','A1',true),('seat-2','vendor','type','A2',true);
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
}, 60000);
beforeEach(async () => {
  base = Date.now();
  await db.exec(
    `DELETE FROM admin.attendance_visits; DELETE FROM admin.seat_reservations; DELETE FROM admin.payment_orders; DELETE FROM admin.flex_bookings;`,
  );
});
afterAll(async () => {
  const { prisma } = await import("@/lib/prisma");
  await prisma.$disconnect();
  await server?.stop();
  await db?.close();
});

it("closes a forgotten visit and records today's check-in", async () => {
  await booking("daily", -30, 200);
  await window("daily", -24 * 60, -20 * 60);
  await db.query(
    `INSERT INTO admin.attendance_visits(id,vendor_id,user_id,target_id,service_date,checked_in_at,admitted_by) VALUES('old','vendor','customer','daily',current_date-1,$1,'staff')`,
    [minutes(-23 * 60)],
  );
  await checkIn("daily");
  const rows = await visits();
  expect(rows).toHaveLength(2);
  expect(rows[0].released_by).toBeNull();
  // Closed at yesterday's slot end, not at the moment of today's scan.
  expect(
    Math.abs(rows[0].checked_out_at!.getTime() - minutes(-20 * 60).getTime()),
  ).toBeLessThan(60_000);
  expect(rows[1].checked_out_at).toBeNull();
  await checkIn("daily");
  expect(await visits()).toHaveLength(2);
});

it("allows arrival up to 15 minutes early when the seat is free", async () => {
  await booking("early", 10, 200);
  await checkIn("early");
  expect(await visits()).toHaveLength(1);
});

it("rejects arrival that is too early or while the seat is in use", async () => {
  await booking("soon", 30, 200);
  await expect(checkIn("soon")).rejects.toThrow("time window");
  await booking("current", -60, 10, { seat: "seat-2" });
  await booking("next", 10, 200, { seat: "seat-2" });
  await expect(checkIn("next")).rejects.toThrow("still in use");
  expect(await visits()).toHaveLength(0);
});

it("treats a paid extension as part of the same stay", async () => {
  await booking("base", -120, -5);
  await booking("extra", -5, 60, { parent: "base" });
  // After the original slot ended, either QR still opens the one stay.
  await checkIn("base");
  await checkIn("extra");
  const rows = await visits();
  expect(rows).toHaveLength(1);
  expect(rows[0].target_id).toBe("base");
  const { prisma } = await import("@/lib/prisma");
  const { findStayWindow, stayFamily } = await import("@/lib/visit-window");
  const family = await stayFamily(prisma, "extra");
  const stay = await findStayWindow(prisma, family.ids, new Date());
  expect(family.rootId).toBe("base");
  expect(Math.abs(stay!.endsAt.getTime() - minutes(60).getTime())).toBeLessThan(
    60_000,
  );
});

it("does not extend time for an unpaid extension", async () => {
  await booking("lapsed", -120, -5);
  await booking("unpaid", -5, 60, { parent: "lapsed", paid: false });
  await expect(checkIn("lapsed")).rejects.toThrow("time window");
});

it("tells the employee the next action and lists who is inside", async () => {
  const { getVisitState, listInsideNow } =
    await import("@/server/actions/employee-visits.actions");
  const { checkOutVisit } = await import("@/server/actions/attendance.actions");
  await booking("due", -120, 10);
  await booking("after", 10, 120);
  await booking("long", -30, 200, { seat: "seat-2" });
  await booking("more", 200, 260, { seat: "seat-2", parent: "long" });

  expect((await getVisitState("code-due", "vendor")).action).toBe("check-in");
  await expect(getVisitState("code-due", "other")).rejects.toThrow(
    "another outlet",
  );
  await checkIn("long");
  await checkIn("due");
  expect((await getVisitState("code-due", "vendor")).action).toBe("check-out");

  const { visits: inside } = await listInsideNow("vendor");
  // Most urgent first; the extension pushes the other customer's end time out.
  expect(inside.map((v) => v.seat)).toEqual(["A1", "A2"]);
  const left = (end: Date | null) =>
    Math.round((end!.getTime() - Date.now()) / 60_000);
  expect(left(inside[0].endsAt)).toBe(10);
  expect(left(inside[1].endsAt)).toBe(260);
  expect(left(inside[0].nextBookingAt)).toBe(10);
  expect(inside[1].nextBookingAt).toBeNull();

  await checkOutVisit(inside[0].visitId);
  expect((await listInsideNow("vendor")).visits).toHaveLength(1);
});

it("sends unpaid bookings to verification instead of check-in", async () => {
  const { getVisitState } =
    await import("@/server/actions/employee-visits.actions");
  await booking("cash", -10, 100, { paid: false });
  expect(await getVisitState("code-cash", "vendor")).toEqual({
    action: "verify",
  });
});

it("lists today's missing arrivals and searches by name or phone", async () => {
  const { listExpectedToday } =
    await import("@/server/actions/employee-visits.actions");
  // Fixed offsets stay within the outlet's day only if midnight is far enough.
  await db.exec(
    `UPDATE admin.vendors SET time_zone=(SELECT name FROM pg_timezone_names
      WHERE name LIKE 'Etc/GMT%' AND extract(hour FROM now() AT TIME ZONE name)=10 LIMIT 1) WHERE id='vendor'`,
  );
  await booking("here", -60, 120);
  await booking("later", 120, 240);
  await booking("unpaid", -30, 120, { seat: "seat-2", paid: false });
  await booking("ext", 240, 300, { parent: "later" });
  await booking("gone", -300, -200, { seat: "seat-2" });
  await db.exec(
    `INSERT INTO admin.booking_customer_snapshots(target_id,user_id,full_name,phone,education,purpose,requirements,phone_verified_at,verification_method) VALUES
      ('here','customer','Rahul Sharma','+91 98765 43210','','','',now(),'otp'),
      ('later','customer','Priya Nair','+91 91234 55555','','','',now(),'otp')
     ON CONFLICT(target_id) DO NOTHING`,
  );
  const names = async (search?: string) =>
    (await listExpectedToday("vendor", search)).customers.map((c) => [
      c.code,
      c.status,
    ]);

  expect(await names()).toEqual([
    ["code-here", "ready"],
    ["code-unpaid", "verify"],
    ["code-later", "early"],
  ]);
  expect(await names("rahul")).toEqual([["code-here", "ready"]]);
  expect(await names("98765 432")).toEqual([["code-here", "ready"]]);
  expect(await names("5555")).toEqual([["code-later", "early"]]);
  expect(await names("nobody")).toEqual([]);
  expect(await names("%")).toEqual([]);
  const [first] = (await listExpectedToday("vendor", "rahul")).customers;
  expect(first.phoneEnding).toBe("3210");
  expect(JSON.stringify(first)).not.toContain("98765");

  await checkIn("here");
  expect(await names("rahul")).toEqual([]);
});
