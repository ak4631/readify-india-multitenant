import { getCurrentSession, requirePermission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function POST() {
  const session = await getCurrentSession();
  if (!session?.user)
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await requirePermission("payment.review");
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: session.user.id },
      select: {
        listingAssignments: {
          orderBy: { vendor: { name: "asc" } },
          select: {
            vendor: {
              select: {
                id: true,
                name: true,
                category: { select: { name: true } },
                address: { select: { city: true, state: true } },
              },
            },
          },
        },
      },
    });
    return Response.json(
      user.listingAssignments.map(({ vendor }) => ({
        id: vendor.id,
        name: vendor.name,
        categoryName: vendor.category.name,
        location: [vendor.address?.city, vendor.address?.state]
          .filter(Boolean)
          .join(", "),
      })),
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Outlets unavailable" },
      { status: 400 },
    );
  }
}
