import { customerAuthInput, executeCustomerAuth } from "@/lib/customer-auth";
import {
  authFailure,
  authResponseHeaders,
  guardAuthRequest,
  limitedAuthBody,
} from "@/lib/customer-auth-http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try {
    await guardAuthRequest(request);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return Response.json(
        { error: "Expected application/json" },
        { status: 415, headers: authResponseHeaders },
      );
    const input = customerAuthInput.parse(
      JSON.parse(await limitedAuthBody(request)),
    );
    return Response.json(await executeCustomerAuth(input), {
      headers: authResponseHeaders,
    });
  } catch (error) {
    return authFailure(error);
  }
}
