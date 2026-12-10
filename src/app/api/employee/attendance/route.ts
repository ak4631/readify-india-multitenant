import { z } from "zod";
import {
  checkInStaff,
  checkOutStaff,
  getMyAttendance,
} from "@/server/actions/staff-attendance.actions";
import { verifyEmployeeMobileToken } from "@/lib/employee-mobile-auth";

export const runtime = "nodejs";

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({
    action: z.literal("check-in"),
    vendorId: z.string().min(1).max(100),
  }),
  z.object({ action: z.literal("check-out") }),
]);

export async function POST(request: Request) {
  if (
    !verifyEmployeeMobileToken(
      request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null,
    )
  )
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const input = body.parse(await request.json());
    if (input.action === "check-in") await checkInStaff(input.vendorId);
    if (input.action === "check-out") await checkOutStaff();
    return Response.json(await getMyAttendance());
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "Attendance unavailable",
      },
      { status: 400 },
    );
  }
}
