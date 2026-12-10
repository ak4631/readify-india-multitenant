"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  requirePermission,
  requireVendorAccess,
  resolveDataScope,
  getAccessibleVendorIds,
} from "@/lib/rbac";
import type { PermissionKey } from "@/config/permissions";
import { PublicActionError } from "@/lib/public-action-error";
import {
  uploadMembershipPhoto,
  deleteVendorPhoto,
  getSignedDocumentUrl,
} from "@/lib/imagekit";
import { validateUploadFile } from "@/lib/upload-limits";
import { lookupCustomerProfiles } from "@/lib/profiles";
import {
  assertActivatable,
  assertEligible,
  issueMembership,
  requestApproval,
} from "@/lib/membership-issue";

async function accessibleOrder(
  code: string,
  vendorId?: string,
  permission: PermissionKey = "payment.review",
) {
  await requirePermission(permission);
  const value = z.string().trim().min(1).max(100).parse(code);
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT o.id FROM admin.payment_orders o WHERE o.target_id=${value}
    OR o.target_id IN(SELECT id FROM admin.bookings WHERE booking_code=${value}
      UNION ALL SELECT id FROM admin.flex_bookings WHERE booking_code=${value}
      UNION ALL SELECT id FROM admin.subscriptions WHERE 'subscription:'||id=${value}) LIMIT 1`;
  if (!rows[0]) throw new PublicActionError("Booking not found");
  const order = await prisma.paymentOrder.findUniqueOrThrow({
    where: { id: rows[0].id },
  });
  if (vendorId && order.vendorId !== vendorId)
    throw new PublicActionError("Booking is assigned to another outlet");
  const session = await requireVendorAccess(order.vendorId, permission);
  return { order, session };
}

async function local_reviewMembershipBooking(code: string, vendorId?: string) {
  const { order } = await accessibleOrder(code, vendorId);
  const profiles = await lookupCustomerProfiles([order.userId]);
  const vendor = await prisma.vendor.findUniqueOrThrow({
    where: { id: order.vendorId },
    select: { name: true, timeZone: true },
  });
  const details = await prisma.$queryRaw<
    { planName: string; slotLabel: string | null; bookingCode: string }[]
  >`
    SELECT coalesce(s.plan_name,p.name,'Booking') AS "planName",s.slot_start_time::text AS "slotLabel",'subscription:'||s.id AS "bookingCode"
    FROM admin.subscriptions s LEFT JOIN admin.membership_plans p ON p.id=s.plan_id WHERE s.id=${order.targetId}
    UNION ALL SELECT p.name,f.slot_start::text,f.booking_code FROM admin.flex_bookings f JOIN admin.membership_plans p ON p.id=f.plan_id WHERE f.id=${order.targetId}
    UNION ALL SELECT coalesce(p.name,'Booking'),coalesce(b.time_label,b.start_at::text),coalesce(b.booking_code,b.id) FROM admin.bookings b LEFT JOIN admin.membership_plans p ON p.id=b.plan_id WHERE b.id=${order.targetId}`;
  const card = await prisma.membershipCard.findUnique({
    where: { orderId: order.id },
  });
  const approval = card
    ? null
    : await prisma.membershipApproval.findUnique({
        where: { orderId: order.id },
      });
  const photoPath = card?.photoPath ?? approval?.photoPath;
  return {
    orderId: order.id,
    approvalStatus: approval?.status ?? null,
    rejectionReason: approval?.rejectionReason ?? null,
    capturedAt: order.capturedAt,
    cancelledAt: order.cancelledAt,
    confirmationId: card?.id ?? null,
    verifiedAt: card?.verifiedAt ?? null,
    targetId: order.targetId,
    bookingCode: details[0]?.bookingCode ?? order.targetId,
    customerName: profiles.get(order.userId)?.fullName ?? "Customer",
    vendorName: vendor.name,
    timeZone: vendor.timeZone,
    planName: details[0]?.planName ?? "Booking",
    slotLabel: details[0]?.slotLabel,
    amount: order.amountPaise / 100,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.status,
    startsAt: order.startsAt,
    expiresAt: order.expiresAt,
    activated: !!card,
    photoUrl: photoPath ? await getSignedDocumentUrl(photoPath) : null,
  };
}

async function local_activateMembership(form: FormData) {
  const { order: reference, session } = await accessibleOrder(
    String(form.get("targetId") ?? ""),
    String(form.get("vendorId") ?? "") || undefined,
    "payment.confirm",
  );
  if (form.get("customerVerified") !== "on")
    throw new PublicActionError("Verify the customer's identity first.");
  if (
    reference.paymentMethod === "OFFLINE" &&
    form.get("paymentReceived") !== "on"
  )
    throw new PublicActionError(
      "Confirm payment was received at the location.",
    );
  // Retry after a lost response does not require another upload.
  if (
    await prisma.membershipCard.findUnique({ where: { orderId: reference.id } })
  )
    return { pendingApproval: false };
  const submitted = await prisma.membershipApproval.findUnique({
    where: { orderId: reference.id },
  });
  if (submitted) {
    if (submitted.status === "REJECTED")
      throw new PublicActionError("The partner admin rejected this booking.");
    return { pendingApproval: submitted.status === "PENDING" };
  }
  assertActivatable(reference, new Date());
  const file = form.get("selfie");
  const validation = validateUploadFile(file, ["image/jpeg", "image/png"]);
  if (validation) throw new PublicActionError(validation);
  const bytes = new Uint8Array(await (file as File).arrayBuffer());
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b);
  if (!((file as File).type === "image/jpeg" ? jpeg : png))
    throw new PublicActionError("Upload a valid JPG or PNG selfie.");
  const photo = await uploadMembershipPhoto(reference.id, file as File);
  let used = false;
  let pendingApproval = false;
  try {
    used = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM admin.payment_orders WHERE id=${reference.id} FOR UPDATE`;
      const order = await tx.paymentOrder.findUniqueOrThrow({
        where: { id: reference.id },
      });
      if (await tx.membershipCard.findUnique({ where: { orderId: order.id } }))
        return false;
      const existing = await tx.membershipApproval.findUnique({
        where: { orderId: order.id },
      });
      if (existing) {
        pendingApproval = existing.status === "PENDING";
        return false;
      }
      const now = new Date();
      assertActivatable(order, now);
      const customerName = await assertEligible(tx, order);
      const vendor = await tx.vendor.findUniqueOrThrow({
        where: { id: order.vendorId },
        select: { requireAdminApproval: true },
      });
      if (vendor.requireAdminApproval) {
        await requestApproval(tx, order, {
          customerName,
          photoPath: photo.path,
          submittedBy: session.user.id,
          now,
        });
        pendingApproval = true;
      } else
        await issueMembership(tx, order, {
          customerName,
          photoPath: photo.path,
          verifiedBy: session.user.id,
          verifiedAt: now,
          actorId: session.user.id,
          now,
        });
      return true;
    });
  } finally {
    if (!used) await deleteVendorPhoto(photo.fileId).catch(() => {});
  }
  revalidatePath("/employee");
  revalidatePath("/dashboard");
  revalidatePath("/payments");
  revalidatePath("/subscriptions");
  revalidatePath("/bookings");
  revalidatePath(`/vendors/${reference.vendorId}`);
  revalidatePath("/member-approvals");
  return { pendingApproval };
}

