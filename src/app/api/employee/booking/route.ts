import { z } from "zod";
import { reviewMembershipBooking } from "@/server/actions/membership-activation.actions";
import { verifyEmployeeMobileToken } from "@/lib/employee-mobile-auth";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (
    !verifyEmployeeMobileToken(
      request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null,
    )
  )
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { code } = z
      .object({ code: z.string().trim().min(1).max(100) })
      .parse(await request.json());
    return Response.json(await reviewMembershipBooking(code));
  } catch (error) {
    return Response.json(
      {
        error: error instanceof Error ? error.message : "Booking lookup failed",
      },
      { status: 400 },
    );
  }
}
