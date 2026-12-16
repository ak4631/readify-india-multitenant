"use server";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/rbac";
import { pageWindow, toPage } from "@/lib/pagination";

async function local_getServiceWaitlist(
  filters: { service?: string; q?: string; page?: number } = {},
) {
  // Entries hold contact details of people who are not yet any partner's customer.
  await requireSuperAdmin();
  const window = pageWindow(filters.page ?? 1);

  // App entries carry one area string; website entries may send city and pincode.
  const location = Prisma.sql`concat_ws(', ', i.area, i.city, i.pincode)`;
  const conditions = [Prisma.sql`true`];
  if (filters.service)
    conditions.push(Prisma.sql`c.slug = ${filters.service}`);
  const search = filters.q?.trim().slice(0, 100);
  if (search)
    conditions.push(
      Prisma.sql`strpos(lower(${location}), lower(${search})) > 0`,
    );
  const from = Prisma.sql`FROM admin.service_interests i
    JOIN admin.vendor_categories c ON c.id = i.category_id
    WHERE ${Prisma.join(conditions, " AND ")}`;

  const [services, totals, areas, entries] = await Promise.all([
    prisma.$queryRaw<{ slug: string; name: string; count: number }[]>`
      SELECT c.slug, c.name, count(i.id)::int AS count
      FROM admin.vendor_categories c
      LEFT JOIN admin.service_interests i ON i.category_id = c.id
      WHERE c.status = 'ACTIVE'
      GROUP BY c.id ORDER BY c.sort_order, c.name`,
    prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total ${from}`,
    prisma.$queryRaw<{ service: string; location: string; count: number }[]>`
      SELECT c.name AS service, min(${location}) AS location, count(*)::int AS count
      ${from}
      GROUP BY c.name, lower(${location})
      ORDER BY count DESC, service, location LIMIT 20`,
    prisma.$queryRaw<
      {
        id: string;
        service: string;
        name: string | null;
        email: string | null;
        phone: string | null;
        location: string;
        latitude: number | null;
        longitude: number | null;
        source: string;
        updatedAt: Date;
      }[]
    >`
      SELECT i.id, c.name AS service, coalesce(i.name, p.full_name) AS name, i.email, i.phone,
        ${location} AS location, i.latitude, i.longitude, i.source, i.updated_at AS "updatedAt"
      FROM admin.service_interests i
      JOIN admin.vendor_categories c ON c.id = i.category_id
      LEFT JOIN public.profiles p ON p.id = i.customer_id
      WHERE ${Prisma.join(conditions, " AND ")}
      ORDER BY i.updated_at DESC, i.id
      LIMIT ${window.take} OFFSET ${window.skip}`,
  ]);

  return {
    services,
    areas,
    entries: toPage(entries, totals[0]?.total ?? 0, window),
  };
}

export async function getServiceWaitlist(...args: Parameters<typeof local_getServiceWaitlist>): Promise<Awaited<ReturnType<typeof local_getServiceWaitlist>>> {
  if (process.env.BACKEND_URL) {
    const { callBackend } = await import("@/lib/backend-client");
    return callBackend<Awaited<ReturnType<typeof local_getServiceWaitlist>>>("service-interests.actions.getServiceWaitlist", args);
  }
  return local_getServiceWaitlist(...args);
}