export async function reviewMembershipBooking(
  ...args: Parameters<typeof local_reviewMembershipBooking>
): Promise<Awaited<ReturnType<typeof local_reviewMembershipBooking>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<
      Awaited<ReturnType<typeof local_reviewMembershipBooking>>
    >("membership-activation.actions.reviewMembershipBooking", args);
  }
  return local_reviewMembershipBooking(...args);
}

export async function activateMembership(
  ...args: Parameters<typeof local_activateMembership>
): Promise<Awaited<ReturnType<typeof local_activateMembership>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_activateMembership>>>(
      "membership-activation.actions.activateMembership",
      args,
    );
  }
  return local_activateMembership(...args);
}

async function local_listEmployeeConfirmations(vendorId?: string) {
  const session = await requirePermission("payment.review");
  const scope = await resolveDataScope(session);
  const accessibleVendorIds = await getAccessibleVendorIds(session);
  return prisma.$queryRaw<
    {
      id: string;
      customerName: string;
      vendorName: string;
      amountPaise: number;
      paymentMethod: string;
      verifiedAt: Date;
      status: "APPROVED" | "PENDING" | "REJECTED";
    }[]
  >`
    WITH entries AS (
      SELECT c.id,c.order_id,c.customer_name,c.verified_at,c.verified_by,'APPROVED' AS status
      FROM admin.membership_cards c
      UNION ALL
      SELECT a.order_id,a.order_id,a.customer_name,a.submitted_at,a.submitted_by,a.status
      FROM admin.membership_approvals a WHERE a.status<>'APPROVED'
    )
    SELECT e.id,e.customer_name AS "customerName",v.name AS "vendorName",e.status,
      o.amount_paise AS "amountPaise",o.payment_method AS "paymentMethod",e.verified_at AS "verifiedAt"
    FROM entries e
    JOIN admin.payment_orders o ON o.id=e.order_id
    JOIN admin.vendors v ON v.id=o.vendor_id
    WHERE e.verified_by=${session.user.id}
      AND (${scope.partnerId}::text IS NULL OR v.partner_id=${scope.partnerId})
      AND (${vendorId ?? null}::text IS NULL OR v.id=${vendorId ?? null})
      AND (${accessibleVendorIds}::text[] IS NULL OR v.id=ANY(${accessibleVendorIds}::text[]))
    ORDER BY e.verified_at DESC,e.id DESC LIMIT 10`;
}

export async function listEmployeeConfirmations(
  ...args: Parameters<typeof local_listEmployeeConfirmations>
): Promise<Awaited<ReturnType<typeof local_listEmployeeConfirmations>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<
      Awaited<ReturnType<typeof local_listEmployeeConfirmations>>
    >("membership-activation.actions.listEmployeeConfirmations", args);
  }
  return local_listEmployeeConfirmations(...args);
}
