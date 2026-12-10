import "server-only";
import { randomUUID } from "node:crypto";
import type { PaymentOrder, Prisma } from "@/generated/prisma/client";
import { PublicActionError } from "@/lib/public-action-error";
import { writeAuditLog } from "@/lib/audit";
import { setEntitlement } from "@/lib/payments";

// Shared by direct activation and partner-admin approval. Callers hold the order row lock.

export function assertActivatable(order: PaymentOrder, now: Date) {
  if (order.cancelledAt || !["CREATED", "CAPTURED"].includes(order.status))
    throw new PublicActionError(
      "This booking has expired or was cancelled. Create a new booking.",
    );
  if (order.paymentMethod === "ONLINE" && order.status !== "CAPTURED")
    throw new PublicActionError(
      "Online payment must be verified by the gateway first.",
    );
  if (order.status === "CREATED" && order.expiresAt <= now)
    throw new PublicActionError(
      "The payment deadline has passed. Create a new booking.",
    );
}

/** Returns the customer name if both the outlet and the account can be activated. */
export async function assertEligible(
  tx: Prisma.TransactionClient,
  order: PaymentOrder,
) {
  const published = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM public.published_listings WHERE id=${order.vendorId}`;
  if (!published.length)
    throw new PublicActionError("This location is not currently available.");
  const active = await tx.$queryRaw<
    { id: string; customerName: string }[]
  >`SELECT id,coalesce(full_name,'Customer') AS "customerName" FROM public.profiles WHERE id::text=${order.userId} AND is_active`;
  if (!active.length)
    throw new PublicActionError("Customer account is not active.");
  return active[0].customerName ?? "Customer";
}

async function assertAccessWindows(
  tx: Prisma.TransactionClient,
  order: PaymentOrder,
) {
  const windows = await tx.$queryRaw<{ valid: boolean }[]>`
    SELECT admin.membership_windows_valid(${order.targetId},${order.vendorId}) AS valid`;
  if (!windows[0]?.valid)
    throw new PublicActionError(
      "No valid access windows remain, or opening hours changed. Resolve the booking before confirming payment.",
    );
}

/** Records the verification and any cash received, but issues no pass yet. */
export async function requestApproval(
  tx: Prisma.TransactionClient,
  order: PaymentOrder,
  input: {
    customerName: string;
    photoPath: string;
    submittedBy: string;
    now: Date;
  },
) {
  // Same state as a captured online payment: seat held, subscription still pending.
  await setEntitlement(tx, { ...order, verificationRequired: true }, true);
  await assertAccessWindows(tx, order);
  await tx.paymentOrder.update({
    where: { id: order.id },
    data: { status: "CAPTURED", capturedAt: order.capturedAt ?? input.now },
  });
  await tx.membershipApproval.create({
    data: {
      orderId: order.id,
      customerName: input.customerName,
      photoPath: input.photoPath,
      submittedBy: input.submittedBy,
      submittedAt: input.now,
    },
  });
  await tx.paymentEvent.create({
    data: {
      id: `approval-requested:${order.id}`,
      orderId: order.id,
      kind:
        order.paymentMethod === "OFFLINE"
          ? "offline.confirmed_awaiting_approval"
          : "membership.awaiting_approval",
    },
  });
  await writeAuditLog(tx, {
    userId: input.submittedBy,
    action: "REQUEST_MEMBERSHIP_APPROVAL",
    entityType: "payment_order",
    entityId: order.id,
    newValue: {
      vendorId: order.vendorId,
      paymentMethod: order.paymentMethod,
      amountPaise: order.amountPaise,
    },
  });
  await tx.customerNotification.upsert({
    where: { eventKey: `approval-requested:${order.id}` },
    update: {},
    create: {
      userId: order.userId,
      eventKey: `approval-requested:${order.id}`,
      title: "Awaiting approval",
      body: "Your details were verified. Your digital pass will appear once the partner approves it.",
    },
  });
}

export async function issueMembership(
  tx: Prisma.TransactionClient,
  order: PaymentOrder,
  input: {
    customerName: string;
    photoPath: string;
    verifiedBy: string;
    verifiedAt: Date;
    actorId: string;
    now: Date;
  },
) {
  const paidAt = order.capturedAt ?? input.now;
  if (order.targetType === "subscription") {
    // Later of booked day and payment day; retain the original calendar term.
    // Updating the subscription rebuilds the reservation ledger atomically:
    // an overlap or changed opening hours rejects the entire activation.
    const updated = await tx.$executeRaw`
      UPDATE admin.subscriptions s SET
        end_date=GREATEST(s.start_date::date,(${paidAt}::timestamptz AT TIME ZONE v.time_zone)::date)+CASE WHEN ${order.membershipMonths}::integer IS NOT NULL THEN make_interval(months=>${order.membershipMonths}::integer) ELSE age(s.end_date,s.start_date) END,
        start_date=GREATEST(s.start_date::date,(${paidAt}::timestamptz AT TIME ZONE v.time_zone)::date),
        status='ACTIVE',updated_at=now()
      FROM admin.vendors v WHERE s.id=${order.targetId} AND v.id=s.vendor_id AND s.status IN('PENDING','ACTIVE')`;
    if (!updated)
      throw new PublicActionError("Subscription is no longer available.");
  } else if (order.targetType === "flex") {
    const flex = await tx.flexBooking.findUniqueOrThrow({
      where: { id: order.targetId },
    });
    if (flex.status !== "PENDING" && flex.status !== "CONFIRMED")
      throw new PublicActionError("Booking is no longer available.");
    if (flex.parentId)
      await tx.flexBooking.update({
        where: { id: order.targetId },
        data: { status: "CONFIRMED" },
      });
    else
      await tx.$executeRaw`UPDATE admin.flex_bookings f SET start_date=GREATEST(f.start_date,(${paidAt}::timestamptz AT TIME ZONE v.time_zone)::date),status='CONFIRMED',updated_at=now()
      FROM admin.vendors v WHERE f.id=${order.targetId} AND v.id=f.vendor_id`;
  } else {
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: order.targetId },
    });
    if (booking.status !== "PENDING" && booking.status !== "CONFIRMED")
      throw new PublicActionError("Booking is no longer available.");
    await tx.booking.update({
      where: { id: order.targetId },
      data: { status: "CONFIRMED" },
    });
  }
  await assertAccessWindows(tx, order);
  await tx.paymentOrder.update({
    where: { id: order.id },
    data: { status: "CAPTURED", capturedAt: paidAt },
  });
  const card = await tx.membershipCard.create({
    data: {
      id: `ZT-${randomUUID().toUpperCase()}`,
      orderId: order.id,
      customerName: input.customerName,
      photoPath: input.photoPath,
      verifiedBy: input.verifiedBy,
      verifiedAt: input.verifiedAt,
      activatedAt: input.now,
    },
  });
  await tx.paymentEvent.create({
    data: {
      id: `activation:${order.id}`,
      orderId: order.id,
      kind:
        order.paymentMethod === "OFFLINE"
          ? "offline.confirmed_and_activated"
          : "membership.activated",
    },
  });
  await writeAuditLog(tx, {
    userId: input.actorId,
    action: "ACTIVATE_MEMBERSHIP",
    entityType: "membership_card",
    entityId: card.id,
    oldValue: { paymentStatus: order.status },
    newValue: {
      paymentStatus: "CAPTURED",
      vendorId: order.vendorId,
      orderId: order.id,
      paymentMethod: order.paymentMethod,
      amountPaise: order.amountPaise,
    },
  });
  await tx.customerNotification.upsert({
    where: { eventKey: `activation:${order.id}` },
    update: {},
    create: {
      userId: order.userId,
      eventKey: `activation:${order.id}`,
      title: "Membership activated",
      body: "Your verified digital membership card is now available in Memberships. Use your existing QR for entry.",
    },
  });
}
