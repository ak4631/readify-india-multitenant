"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  requirePermission,
  requireVendorAccess,
  resolveDataScope,
} from "@/lib/rbac";
import { requireOwner } from "@/lib/require-owner";
import { PublicActionError } from "@/lib/public-action-error";
import { writeAuditLog } from "@/lib/audit";

async function requireEmployee() {
  const session = await requirePermission("payment.review");
  if (!session.user.roles.includes("PARTNER_EMPLOYEE"))
    throw new PublicActionError("Attendance is for employee accounts");
  // Rejects deactivated users and organisations whose token is still valid.
  await resolveDataScope(session);
  return session;
}

type AttendanceRow = {
  id: string;
  vendorId: string;
  vendorName: string;
  checkedInAt: Date;
  checkedOutAt: Date | null;
};

async function local_getMyAttendance() {
  const session = await requireEmployee();
  // Open record (even from an earlier day) plus today's records at the outlet's local date.
  const rows = await prisma.$queryRaw<AttendanceRow[]>`
    SELECT a.id,a.vendor_id AS "vendorId",v.name AS "vendorName",
      a.checked_in_at AS "checkedInAt",a.checked_out_at AS "checkedOutAt"
    FROM admin.staff_attendance a JOIN admin.vendors v ON v.id=a.vendor_id
    WHERE a.user_id=${session.user.id} AND (a.checked_out_at IS NULL
      OR (a.checked_in_at AT TIME ZONE v.time_zone)::date=(now() AT TIME ZONE v.time_zone)::date)
    ORDER BY a.checked_in_at DESC LIMIT 20`;
  return { open: rows.find((row) => !row.checkedOutAt) ?? null, today: rows };
}

async function local_checkInStaff(vendorId: string) {
  await requireEmployee();
  const id = z.string().min(1).max(100).parse(vendorId);
  const session = await requireVendorAccess(id, "payment.review");
  await prisma.$transaction(async (tx) => {
    // Serialises double taps for this employee.
    await tx.$queryRaw`SELECT id FROM admin.users WHERE id=${session.user.id} FOR UPDATE`;
    const open = await tx.staffAttendance.findFirst({
      where: { userId: session.user.id, checkedOutAt: null },
    });
    if (open) {
      if (open.vendorId === id) return;
      throw new PublicActionError("Check out of your other outlet first.");
    }
    const record = await tx.staffAttendance.create({
      data: { userId: session.user.id, vendorId: id },
    });
    await writeAuditLog(tx, {
      userId: session.user.id,
      action: "STAFF_CHECK_IN",
      entityType: "staff_attendance",
      entityId: record.id,
      newValue: { vendorId: id },
    });
  });
  revalidatePath("/team/attendance");
}

// No outlet check: employees must be able to close a shift after access changes.
async function local_checkOutStaff() {
  const session = await requireEmployee();
  await prisma.$transaction(async (tx) => {
    const open = await tx.staffAttendance.findFirst({
      where: { userId: session.user.id, checkedOutAt: null },
    });
    if (!open) return;
    await tx.staffAttendance.updateMany({
      where: { id: open.id, checkedOutAt: null },
      data: { checkedOutAt: new Date() },
    });
    await writeAuditLog(tx, {
      userId: session.user.id,
      action: "STAFF_CHECK_OUT",
      entityType: "staff_attendance",
      entityId: open.id,
      newValue: { vendorId: open.vendorId },
    });
  });
  revalidatePath("/team/attendance");
}

async function local_listStaffAttendance(input: {
  date: string;
  vendorId?: string;
}) {
  const { partnerId } = await requireOwner();
  const data = z
    .object({ date: z.iso.date(), vendorId: z.string().max(100).optional() })
    .parse(input);
  const outlets = await prisma.vendor.findMany({
    where: { partnerId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const records = await prisma.$queryRaw<
    (AttendanceRow & { employeeName: string; timeZone: string })[]
  >`
    SELECT a.id,u.name AS "employeeName",v.id AS "vendorId",v.name AS "vendorName",v.time_zone AS "timeZone",
      a.checked_in_at AS "checkedInAt",a.checked_out_at AS "checkedOutAt"
    FROM admin.staff_attendance a
    JOIN admin.users u ON u.id=a.user_id
    JOIN admin.vendors v ON v.id=a.vendor_id
    WHERE v.partner_id=${partnerId}
      AND (${data.vendorId || null}::text IS NULL OR v.id=${data.vendorId || null})
      AND (a.checked_in_at AT TIME ZONE v.time_zone)::date=${data.date}::date
    ORDER BY a.checked_in_at,a.id LIMIT 500`;
  return { outlets, records };
}

export async function getMyAttendance(
  ...args: Parameters<typeof local_getMyAttendance>
): Promise<Awaited<ReturnType<typeof local_getMyAttendance>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_getMyAttendance>>>(
      "staff-attendance.actions.getMyAttendance",
      args,
    );
  }
  return local_getMyAttendance(...args);
}

export async function checkInStaff(
  ...args: Parameters<typeof local_checkInStaff>
): Promise<Awaited<ReturnType<typeof local_checkInStaff>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_checkInStaff>>>(
      "staff-attendance.actions.checkInStaff",
      args,
    );
  }
  return local_checkInStaff(...args);
}

export async function checkOutStaff(
  ...args: Parameters<typeof local_checkOutStaff>
): Promise<Awaited<ReturnType<typeof local_checkOutStaff>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_checkOutStaff>>>(
      "staff-attendance.actions.checkOutStaff",
      args,
    );
  }
  return local_checkOutStaff(...args);
}

export async function listStaffAttendance(
  ...args: Parameters<typeof local_listStaffAttendance>
): Promise<Awaited<ReturnType<typeof local_listStaffAttendance>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_listStaffAttendance>>>(
      "staff-attendance.actions.listStaffAttendance",
      args,
    );
  }
  return local_listStaffAttendance(...args);
}
