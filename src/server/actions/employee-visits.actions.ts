"use server";

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireVendorAccess } from "@/lib/rbac";
import { PublicActionError } from "@/lib/public-action-error";
import { getSignedDocumentUrl } from "@/lib/imagekit";
import {
  EARLY_ARRIVAL_MINUTES,
  findStayWindow,
  stayFamily,
} from "@/lib/visit-window";

const id = z.string().trim().min(1).max(100);

/** What the employee should do next for a scanned code. Changes nothing. */
async function local_getVisitState(code: string, vendorId: string) {
  const value = id.parse(code);
  const outlet = id.parse(vendorId);
  await requireVendorAccess(outlet, "payment.review");
  const references = await prisma.$queryRaw<
    { id: string; vendorId: string; userId: string }[]
  >`
    SELECT id,vendor_id AS "vendorId",user_id AS "userId" FROM admin.bookings WHERE booking_code=${value}
    UNION ALL SELECT id,vendor_id,user_id FROM admin.flex_bookings WHERE booking_code=${value}
    UNION ALL SELECT id,vendor_id,user_id FROM admin.subscriptions WHERE 'subscription:'||id=${value} OR id=${value}`;
  const target = references[0];
  if (!target) throw new PublicActionError("Booking not found");
  if (target.vendorId !== outlet)
    throw new PublicActionError("Booking is assigned to another outlet");

  const order = await prisma.paymentOrder.findUnique({
    where: { targetId: target.id },
  });
  const card = order
    ? await prisma.membershipCard.findUnique({ where: { orderId: order.id } })
    : null;
  // Unpaid or unverified purchases (including unpaid extensions) use the
  // existing verification screen, which also explains cancelled bookings.
  if (
    !order ||
    order.cancelledAt ||
    order.status !== "CAPTURED" ||
    (order.verificationRequired && !card)
  )
    return { action: "verify" as const };

  const family = await stayFamily(prisma, target.id);
  const rootOrder =
    family.rootId === target.id
      ? order
      : await prisma.paymentOrder.findUnique({
          where: { targetId: family.rootId },
        });
  const rootCard = rootOrder
    ? await prisma.membershipCard.findUnique({
        where: { orderId: rootOrder.id },
      })
    : null;
  const now = new Date();
  const stay = await findStayWindow(prisma, family.ids, now);
  const open = await prisma.attendanceVisit.findFirst({
    where: { targetId: { in: family.ids }, checkedOutAt: null },
  });
  const inside =
    open &&
    (!stay ||
      open.checkedInAt.getTime() >=
        stay.startsAt.getTime() - EARLY_ARRIVAL_MINUTES * 60_000);
  // For someone already inside, show the slot they entered on.
  const shown = inside
    ? await findStayWindow(prisma, family.ids, open.checkedInAt)
    : stay;
  const seat = shown
    ? await prisma.librarySeat.findUnique({ where: { id: shown.seatId } })
    : null;
  const [profile] = await prisma.$queryRaw<{ name: string | null }[]>`
    SELECT full_name AS name FROM public.profiles WHERE id::text=${target.userId}`;
  const details = {
    code: value,
    customerName: rootCard?.customerName ?? profile?.name ?? "Customer",
    photoUrl: rootCard ? await getSignedDocumentUrl(rootCard.photoPath) : null,
    seat: seat?.label ?? null,
    startsAt: shown?.startsAt ?? null,
    endsAt: shown?.endsAt ?? null,
    serverNow: now,
  };
  if (inside)
    return {
      ...details,
      action: "check-out" as const,
      visitId: open.id,
      checkedInAt: open.checkedInAt,
    };
  if (stay) return { ...details, action: "check-in" as const };
  return {
    ...details,
    action: "blocked" as const,
    reason: "No paid time is running for this booking right now.",
  };
}

/** Customers currently inside one outlet, with when each one's time is up. */
/**
 * Customers with a slot today who have not arrived, for check-in without a QR.
 * Phone numbers are searchable but only their last four digits are returned.
 */
