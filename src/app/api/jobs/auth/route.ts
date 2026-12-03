import { timingSafeEqual } from "node:crypto";
import { deliverAuthEmails } from "@/lib/customer-auth-mail";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const supplied =
    request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (
    !secret ||
    Buffer.byteLength(secret) !== Buffer.byteLength(supplied) ||
    !timingSafeEqual(Buffer.from(secret), Buffer.from(supplied))
  )
    return new Response(null, { status: 401 });
  try {
    const result = await deliverAuthEmails();
    return Response.json(result, {
      status: result.failed ? 503 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    console.error("Customer authentication mail job failed");
    return Response.json(
      { error: "Email delivery unavailable" },
      { status: 503 },
    );
  }
}
