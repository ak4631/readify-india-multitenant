import { z } from "zod";
import { signOutEmployee } from "@/lib/employee-sessions";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const input = z
    .object({ refreshToken: z.string().min(1).max(100) })
    .safeParse(await request.json().catch(() => null));
  if (!input.success)
    return Response.json({ error: "Invalid request" }, { status: 400 });
  try {
    await signOutEmployee(input.data.refreshToken);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "Please try again" }, { status: 503 });
  }
}
