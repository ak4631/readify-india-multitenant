# Local web portal with the deployed API

This worktree uses branch `feat/deployed-api-local`, based on the custom customer authentication branch. The original checkout and stable `main` branch remain separate.

The ignored `.env.local` is configured with:

```dotenv
BACKEND_URL=https://api.zerotham.com
NEXTAUTH_URL=http://localhost:3000
BACKEND_SESSION_COOKIE_NAME=__Secure-next-auth.session-token
BACKEND_SHARED_SECRET=
NEXTAUTH_SECRET=
```

Fill both secrets with the exact values from the deployed backend. `BACKEND_SHARED_SECRET` must contain at least 32 characters. Keep these values in `.env.local`; never commit them. The web portal needs no database credentials in split mode.

Run from this directory:

```sh
npm ci --ignore-scripts
# Generates types only; this URL is never used to connect to a database.
DIRECT_URL=postgresql://unused:unused@localhost:5432/unused npm run prisma:generate
npm run dev
```

Open http://localhost:3000. Restart after changing environment values. Staff login and actions go through the signed backend bridge; customer/payment requests use the existing Next.js proxy rewrites. Mobile uses the API directly.

The API is the deployed service, so bookings, profile updates and other writes affect its database. Backend checkout links still follow the deployed `CHECKOUT_BASE_URL`.

This worktree does not include the original checkout's uncommitted backend README edit. Merge this branch into stable only after reviewing and testing it.

## Verification on 7 December 2026

- Deployed `/health/live` and `/health/ready`: HTTP 200.
- Local `/login`: HTTP 200.
- Public catalog through the local API proxy: HTTP 200 after the backend database bootstrap and migrations.
- Backend transport, client and cookie translation tests: 11 passed.
- Staff login and session: authenticated as SUPER_ADMIN. Dashboard: HTTP 200 with platform content, after translating the local session cookie name for the HTTPS backend.

The HTTPS backend expects the secure NextAuth session cookie name. `BACKEND_SESSION_COOKIE_NAME` translates the forwarded server-to-server session cookie name before signing the request, including chunked cookies. It does not change browser cookie security or token contents. Leave it unset when frontend/backend cookie names already match.
