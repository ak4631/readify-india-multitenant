import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/** Customers may check in this long before their slot, if the seat is free. */
export const EARLY_ARRIVAL_MINUTES = 15;

export type StayWindow = { startsAt: Date; endsAt: Date; seatId: string };

/** A booking and all its extensions, identified by the original booking. */
export async function stayFamily(
  tx: Prisma.TransactionClient,
  targetId: string,
) {
  const rows = await tx.$queryRaw<{ id: string; rootId: string }[]>`
    WITH RECURSIVE up AS (
      SELECT id,parent_id FROM admin.flex_bookings WHERE id=${targetId}
      UNION SELECT f.id,f.parent_id FROM admin.flex_bookings f JOIN up ON f.id=up.parent_id
    ), root AS (
      -- The parent may be a subscription or visit, which is not in flex_bookings.
      SELECT coalesce(
        (SELECT parent_id FROM up WHERE parent_id IS NOT NULL AND parent_id NOT IN (SELECT id FROM up) LIMIT 1),
        (SELECT id FROM up WHERE parent_id IS NULL LIMIT 1),
        ${targetId}) AS id
    ), family AS (
      SELECT id FROM root
      UNION SELECT f.id FROM admin.flex_bookings f JOIN family ON f.parent_id=family.id
    )
    SELECT family.id,root.id AS "rootId" FROM family CROSS JOIN root`;
  return { rootId: rows[0].rootId, ids: rows.map((row) => row.id) };
}

/**
 * The paid stay covering `at` (or starting within the early-arrival allowance).
 * Back-to-back paid extensions are merged, so `endsAt` is when time is really up.
 */
export async function findStayWindow(
  tx: Prisma.TransactionClient,
  ids: string[],
  at: Date,
) {
  const rows = await tx.$queryRaw<StayWindow[]>`
    WITH paid AS (
      SELECT r."window" AS w,r.seat_id FROM admin.seat_reservations r
      JOIN admin.payment_orders o ON o.target_id=r.source_id AND o.status='CAPTURED' AND o.cancelled_at IS NULL
      WHERE r.source_id=ANY(${ids}::text[])
    ), merged AS (
      SELECT unnest(range_agg(w)) AS w FROM paid
    )
    SELECT lower(m.w) AS "startsAt",upper(m.w) AS "endsAt",p.seat_id AS "seatId"
    FROM merged m JOIN paid p ON lower(p.w)=lower(m.w)
    WHERE upper(m.w)>${at}::timestamptz
      AND lower(m.w)<=${at}::timestamptz+make_interval(mins=>${EARLY_ARRIVAL_MINUTES}::integer)
    ORDER BY lower(m.w) LIMIT 1`;
  return rows[0] ?? null;
}
