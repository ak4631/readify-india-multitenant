import { z } from "zod";
import { confirmCustomerEmail } from "@/lib/customer-auth";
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
function page(content: string) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ZEROTHAM email confirmation</title></head><body><main><h1>ZEROTHAM</h1>${content}</main></body></html>`,
    {
      headers: {
        ...authResponseHeaders,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
  );
}
// A mail scanner opening the link must not consume the confirmation token.
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const value = input.parse({
      userId: url.searchParams.get("userId"),
      token: url.searchParams.get("token"),
    });
    return page(
      `<p>Enter the password you chose when creating your account, then confirm your email address. If you did not create this account, close this page.</p><form method="post" action="/api/customer/auth/confirm"><input type="hidden" name="userId" value="${value.userId}"><input type="hidden" name="token" value="${value.token}"><label>Account password <input type="password" name="password" autocomplete="current-password" required maxlength="1024"></label><button type="submit">Confirm email</button></form><p>If you do not know this password, return to the app and use Forgot Password to recover your account.</p>`,
    );
  } catch (error) {
    return authFailure(error);
  }
}
export async function POST(request: Request) {
  try {
    await guardAuthRequest(request);
    const fields = new URLSearchParams(await limitedAuthBody(request));
    const value = input
      .extend({ password: z.string().min(1).max(1024) })
      .parse({
        userId: fields.get("userId"),
        token: fields.get("token"),
        password: fields.get("password"),
      });
    await confirmCustomerEmail(value.userId, value.token, value.password);
    return page(
      "<p>Your email is confirmed. Return to the ZEROTHAM app and log in.</p>",
    );
  } catch (error) {
    return authFailure(error);
  }
}
