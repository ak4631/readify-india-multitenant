"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOwner } from "@/lib/require-owner";
import { requireVendorAccess } from "@/lib/rbac";
import { PublicActionError } from "@/lib/public-action-error";
import { writeAuditLog } from "@/lib/audit";
import { getSignedDocumentUrl } from "@/lib/imagekit";
import { cancelPaidPurchase } from "@/lib/payments";
import { lookupBookingCustomerSnapshots } from "@/lib/booking-customer-snapshots";
import {
  assertActivatable,
  assertEligible,
  issueMembership,
} from "@/lib/membership-issue";

async function local_getMemberApprovals() {
  const { partnerId } = await requireOwner();
  const outlets = await prisma.vendor.findMany({
    where: { partnerId },
    select: { id: true, name: true, requireAdminApproval: true },
    orderBy: { name: "asc" },
  });
  const rows = await prisma.$queryRaw<
    {
      orderId: string;
      targetId: string;
      customerName: string;
      photoPath: string;
      vendorName: string;
      planName: string;
      amountPaise: number;
      paymentMethod: string;
      submittedBy: string;
      submittedAt: Date;
    }[]
  >`
    SELECT a.order_id AS "orderId",o.target_id AS "targetId",a.customer_name AS "customerName",
      a.photo_path AS "photoPath",v.name AS "vendorName",
      coalesce(s.plan_name,mp.name,'Booking') AS "planName",
      o.amount_paise AS "amountPaise",o.payment_method AS "paymentMethod",
      u.name AS "submittedBy",a.submitted_at AS "submittedAt"
    FROM admin.membership_approvals a
    JOIN admin.payment_orders o ON o.id=a.order_id
    JOIN admin.vendors v ON v.id=o.vendor_id
    JOIN admin.users u ON u.id=a.submitted_by
    LEFT JOIN admin.subscriptions s ON s.id=o.target_id AND o.target_type='subscription'
    LEFT JOIN admin.flex_bookings f ON f.id=o.target_id AND o.target_type='flex'
    LEFT JOIN admin.bookings b ON b.id=o.target_id AND o.target_type='visit'
    LEFT JOIN admin.membership_plans mp ON mp.id=coalesce(s.plan_id,f.plan_id,b.plan_id)
    WHERE v.partner_id=${partnerId} AND a.status='PENDING'
      AND o.cancelled_at IS NULL AND o.status='CAPTURED'
    ORDER BY a.submitted_at,a.order_id LIMIT 100`;
  const details = await lookupBookingCustomerSnapshots(
    rows.map((row) => row.targetId),
  );
  const pending = await Promise.all(
    rows.map(async ({ photoPath, ...row }) => ({
      ...row,
      photoUrl: await getSignedDocumentUrl(photoPath),
      details: details.get(row.targetId) ?? null,
    })),
  );
  return { outlets, pending };
}

async function local_setOutletApproval(vendorId: string, enabled: boolean) {
  await requireOwner();
  const data = z
    .object({ vendorId: z.string().min(1).max(100), enabled: z.boolean() })
    .parse({ vendorId, enabled });
  const session = await requireVendorAccess(data.vendorId, "vendor.update");
  await prisma.$transaction(async (tx) => {
    await tx.vendor.update({
      where: { id: data.vendorId },
      data: { requireAdminApproval: data.enabled },
    });
    await writeAuditLog(tx, {
      userId: session.user.id,
      action: "SET_ADMIN_APPROVAL",
      entityType: "vendor",
      entityId: data.vendorId,
      newValue: { requireAdminApproval: data.enabled },
    });
  });
  revalidatePath("/member-approvals");
}

const decisionSchema = z.discriminatedUnion("decision", [
  z.object({
    orderId: z.string().min(1).max(100),
    decision: z.literal("approve"),
  }),
  z.object({
    orderId: z.string().min(1).max(100),
    decision: z.literal("reject"),
    reason: z.string().trim().min(3, "Give a reason").max(300),
  }),
]);

async function local_decideMemberApproval(
  input: z.input<typeof decisionSchema>,
) {
  await requireOwner();
  const data = decisionSchema.parse(input);
  const reference = await prisma.paymentOrder.findUniqueOrThrow({
    where: { id: data.orderId },
    select: { vendorId: true, targetId: true },
  });
  const session = await requireVendorAccess(
    reference.vendorId,
    "vendor.update",
  );

  await prisma.$transaction(async (tx) => {
    // The order lock serialises approve, reject and customer cancellation.
    await tx.$queryRaw`SELECT id FROM admin.payment_orders WHERE id=${data.orderId} FOR UPDATE`;
    const order = await tx.paymentOrder.findUniqueOrThrow({
      where: { id: data.orderId },
    });
    const approval = await tx.membershipApproval.findUnique({
      where: { orderId: order.id },
    });
    // A rejection may be retried if cancelling the booking failed the first time.
    const retry =
      data.decision === "reject" &&
      approval?.status === "REJECTED" &&
      !order.cancelledAt;
    if (!approval || (approval.status !== "PENDING" && !retry))
      throw new PublicActionError("This request has already been decided.");
    const now = new Date();
    if (data.decision === "approve") {
      assertActivatable(order, now);
      await assertEligible(tx, order);
      await issueMembership(tx, order, {
        customerName: approval.customerName,
        photoPath: approval.photoPath,
        verifiedBy: approval.submittedBy,
        verifiedAt: approval.submittedAt,
        actorId: session.user.id,
        now,
      });
    } else {
      await writeAuditLog(tx, {
        userId: session.user.id,
        action: "REJECT_MEMBERSHIP",
        entityType: "payment_order",
        entityId: order.id,
        newValue: { vendorId: order.vendorId, reason: data.reason },
      });
    }
    await tx.membershipApproval.update({
      where: { orderId: order.id },
      data: {
        status: data.decision === "approve" ? "APPROVED" : "REJECTED",
        decidedBy: session.user.id,
        decidedAt: now,
        rejectionReason: data.decision === "reject" ? data.reason : null,
      },
    });
  });
  // Releases the seat and refunds online payments; cash is returned at the outlet.
  if (data.decision === "reject")
    await cancelPaidPurchase(reference.targetId, {
      userId: session.user.id,
      kind: "partner",
    });
  revalidatePath("/member-approvals");
  revalidatePath("/bookings");
  revalidatePath("/subscriptions");
  revalidatePath("/dashboard");
}

export async function getMemberApprovals(
  ...args: Parameters<typeof local_getMemberApprovals>
): Promise<Awaited<ReturnType<typeof local_getMemberApprovals>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_getMemberApprovals>>>(
      "member-approvals.actions.getMemberApprovals",
      args,
    );
  }
  return local_getMemberApprovals(...args);
}

export async function setOutletApproval(
  ...args: Parameters<typeof local_setOutletApproval>
): Promise<Awaited<ReturnType<typeof local_setOutletApproval>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_setOutletApproval>>>(
      "member-approvals.actions.setOutletApproval",
      args,
    );
  }
  return local_setOutletApproval(...args);
}

export async function decideMemberApproval(
  ...args: Parameters<typeof local_decideMemberApproval>
): Promise<Awaited<ReturnType<typeof local_decideMemberApproval>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_decideMemberApproval>>>(
      "member-approvals.actions.decideMemberApproval",
      args,
    );
  }
  return local_decideMemberApproval(...args);
}
