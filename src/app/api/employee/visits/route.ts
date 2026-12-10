import { z } from "zod";
import {
  checkInByCode,
  checkOutVisit,
} from "@/server/actions/attendance.actions";
import {
  getVisitState,
  listExpectedToday,
  listInsideNow,
} from "@/server/actions/employee-visits.actions";
import { verifyEmployeeMobileToken } from "@/lib/employee-mobile-auth";

export const runtime = "nodejs";

const id = z.string().min(1).max(100);
const body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("expected"),
    vendorId: id,
    search: z.string().max(60).optional(),
  }),
  z.object({ action: z.literal("inside"), vendorId: id }),
  z.object({ action: z.literal("state"), vendorId: id, code: id }),
  z.object({ action: z.literal("check-in"), vendorId: id, code: id }),
  z.object({ action: z.literal("check-out"), visitId: id }),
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
    if (input.action === "expected")
      return Response.json(
        await listExpectedToday(input.vendorId, input.search),
      );
    if (input.action === "inside")
      return Response.json(await listInsideNow(input.vendorId));
    if (input.action === "check-out") {
      await checkOutVisit(input.visitId);
      return Response.json({ ok: true });
    }
    if (input.action === "check-in")
      await checkInByCode(input.code, input.vendorId);
    return Response.json(await getVisitState(input.code, input.vendorId));
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Request failed" },
      { status: 400 },
    );
  }
}
