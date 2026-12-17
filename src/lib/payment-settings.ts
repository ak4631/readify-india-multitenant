import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

export async function getPaymentSettings(
  db: Prisma.TransactionClient = prisma,
) {
  const row = await db.paymentSettings.findUnique({
    where: { id: "platform" },
  });
  return {
    onlineEnabled: row?.onlineEnabled ?? true,
    offlineEnabled: row?.offlineEnabled ?? true,
    offlineHoldHours: row?.offlineHoldHours ?? 24,
    platformFeeEnabled: row?.platformFeeEnabled ?? true,
    platformFee: row ? Number(row.platformFee) : 6,
  };
}
