"use server";

import { PublicActionError } from "@/lib/public-action-error";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireVendorAccess } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import {
  EARLY_ARRIVAL_MINUTES,
  findStayWindow,
  stayFamily,
} from "@/lib/visit-window";

async function local_checkInByCode(code: string, vendorId?: string) {
  const value = z.string().trim().min(3).max(100).parse(code);
  const references = await prisma.$queryRaw<
    { id: string; vendorId: string; userId: string }[]
  >`
    SELECT id,vendor_id AS "vendorId",user_id AS "userId" FROM admin.bookings WHERE booking_code=${value}
    UNION ALL SELECT id,vendor_id,user_id FROM admin.flex_bookings WHERE booking_code=${value}
    UNION ALL SELECT id,vendor_id,user_id FROM admin.subscriptions WHERE 'subscription:'||id=${value} OR id=${value}`;
  const target = references[0];
  if (!target) throw new PublicActionError("Booking code not found");
  if (vendorId && target.vendorId !== vendorId)
    throw new PublicActionError("Booking is assigned to another outlet");
  const session = await requireVendorAccess(target.vendorId, "payment.confirm");
  await prisma.$transaction(async (tx) => {
    // An extension's QR opens the same stay as the original booking.
    const family = await stayFamily(tx, target.id);
    await tx.$queryRaw`SELECT id FROM admin.payment_orders WHERE target_id=${family.rootId} FOR UPDATE`;
    const order = await tx.paymentOrder.findUnique({
      where: { targetId: family.rootId },
    });
    if (!order || order.status !== "CAPTURED")
      throw new PublicActionError(
        "Payment has not been verified for this booking",
      );
    if (
      order.verificationRequired &&
      !(await tx.membershipCard.findUnique({ where: { orderId: order.id } }))
    )
      throw new PublicActionError(
        "Complete customer verification and membership activation first.",
      );
    const published = await tx.$queryRaw<{ timeZone: string }[]>`
      SELECT v.time_zone AS "timeZone" FROM admin.vendors v
      JOIN public.published_listings listing ON listing.id=v.id WHERE v.id=${target.vendorId}`;
    const now = new Date();
    const stay = published.length
      ? await findStayWindow(tx, family.ids, now)
      : null;
    if (!stay)
      throw new PublicActionError(
        "This booking is not valid for the current time window",
      );
    if (now < stay.startsAt) {
      const occupied = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM admin.seat_reservations WHERE seat_id=${stay.seatId}
          AND "window" @> ${now}::timestamptz AND NOT source_id=ANY(${family.ids}::text[]) LIMIT 1`;
      if (occupied.length)
        throw new PublicActionError(
          "The seat is still in use. Check in when the slot starts.",
        );
    }
    const open = await tx.attendanceVisit.findFirst({
      where: { targetId: { in: family.ids }, checkedOutAt: null },
    });
    if (open) {
      const earliest = stay.startsAt.getTime() - EARLY_ARRIVAL_MINUTES * 60_000;
      if (open.checkedInAt.getTime() >= earliest) return;
      // Left open from an earlier slot: close it at that slot's end. A missing
      // releasedBy marks it as never checked out by an employee.
      const previous = await findStayWindow(tx, family.ids, open.checkedInAt);
      await tx.attendanceVisit.update({
        where: { id: open.id },
        data: { checkedOutAt: previous?.endsAt ?? open.checkedInAt },
      });
    }
    const visit = await tx.attendanceVisit.create({
      data: {
        vendorId: target.vendorId,
        userId: target.userId,
        targetId: family.rootId,
        serviceDate: new Date(
          (now < stay.startsAt ? stay.startsAt : now).toLocaleDateString(
            "en-CA",
            { timeZone: published[0].timeZone },
          ),
        ),
        admittedBy: session.user.id,
      },
    });
    await writeAuditLog(tx, {
      userId: session.user.id,
      action: "CHECK_IN",
      entityType: "attendance",
      entityId: visit.id,
    });
  });
  revalidatePath("/customers");
  revalidatePath("/bookings");
  revalidatePath("/service-management");
}

async function local_checkOutVisit(visitId: string) {
  const visit = await prisma.attendanceVisit.findUniqueOrThrow({
    where: { id: visitId },
  });
  const session = await requireVendorAccess(visit.vendorId, "payment.confirm");
  await prisma.$transaction(async (tx) => {
    const result = await tx.attendanceVisit.updateMany({
      where: { id: visitId, checkedOutAt: null },
      data: { checkedOutAt: new Date(), releasedBy: session.user.id },
    });
    if (result.count)
      await writeAuditLog(tx, {
        userId: session.user.id,
        action: "CHECK_OUT",
        entityType: "attendance",
        entityId: visitId,
      });
  });
  revalidatePath("/customers");
  revalidatePath("/bookings");
  revalidatePath("/service-management");
}

export async function checkInByCode(
  ...args: Parameters<typeof local_checkInByCode>
): Promise<Awaited<ReturnType<typeof local_checkInByCode>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_checkInByCode>>>(
      "attendance.actions.checkInByCode",
      args,
    );
  }
  return local_checkInByCode(...args);
}

export async function checkOutVisit(
  ...args: Parameters<typeof local_checkOutVisit>
): Promise<Awaited<ReturnType<typeof local_checkOutVisit>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_checkOutVisit>>>(
      "attendance.actions.checkOutVisit",
      args,
    );
  }
  return local_checkOutVisit(...args);
}
