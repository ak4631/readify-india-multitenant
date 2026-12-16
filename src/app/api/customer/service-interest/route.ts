import { z } from "zod";
import { requireCustomer, apiFailure } from "@/lib/customer-api";
import { limitedAuthBody } from "@/lib/customer-auth-http";
import { CustomerAuthError } from "@/lib/customer-auth";
import {
  recordServiceInterest,
  serviceInterestSchema,
  ServiceInterestError,
  throttleServiceInterest,
} from "@/lib/service-interest";

// Public, cookie-less endpoint that the website calls from another origin.
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "private, no-store",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });

export function OPTIONS() {
  return new Response(null, { status: 204, headers });
}

export async function POST(request: Request) {
  try {
    const customer = request.headers.has("authorization")
      ? await requireCustomer(request)
      : null;
    if (customer) await throttleServiceInterest(customer.id, 30);
    else {
      const trusted = process.env.CUSTOMER_AUTH_IP_HEADER;
      const address = trusted
        ? request.headers.get(trusted)
        : request.headers.get("x-forwarded-for")?.split(",")[0];
      await throttleServiceInterest(address?.trim() || "unknown", 10);
    }
    const input = serviceInterestSchema.parse(
      JSON.parse(await limitedAuthBody(request)),
    );
    await recordServiceInterest(input, customer?.id ?? null);
    // Same answer for new and repeat requests: it must not reveal who signed up.
    return reply({ registered: true });
  } catch (error) {
    if (
      error instanceof ServiceInterestError ||
      error instanceof CustomerAuthError
    )
      return reply({ error: error.message }, error.status);
    if (error instanceof z.ZodError)
      return reply({ error: error.issues[0].message }, 400);
    if (error instanceof SyntaxError)
      return reply({ error: "Invalid request" }, 400);
    const failure = apiFailure(error);
    return reply(await failure.json(), failure.status);
  }
}
