import { describe, expect, it } from "vitest";
import { backendSessionCookie } from "@/lib/backend-session-cookie";

describe("backend session cookie transport", () => {
  it("preserves headers by default and existing HTTPS cookies", () => {
    const cookie = "__Secure-next-auth.session-token=token; preference=dark";
    expect(backendSessionCookie(cookie)).toBe(cookie);
    expect(
      backendSessionCookie(cookie, "__Secure-next-auth.session-token"),
    ).toBe(cookie);
  });
  it("translates an unchunked session without changing token bytes or other cookies", () => {
    expect(
      backendSessionCookie(
        "other=x; next-auth.session-token=abc.def; next-auth.session-token-extra=keep",
        "__Secure-next-auth.session-token",
      ),
    ).toBe(
      "other=x; __Secure-next-auth.session-token=abc.def; next-auth.session-token-extra=keep",
    );
  });
  it("supports a backend configured for HTTP cookie names", () => {
    expect(
      backendSessionCookie(
        "__Secure-next-auth.session-token.0=one",
        "next-auth.session-token",
      ),
    ).toBe("next-auth.session-token.0=one");
  });
  it("rejects unsupported cookie names", () => {
    expect(() => backendSessionCookie("", "invalid")).toThrow(
      "Invalid BACKEND_SESSION_COOKIE_NAME",
    );
  });
});
