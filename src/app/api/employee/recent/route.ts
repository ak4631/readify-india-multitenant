import { listEmployeeConfirmations } from "@/server/actions/membership-activation.actions";
import { verifyEmployeeMobileToken } from "@/lib/employee-mobile-auth";
import { z } from "zod";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (
    !verifyEmployeeMobileToken(
      request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null,
    )
  )
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { vendorId } = z.object({ vendorId: z.string().optional() }).parse(await request.json().catch(() => ({})));
    return Response.json(await listEmployeeConfirmations(vendorId));
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "History unavailable" },
      { status: 400 },
    );
  }
}
