import { z } from "zod";
import { refreshEmployeeSession } from "@/lib/employee-sessions";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const input = z
    .object({ refreshToken: z.string().regex(/^zemr_[A-Za-z0-9_-]{43}$/) })
    .safeParse(await request.json().catch(() => null));
  if (!input.success)
    return Response.json({ error: "Invalid request" }, { status: 400 });
  try {
    const result = await refreshEmployeeSession(input.data.refreshToken);
    return result
      ? Response.json(result)
      : Response.json({ error: "Session expired" }, { status: 401 });
  } catch {
    // Not a 401: the app must keep its session through a server fault.
    return Response.json({ error: "Please try again" }, { status: 503 });
  }
}