async function local_listExpectedToday(vendorId: string, search?: string) {
  const outlet = id.parse(vendorId);
  const term = z.string().trim().max(60).optional().parse(search) ?? "";
  await requireVendorAccess(outlet, "payment.review");
  // Digits match phones only for queries that look like a number.
  const digits = /^[\d\s+()-]+$/.test(term) ? term.replace(/\D/g, "") : "";
  const customers = await prisma.$queryRaw<
    {
      code: string;
      customerName: string;
      phoneEnding: string | null;
      seat: string;
      startsAt: Date;
      endsAt: Date;
      status: "ready" | "early" | "verify" | "approval";
    }[]
  >`
    WITH today AS (
      SELECT v.id,((now() AT TIME ZONE v.time_zone)::date+1)::timestamp AT TIME ZONE v.time_zone AS day_end
      FROM admin.vendors v WHERE v.id=${outlet}
    ), slots AS (
      -- Each booking's current or next slot that has not ended and starts before midnight.
      SELECT DISTINCT ON (r.source_id) r.source_id,r.seat_id,lower(r."window") AS starts_at,upper(r."window") AS ends_at
      FROM admin.seat_reservations r
      JOIN admin.library_seats seat ON seat.id=r.seat_id
      JOIN today ON today.id=seat.vendor_id
      WHERE upper(r."window")>now() AND lower(r."window")<today.day_end
        -- Extensions belong to the original stay and are not separate arrivals.
        AND NOT EXISTS(SELECT 1 FROM admin.flex_bookings f WHERE f.id=r.source_id AND f.parent_id IS NOT NULL)
      ORDER BY r.source_id,lower(r."window")
    ), expected AS (
      SELECT coalesce(f.booking_code,b.booking_code,'subscription:'||sub.id,o.target_id) AS code,
        coalesce(snapshot.full_name,profile.full_name,'Customer') AS name,
        regexp_replace(coalesce(snapshot.phone,details.phone,''),'[^0-9]','','g') AS phone,
        seat.label AS seat,slots.starts_at,slots.ends_at,
        CASE WHEN approval.status='PENDING' THEN 'approval'
          WHEN o.status<>'CAPTURED' OR (o.verification_required AND card.id IS NULL) THEN 'verify'
          WHEN slots.starts_at>now()+make_interval(mins=>${EARLY_ARRIVAL_MINUTES}::integer) THEN 'early'
          ELSE 'ready' END AS status
      FROM slots
      JOIN admin.payment_orders o ON o.target_id=slots.source_id AND o.cancelled_at IS NULL
        AND (o.status='CAPTURED' OR (o.status='CREATED' AND o.expires_at>now()))
      JOIN admin.library_seats seat ON seat.id=slots.seat_id
      LEFT JOIN admin.flex_bookings f ON f.id=o.target_id
      LEFT JOIN admin.bookings b ON b.id=o.target_id
      LEFT JOIN admin.subscriptions sub ON sub.id=o.target_id
      LEFT JOIN admin.membership_cards card ON card.order_id=o.id
      LEFT JOIN admin.membership_approvals approval ON approval.order_id=o.id
      LEFT JOIN admin.booking_customer_snapshots snapshot ON snapshot.target_id=o.target_id
      LEFT JOIN admin.customer_booking_details details ON details.user_id=o.user_id
      LEFT JOIN public.profiles profile ON profile.id::text=o.user_id
      -- Already inside, or already visited during this slot.
      WHERE NOT EXISTS(SELECT 1 FROM admin.attendance_visits a WHERE a.target_id=o.target_id
        AND a.checked_in_at>=slots.starts_at-make_interval(mins=>${EARLY_ARRIVAL_MINUTES}::integer)
        AND (a.checked_out_at IS NULL OR a.checked_in_at<slots.ends_at))
    )
    SELECT code,name AS "customerName",nullif(right(phone,4),'') AS "phoneEnding",seat,
      starts_at AS "startsAt",ends_at AS "endsAt",status
    FROM expected
    WHERE ${term}='' OR position(lower(${term}) IN lower(name))>0
      OR (length(${digits})>=3 AND position(${digits} IN phone)>0)
    ORDER BY starts_at,name,code LIMIT 100`;
  return { customers };
}

