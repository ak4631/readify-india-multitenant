// Translate only the server-to-server cookie header. Browser cookie security
// remains controlled by NextAuth and the frontend's own HTTPS configuration.
export function backendSessionCookie(cookie: string, target?: string): string {
  if (!target) return cookie;
  if (
    target !== "next-auth.session-token" &&
    target !== "__Secure-next-auth.session-token"
  ) {
    throw new Error("Invalid BACKEND_SESSION_COOKIE_NAME");
  }
  return cookie.replace(
    /(^|;\s*)(?:__Secure-)?next-auth\.session-token(\.\d+)?=/g,
    (_match, separator: string, chunk: string | undefined) =>
      `${separator}${target}${chunk ?? ""}=`,
  );
}
