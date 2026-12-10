import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { launchDatabase } from "../helpers/launch-database";

const session = vi.hoisted(() => ({
  user: { id: "staff", roles: ["PARTNER_EMPLOYEE"] },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/rbac", () => ({
  requirePermission: async () => session,
  requireVendorAccess: async () => session,
  resolveDataScope: async () => ({ kind: "partner", partnerId: "partner" }),
  getAccessibleVendorIds: async () => null,
}));
vi.mock("@/lib/imagekit", () => ({
  uploadMembershipPhoto: async () => ({ path: "/private/selfie", fileId: "f" }),
  deleteVendorPhoto: async () => {},
  getSignedDocumentUrl: async () => "https://signed.test/photo",
}));

const customer = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const third = "33333333-3333-4333-8333-333333333333";
let db: PGlite;
let server: PGLiteSocketServer;

// A customer can hold only one subscription per library, so each case has its own.
async function purchase(orderId: string, start: string, buyer = customer) {
  await db.exec(`SELECT set_config('request.jwt.claim.sub','${buyer}',false)`);
  const reserved = await db.query<{ target_id: string }>(
    `SELECT * FROM admin.reserve_purchase('subscription','vendor','monthly','${start}',NULL,NULL,NULL)`,
  );
  const target = reserved.rows[0].target_id;
  await db.query(
    `INSERT INTO admin.payment_orders(id,user_id,vendor_id,target_type,target_id,amount_paise,idempotency_key,request_hash,starts_at,expires_at,updated_at,payment_method,verification_required,membership_months)
     VALUES($1,$2,'vendor','subscription',$3,100600,$1,'hash',$4,now()+interval '1 day',now(),'OFFLINE',true,1)`,
    [orderId, buyer, target, start],
  );
  return target;
}

function verification(target: string) {
  const form = new FormData();
  form.set("targetId", target);
  form.set("customerVerified", "on");
  form.set("paymentReceived", "on");
  form.set(
    "selfie",
    new File([new Uint8Array([255, 216, 255, 224])], "selfie.jpg", {
      type: "image/jpeg",
    }),
  );
  return form;
}

const row = async <T>(sql: string) => (await db.query<T>(sql)).rows[0];
const asOwner = () => {
  session.user = { id: "owner", roles: ["PARTNER_ADMIN"] };
};
const asEmployee = () => {
  session.user = { id: "staff", roles: ["PARTNER_EMPLOYEE"] };
};