async function local_listInsideNow(vendorId: string) {
  const outlet = id.parse(vendorId);
  await requireVendorAccess(outlet, "payment.review");
  const visits = await prisma.$queryRaw<
    {
      visitId: string;
      customerName: string;
      seat: string | null;
      checkedInAt: Date;
      endsAt: Date | null;
      nextBookingAt: Date | null;
    }[]
  >`
    WITH RECURSIVE inside AS (
      SELECT id,target_id,user_id,checked_in_at FROM admin.attendance_visits
      WHERE vendor_id=${outlet} AND checked_out_at IS NULL
    ), family(visit_id,id) AS (
      SELECT id,target_id FROM inside
      UNION SELECT family.visit_id,f.id FROM admin.flex_bookings f JOIN family ON f.parent_id=family.id
    ), paid AS (
      SELECT family.visit_id,r."window" AS w,r.seat_id FROM family
      JOIN admin.seat_reservations r ON r.source_id=family.id
      JOIN admin.payment_orders o ON o.target_id=r.source_id AND o.status='CAPTURED' AND o.cancelled_at IS NULL
    ), merged AS (
      SELECT visit_id,unnest(range_agg(w)) AS w FROM paid GROUP BY visit_id
    ), stay AS (
      -- The merged slot the customer entered on, including paid extensions.
      SELECT DISTINCT ON (m.visit_id) m.visit_id,upper(m.w) AS ends_at,p.seat_id
      FROM merged m JOIN inside i ON i.id=m.visit_id
      JOIN paid p ON p.visit_id=m.visit_id AND lower(p.w)=lower(m.w)
      WHERE upper(m.w)>i.checked_in_at
        AND lower(m.w)<=i.checked_in_at+make_interval(mins=>${EARLY_ARRIVAL_MINUTES}::integer)
      ORDER BY m.visit_id,lower(m.w)
    )
    SELECT i.id AS "visitId",coalesce(snapshot.full_name,profile.full_name,'Customer') AS "customerName",
      seat.label AS seat,i.checked_in_at AS "checkedInAt",stay.ends_at AS "endsAt",
      (SELECT min(lower(r."window")) FROM admin.seat_reservations r
        WHERE r.seat_id=stay.seat_id AND lower(r."window")>=stay.ends_at
          AND lower(r."window")<stay.ends_at+interval '2 hours'
          AND NOT EXISTS(SELECT 1 FROM family WHERE family.visit_id=i.id AND family.id=r.source_id)) AS "nextBookingAt"
    FROM inside i
    LEFT JOIN stay ON stay.visit_id=i.id
    LEFT JOIN admin.library_seats seat ON seat.id=stay.seat_id
    LEFT JOIN admin.booking_customer_snapshots snapshot ON snapshot.target_id=i.target_id
    LEFT JOIN public.profiles profile ON profile.id::text=i.user_id
    ORDER BY stay.ends_at NULLS FIRST,i.checked_in_at LIMIT 500`;
  return { visits, serverNow: new Date() };
}

export async function getVisitState(
  ...args: Parameters<typeof local_getVisitState>
): Promise<Awaited<ReturnType<typeof local_getVisitState>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_getVisitState>>>(
      "employee-visits.actions.getVisitState",
      args,
    );
  }
  return local_getVisitState(...args);
}

export async function listInsideNow(
  ...args: Parameters<typeof local_listInsideNow>
): Promise<Awaited<ReturnType<typeof local_listInsideNow>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_listInsideNow>>>(
      "employee-visits.actions.listInsideNow",
      args,
    );
  }
  return local_listInsideNow(...args);
}

export async function listExpectedToday(...args: Parameters<typeof local_listExpectedToday>): Promise<Awaited<ReturnType<typeof local_listExpectedToday>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_listExpectedToday>>>("employee-visits.actions.listExpectedToday", args);
  }
  return local_listExpectedToday(...args);
}
