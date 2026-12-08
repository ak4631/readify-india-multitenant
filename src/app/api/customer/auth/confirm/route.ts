import { z } from "zod";
import { confirmCustomerEmail, CustomerAuthError } from "@/lib/customer-auth";
import {
  authFailure,
  authResponseHeaders,
  guardAuthRequest,
  limitedAuthBody,
} from "@/lib/customer-auth-http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const input = z.object({
  userId: z.uuid(),
  token: z.string().regex(/^zcv_[A-Za-z0-9_-]{43}$/),
});
function page(verified: boolean) {
  const title = verified ? "Email verified" : "Verification link expired";
  const message = verified
    ? "Your email address is verified. Return to the ZEROTHAM app and sign in to get started."
    : "This link has expired, has already been used, or is invalid. Return to the app and request a new confirmation email.";
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} | ZEROTHAM</title></head><body style="margin:0;background:#f3f5ef;color:#25352b;font-family:Arial,Helvetica,sans-serif"><main style="max-width:460px;margin:12vh auto;padding:24px"><p style="font-weight:800;letter-spacing:3px;color:#285b36">ZEROTHAM</p><section style="background:#fff;padding:32px 24px;border:1px solid #e0e6dc;border-top:5px solid #9fc64a;border-radius:12px"><p style="color:#687a56;font-size:12px;letter-spacing:2px">EMAIL VERIFICATION</p><h1 style="font-size:28px;color:#23462d">${title}</h1><p style="line-height:1.7;color:#536157">${message}</p></section><p style="color:#788176;font-size:12px">A Better Way to Grow.</p></main></body></html>`,
    {
      status: verified ? 200 : 400,
      headers: {
        ...authResponseHeaders,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
  );
}
function failure(error: unknown) {
  if (
    error instanceof z.ZodError ||
    (error instanceof CustomerAuthError && error.status === 400)
  )
    return page(false);
  return authFailure(error);
}

// Opening the one-time link completes verification. HEAD checks never consume it.
export function HEAD() {
  return new Response(null, { headers: authResponseHeaders });
}
export async function GET(request: Request) {
  try {
    await guardAuthRequest(request);
    const url = new URL(request.url);
    const value = input.parse({
      userId: url.searchParams.get("userId"),
      token: url.searchParams.get("token"),
    });
    await confirmCustomerEmail(value.userId, value.token);
    return page(true);
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    await guardAuthRequest(request);
    const fields = new URLSearchParams(await limitedAuthBody(request));
    // Accept submissions from confirmation forms opened before this rollout.
    const value = input.parse({
      userId: fields.get("userId"),
      token: fields.get("token"),
    });
    await confirmCustomerEmail(value.userId, value.token);
    return page(true);
  } catch (error) {
    return failure(error);
  }
}