describe("admin approval and staff attendance on a real database", () => {
  beforeAll(async () => {
    db = await launchDatabase();
    await db.exec(`
      INSERT INTO public.profiles(id,full_name) VALUES('${customer}','Verified Customer'),('${second}','Second'),('${third}','Third');
      INSERT INTO admin.users(id,name,email,password_hash,updated_at) VALUES
        ('staff','Employee','staff@test.invalid','hash',now()),('owner','Owner','owner@test.invalid','hash',now());
      INSERT INTO admin.partners(id,name,created_by,updated_at) VALUES('partner','Partner','owner',now());
      INSERT INTO admin.vendor_categories(id,name,slug,launch_enabled,updated_at) VALUES('library','Library','library',true,now());
      INSERT INTO admin.vendors(id,name,slug,phone,category_id,partner_id,status,created_by,updated_at) VALUES('vendor','Test Library','test-library','9999999999','library','partner','PUBLISHED','owner',now());
      INSERT INTO admin.library_seat_types(id,vendor_id,name,total_count) VALUES('type','vendor','Standard',5);
      INSERT INTO admin.vendor_schedules(id,vendor_id,day_of_week,open_time,close_time,is_closed)
      SELECT 'schedule-'||d,'vendor',d::admin."DayOfWeek",'06:00','22:00',false FROM unnest(ARRAY['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']) d;
      INSERT INTO admin.membership_plans(id,vendor_id,name,price,duration_value,duration_unit,daily_hours,daily_start,updated_at) VALUES('monthly','vendor','Monthly',1000,1,'MONTHS',4,'10:00',now());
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
  afterAll(async () => {
    const { prisma } = await import("@/lib/prisma");
    await prisma.$disconnect();
    await server?.stop();
    await db?.close();
  });

  it("issues the pass immediately when approval is off", async () => {
    asEmployee();
    const target = await purchase("direct", "2035-01-01");
    const { activateMembership } =
      await import("@/server/actions/membership-activation.actions");
    await expect(activateMembership(verification(target))).resolves.toEqual({
      pendingApproval: false,
    });
    expect(
      await row(
        `SELECT 1 FROM admin.membership_card_details WHERE order_id='direct'`,
      ),
    ).toBeDefined();
  });

  it("hides the pass until the partner admin approves", async () => {
    const { setOutletApproval, getMemberApprovals, decideMemberApproval } =
      await import("@/server/actions/member-approvals.actions");
    const {
      activateMembership,
      reviewMembershipBooking,
      listEmployeeConfirmations,
    } = await import("@/server/actions/membership-activation.actions");
    asOwner();
    await setOutletApproval("vendor", true);
    asEmployee();
    const target = await purchase("held", "2035-03-01", second);
    await expect(activateMembership(verification(target))).resolves.toEqual({
      pendingApproval: true,
    });
    expect(
      await row(`SELECT 1 FROM admin.membership_cards WHERE order_id='held'`),
    ).toBeUndefined();
    expect(
      await row(
        `SELECT s.status,o.status AS payment FROM admin.subscriptions s JOIN admin.payment_orders o ON o.target_id=s.id WHERE o.id='held'`,
      ),
    ).toEqual({ status: "PENDING", payment: "CAPTURED" });
    expect((await reviewMembershipBooking(target)).approvalStatus).toBe(
      "PENDING",
    );
    expect((await listEmployeeConfirmations())[0].status).toBe("PENDING");
    const { readCustomerHistory } = await import("@/lib/customer-history");
    const history = (await readCustomerHistory(second, {
      kind: "subscriptions",
      limit: 50,
      offset: 0,
    })) as { id: string; approval_pending: boolean }[];
    expect(history.find((entry) => entry.id === target)?.approval_pending).toBe(
      true,
    );

    await expect(
      decideMemberApproval({ orderId: "held", decision: "approve" }),
    ).rejects.toThrow("Partner admin");
    asOwner();
    expect(
      (await getMemberApprovals()).pending.map((item) => item.orderId),
    ).toEqual(["held"]);
    await decideMemberApproval({ orderId: "held", decision: "approve" });
    expect(
      await row(
        `SELECT status,verified_by FROM admin.membership_card_details WHERE order_id='held'`,
      ),
    ).toEqual({ status: "SCHEDULED", verified_by: "Employee" });
    await expect(
      decideMemberApproval({
        orderId: "held",
        decision: "reject",
        reason: "late",
      }),
    ).rejects.toThrow("already");
  });

  it("cancels the booking and issues no pass on rejection", async () => {
    const { decideMemberApproval, getMemberApprovals } =
      await import("@/server/actions/member-approvals.actions");
    const { activateMembership } =
      await import("@/server/actions/membership-activation.actions");
    asEmployee();
    const target = await purchase("refused", "2035-05-01", third);
    await activateMembership(verification(target));
    asOwner();
    await decideMemberApproval({
      orderId: "refused",
      decision: "reject",
      reason: "Details do not match",
    });
    expect(
      await row(
        `SELECT o.status AS payment,o.cancelled_at IS NOT NULL AS cancelled,s.status FROM admin.payment_orders o JOIN admin.subscriptions s ON s.id=o.target_id WHERE o.id='refused'`,
      ),
    ).toEqual({ payment: "CANCELLED", cancelled: true, status: "CANCELLED" });
    expect(
      await row(
        `SELECT 1 FROM admin.membership_cards WHERE order_id='refused'`,
      ),
    ).toBeUndefined();
    expect((await getMemberApprovals()).pending).toHaveLength(0);
  });

  it("records one open shift per employee and lists it for the owner", async () => {
    const {
      checkInStaff,
      checkOutStaff,
      getMyAttendance,
      listStaffAttendance,
    } = await import("@/server/actions/staff-attendance.actions");
    asEmployee();
    await checkInStaff("vendor");
    await checkInStaff("vendor");
    expect((await getMyAttendance()).today).toHaveLength(1);
    expect((await getMyAttendance()).open?.vendorName).toBe("Test Library");
    await checkOutStaff();
    await checkOutStaff();
    expect((await getMyAttendance()).open).toBeNull();
    await expect(listStaffAttendance({ date: "2035-01-01" })).rejects.toThrow(
      "Partner admin",
    );
    asOwner();
    const { today } = (await row<{ today: string }>(
      `SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today`,
    ))!;
    const listed = await listStaffAttendance({ date: today });
    expect(listed.records).toHaveLength(1);
    expect(listed.records[0].checkedOutAt).toBeInstanceOf(Date);
  });
});
