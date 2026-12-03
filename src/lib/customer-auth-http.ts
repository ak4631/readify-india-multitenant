import { z } from "zod";
import {
  assertCustomAuth,
  CustomerAuthError,
  throttleAuth,
} from "./customer-auth";

export const authResponseHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
export async function limitedAuthBody(request: Request) {
  if (Number(request.headers.get("content-length")) > 4096)
    throw new CustomerAuthError("Request too large", 413);
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  if (reader) {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 4096) {
        await reader.cancel();
        throw new CustomerAuthError("Request too large", 413);
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}
export async function guardAuthRequest(request: Request) {
  assertCustomAuth();
  const header = process.env.CUSTOMER_AUTH_IP_HEADER;
  // The reverse proxy must overwrite this header, and direct backend ingress
  // must be blocked. Never infer trust from arbitrary X-Forwarded-For input.
  if (header) {
    if (!/^[a-z0-9-]+$/i.test(header))
      throw new Error("Invalid CUSTOMER_AUTH_IP_HEADER");
    const address = request.headers.get(header)?.trim();
    if (!address || address.length > 200)
      throw new CustomerAuthError("Invalid proxy configuration", 503);
    await throttleAuth(`ip:${address}`, 100);
  } else if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Configure CUSTOMER_AUTH_IP_HEADER on a trusted reverse proxy",
    );
  }
}
export function authFailure(error: unknown) {
  if (error instanceof CustomerAuthError)
    return Response.json(
      { error: error.message },
      {
        status: error.status,
        headers: {
          ...authResponseHeaders,
          ...(error.status === 429 ? { "Retry-After": "900" } : {}),
        },
      },
    );
  if (error instanceof z.ZodError || error instanceof SyntaxError)
    return Response.json(
      { error: "Invalid request" },
      { status: 400, headers: authResponseHeaders },
    );
  // Do not log request bodies, tokens, database exceptions or SMTP credentials.
  console.error("Customer authentication request failed");
  return Response.json(
    { error: "Authentication is temporarily unavailable. Please try again." },
    { status: 503, headers: authResponseHeaders },
  );
}
