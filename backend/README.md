# ZEROTHAM backend

This is an independently built and deployed Node.js API service for the existing admin portal and React Native app. It retains the current Prisma models, SQL booking/seat functions, permissions, tenant checks, Razorpay flows, jobs, registration, ImageKit uploads and Firebase delivery.

The admin portal stays a Next.js server application. In split mode it calls the backend for data and actions and needs **no database or payment credentials**. Customer signup, email confirmation, password login/recovery and rotating sessions are owned by this backend. The mobile app uses `API_BASE_URL` for authentication, data queries and RPCs. Its historical `lib/supabase.ts` export is a compatibility facade with no Supabase SDK dependency. In custom mode, customer requests never contact Supabase. Staff authentication remains NextAuth and is separate from customer accounts.

## Start here on the VPS

For production, go directly to [VPS deployment with Caddy and Docker](#vps-deployment-with-caddy-and-docker). **Skip the local development steps below on the VPS.** The host needs Docker Engine, the Compose plugin and Caddy; no host Node.js, npm or `npm ci` is required for the backend.

`dc build backend` runs the Dockerfile's `npm ci` and backend build inside the image build environment. Migrations and initial seeding also run inside the separate migration container. Start the built backend with `dc up -d backend`. The VPS section defines `dc` and the environment/Compose files it requires; follow that section in order.

## Local development setup (host Node.js only)

These steps are for developing outside Docker on your development machine. They are not prerequisites for the Dockerized VPS deployment.

Run commands from `readify-india-multitenant`, using Node.js 24 or later and the checked-in lockfile.

1. Install dependencies: `npm ci`.
2. Copy `backend/.env.example` to `backend/.env`. Set `DATABASE_URL` and `DIRECT_URL` to your PostgreSQL database. For the supplied local container, both are `postgresql://zerotham:PASSWORD@localhost:5432/zerotham`. Use a URL-safe development password or percent-encode it in the connection URLs.
3. Set the same independently generated `BACKEND_SHARED_SECRET` (at least 32 characters) and `NEXTAUTH_SECRET` on the frontend and backend. Generate each with `openssl rand -hex 32`. On both processes set `NEXTAUTH_URL=http://localhost:3000`. Leave `BACKEND_URL` absent from `backend/.env`.
4. Start PostgreSQL: `POSTGRES_PASSWORD=PASSWORD docker compose -f compose.backend.yaml up -d postgres`.
5. For a **new empty database**, run `npm run backend:migrate -- --bootstrap`. Subsequent deployments use `npm run backend:migrate` without that flag. Bootstrap refuses existing identity or application tables.
6. Configure `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `backend/.env`, then run `npm run backend:seed`. Configure customer auth and SMTP below, plus the remaining service credentials for features you use. Booking phone OTP is separate from email authentication: its real SMS delivery is still unimplemented. The current temporary flow uses `BOOKING_OTP_MODE=static` and accepts `123456` without sending SMS. Static verification does not prove phone ownership. Set `BOOKING_OTP_MODE=disabled` to turn this flow off.
7. Start the backend: `npm run backend:dev` (port 4000).
8. Set these in the frontend's root `.env`, keeping service/database secrets only in `backend/.env` when running split mode:

   ```dotenv
   BACKEND_URL=http://localhost:4000
   BACKEND_SHARED_SECRET=<same value as backend>
   NEXTAUTH_SECRET=<same value as backend>
   NEXTAUTH_URL=http://localhost:3000
   ```

   Start the frontend with `npm run dev`. Restart/rebuild after changing `BACKEND_URL`; the public API rewrites are part of Next.js configuration. The frontend proxies the existing `/api/customer/*`, `/api/payments/*`, `/api/jobs/*` and `/api/registration` paths to preserve existing URLs. Browser staff auth remains at frontend `/api/auth/*`.

9. In `application-readify/.env`, set `API_BASE_URL` to the externally reachable backend URL; Supabase URL/keys are no longer used by this app. A physical device needs your development machine's LAN address or a test HTTPS URL, rather than `localhost`. Run the mobile dependency install and iOS pod install for `react-native-keychain`, then rebuild the native app. Rebuild after changing embedded environment values. `CHECKOUT_BASE_URL` on the backend must point to the frontend, which renders `/checkout/[id]`.

For a local container trial after the host-run migrations and seed above, use `POSTGRES_PASSWORD=PASSWORD docker compose -f compose.backend.yaml up --build -d backend`. Container database connections use the `postgres` hostname automatically. For the VPS, use the fully containerized migration, seed and runtime procedure in [VPS deployment with Caddy and Docker](#vps-deployment-with-caddy-and-docker).

## Builds and source ownership

For host-based local development, `npm run backend:build` prepares and builds the backend independently of the frontend. `npm run backend:start` serves it on port 4000. `npm run build` continues to build the frontend.

The existing `src/server/actions`, `src/lib`, `src/config`, `src/types`, Prisma schema and migrations remain the authoritative business source. The action bridge keeps the current action signatures and types. `scripts/connect-backend.cjs` adds bridges for new exported actions and generates the explicit operation registry. `scripts/prepare-backend.mjs` copies only backend-relevant source into ignored `backend/src`; it omits staff-auth routes, UI pages, frontend proxy and components. Additional backend-only route handlers live in `backend/routes`. Edit authoritative source, not generated copies, then run `npm run backend:prepare`.

Leaving frontend `BACKEND_URL` empty preserves single-process development. With it set, Prisma access on the frontend fails closed, including accidental new direct queries. New page queries should use a permission-checked Server Action. Backend deployments must leave `BACKEND_URL` unset to avoid forwarding loops.

Staff calls use a fixed action allowlist, HTTPS, a server-only HMAC secret and a timestamp signed together with the request body and session cookie. Original actions recheck permissions and current account status on the backend. The frontend never supplies a trusted staff user ID. Uploads, dates and undefined arguments survive the transport; cache invalidations return to the frontend.

## PostgreSQL and existing data

For an existing shared Supabase database retained temporarily during migration, explicitly use `CUSTOMER_AUTH_PROVIDER=supabase`, its `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY`, and `CUSTOMER_IDENTITY_STORAGE=supabase`. Do **not** bootstrap it. This rollback mode is for old mobile builds only; the new mobile app requires custom auth. There is no automatic token fallback between providers.

For an independent PostgreSQL database, use `CUSTOMER_AUTH_PROVIDER=custom` and `CUSTOMER_IDENTITY_STORAGE=postgres`. The bootstrap supplies `auth.users`, `public.profiles`, `auth.uid()` and compatibility roles used by the existing SQL. The new `customer_auth` schema stores private credentials, sessions, challenges, throttles and an encrypted mail queue. Its migration references the existing identity UUIDs without changing business ownership. Customer names are editable through the API; ownership, role and active status are controlled by the server. Private SQL views/functions receive a verified, transaction-local customer ID. No caller can invoke arbitrary SQL or an unlisted function.

A fresh database starts empty. Existing production data is **not automatically transferred**. Before cutting over an existing installation, take a tested backup and restore all dependent application data, profiles, customer IDs and migration history in a staging database. Reconcile identity mirrors with the existing customer IDs and verify bookings/payments before switching traffic. Do not point the mobile app at an empty database and expect its old bookings to appear.

The portable migration runner checks original SHA-256 checksums and records the existing Prisma migration history under an advisory lock. Each migration commits separately for enum changes. Like the repository's verified test rollout, it treats the historical `20260927130000_apply_pending_seat_rollout` delta as already represented by the preceding baseline and omits two PG18-only cosmetic NOT NULL renames on the PG17 target. These narrowly defined adaptations live in `backend/database/migration-sql.mjs`; historical SQL files are unchanged. Existing history/checksum disagreements stop the runner for review. Do not mix this portable fresh-install rollout with `prisma migrate dev` or `db push` on production.

## Custom customer authentication and Supabase shutdown

Set these **on the backend only**:

```dotenv
CUSTOMER_AUTH_PROVIDER=custom
CUSTOMER_IDENTITY_STORAGE=postgres
CUSTOMER_AUTH_SECRET=<independent random secret of at least 32 characters>
CUSTOMER_AUTH_PUBLIC_URL=https://api.your-domain.example
CUSTOMER_AUTH_IP_HEADER=x-real-ip
SMTP_HOST=<mail server>
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=<username>
SMTP_PASSWORD=<password>
SMTP_FROM=ZEROTHAM <accounts@your-domain.example>
```

Generate `CUSTOMER_AUTH_SECRET` independently of the staff/HMAC secrets. It protects short recovery codes and encrypts pending mail. Keep it stable across replicas and restarts. Changing it invalidates outstanding challenges and makes old queued mail unreadable; drain/clear the queue and reissue challenges when rotating it. SMTP uses verified TLS in production (implicit TLS on 465 or required STARTTLS). Local development can use a local SMTP capture server; no test code is returned through the API or written to logs.

Your trusted reverse proxy must **overwrite** `CUSTOMER_AUTH_IP_HEADER` with a verified client address, not append client-supplied values. Block direct access to the application port. With an additional proxy chain, configure the edge to establish the trusted address rather than blindly trusting arbitrary `X-Forwarded-For`. Production auth fails closed if this setting or the header is missing. Leave the setting empty for local development without a proxy. Keep HTTPS enforced at ingress, auth responses uncached, and confirmation query strings out of access logs. Opening a valid confirmation link verifies the email directly without asking for the account password. Links expire after 24 hours and are single-use; invalid, expired or already-used links show an expired-link page. HEAD requests do not consume links; an automated scanner that follows the link with GET can complete verification. Confirmation and password-recovery emails include branded HTML and plain-text alternatives.

Schedule `POST /api/jobs/auth` at least once per minute with `Authorization: Bearer <CRON_SECRET>`. The job leases and sends up to ten messages per call, retries failures and cleans expired sessions/challenges/throttles. Run it more frequently or increase worker capacity for larger mail volumes. Signup/recovery enqueue encrypted mail transactionally. Signup and confirmation resend return a generic response for existing and absent accounts; recovery returns 404 when there is no active account for the address. Monitor failures and queue age: recovery codes expire in ten minutes, confirmation links in 24 hours. API requests do not wait on account-dependent SMTP responses. Job failures do not log recipient addresses, SMTP exceptions or message bodies.

`POST /api/customer/auth` accepts the allowlisted actions `signup`, `login`, `resend_confirmation`, `recover`, `reset_password`, `refresh` and `logout`. New passwords use bcrypt cost 12 and are limited to 8–72 UTF-8 bytes. Recovery verifies a six-digit email code and changes the password in one transaction, revoking every old session before issuing a new one. Codes are single-use, limited to five guesses, and rate limited per account and trusted client address. This email recovery is distinct from booking phone verification.

Sessions use independent random 256-bit opaque access/refresh tokens. Only SHA-256 hashes are stored. Access tokens last 15 minutes; session families expire after 30 days. Refresh rotates both tokens; reusing a consumed refresh token revokes its whole family. Logout revokes the family, and suspended/deactivated accounts lose access on the next backend request. Mobile persistence uses iOS Keychain/Android Keystore through `react-native-keychain`, with foreground/on-demand refresh and serialized credential changes. Old Supabase sessions in AsyncStorage are intentionally not imported: users log in again.

For existing customers, perform this staging sequence before a production maintenance window:

1. Back up and restore business data with the original UUIDs, profiles and migration history. Apply the new migration through `npm run backend:migrate`; bootstrap only a genuinely empty target. Do not restore Supabase's managed auth internals over the private compatibility schema.
2. Put the source's direct database connection in backend-only `AUTH_SOURCE_DATABASE_URL` and the independent target connection in `DIRECT_URL`. Use verified TLS for remote connections and a source role with read-only access to the required auth/profile tables. Never put either value in the mobile app.
3. Run `npm run backend:import-auth` for a **read-only source dry run**. It validates account IDs, normalized email uniqueness, bcrypt hash compatibility and MFA/SSO limitations. Then run `npm run backend:import-auth -- --apply` to import credentials into the target transactionally. The script prints counts only. It preserves UUIDs and bcrypt hashes, including confirmation/suspension state; reruns skip existing matching credentials and never overwrite a changed password. Target identity conflicts abort the transaction. Dry run validates source compatibility; target conflicts are checked on apply, so rehearse apply against a restored staging target.
4. The importer refuses phone-only/anonymous, duplicate-email, unsupported-hash, MFA and SSO accounts. Resolve those explicitly before migration rather than weakening their login policy. Passwordless/social accounts with email can be imported without a password and must use email recovery; social sign-in itself is not implemented by the new client. Imported unconfirmed users must confirm or recover their email.
5. Verify imported password login, new signup/confirmation/resend, recovery, logout, token expiry/replay, suspension, bookings, payment/refund callbacks and push on real devices against the restored staging server. Confirm SMTP actually delivers and the mail scheduler runs. Automated PGlite/Jest tests do not replace this check.
6. During final cutover, stop source writes, repeat the application-data restore/reconciliation and perform the final auth import against a fresh target without concurrent signup/password changes. Deploy the backend and release/require the updated mobile app with its new `API_BASE_URL`. Old mobile binaries still use Supabase Auth and cannot authenticate in custom mode; require an upgrade. Keep staff `NEXTAUTH_SECRET` stable if preserving staff sessions.
7. Remove `AUTH_SOURCE_DATABASE_URL` and any legacy Supabase credentials from runtime secrets. Keep the source project available for rollback until account/data reconciliation, the native rollout and monitoring are verified. Only then shut down the hosted project. This implementation does not perform a live import, deploy, send mail or delete a Supabase project automatically.

## VPS deployment with Caddy and Docker

The production target is a Linux VPS running Dockerized backend and PostgreSQL services, with Caddy terminating HTTPS and proxying to the backend. The example below runs Caddy as a **host system service**, which matches the loopback-only port mappings in `compose.backend.yaml`.

```text
Admin domain -> Next.js frontend -> https://api.your-domain.example
Mobile API_BASE_URL ----------------------^
Razorpay webhooks / scheduled jobs --------^
                                          |
                                    Caddy :443 (VPS host)
                                          |
                                  127.0.0.1:4000
                                          |
                                    backend container
                                          |
                                  postgres:5432 (Docker)
                                          |
                                  backend_postgres volume
```

The frontend remains a separate Next.js server deployment; `compose.backend.yaml` supplies only the backend and database. ImageKit, Firebase, Razorpay and SMTP retain their existing roles.

### 1. Prepare the VPS and environment

Install Docker Engine with the Compose plugin and Caddy on the VPS. Enable Docker and Caddy to start on boot. Point the API domain's DNS A record (and AAAA record only if IPv6 is configured) at the VPS. Allow inbound TCP 80/443 to Caddy and restrict SSH to your administration addresses. Keep 4000 and 5432 private; the supplied Compose file publishes both only on `127.0.0.1`.

Clone the repository on the VPS and run all following Docker commands from its root. Copy `backend/.env.example` to `backend/.env`, restrict it with `chmod 600 backend/.env`, and configure the service credentials and independent secrets described above. Create a separate protected `backend/.env.compose` for Compose interpolation:

```dotenv
POSTGRES_PASSWORD=<random hex password from openssl rand -hex 32>
```

Run `chmod 600 backend/.env.compose` and keep both environment files out of version control and image builds. The repository's `.dockerignore` excludes them. Using a hex database password avoids URL-encoding issues in the supplied Compose connection string. Keep the password stable after database initialization; changing the environment file alone does not change an existing PostgreSQL role's password.

For this container deployment, set these values in `backend/.env` (replace the domains and password):

```dotenv
DATABASE_URL=postgresql://zerotham:<same POSTGRES_PASSWORD>@postgres:5432/zerotham
DIRECT_URL=postgresql://zerotham:<same POSTGRES_PASSWORD>@postgres:5432/zerotham
NEXTAUTH_URL=https://admin.your-domain.example
CUSTOMER_AUTH_PROVIDER=custom
CUSTOMER_IDENTITY_STORAGE=postgres
CUSTOMER_AUTH_PUBLIC_URL=https://api.your-domain.example
CUSTOMER_AUTH_IP_HEADER=x-real-ip
CHECKOUT_BASE_URL=https://admin.your-domain.example
BOOKING_OTP_MODE=static
```

Leave `BACKEND_URL` unset in the backend environment. Compose supplies the runtime `DATABASE_URL` automatically; the migration/seed container needs the explicit `DIRECT_URL` above. Container URLs use `postgres`, whereas host-run development commands use `localhost`. Configure SMTP, `CRON_SECRET`, payment/webhook credentials and the other required secrets before exposing traffic. Match `NEXTAUTH_SECRET` and `BACKEND_SHARED_SECRET` with the frontend.

### 2. Build, migrate and start the containers

Create `compose.backend.vps.yaml` locally on the VPS as a production override (this example is documentation; the file is not shipped in the repository):

```yaml
services:
  postgres:
    restart: unless-stopped
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
  backend:
    restart: unless-stopped
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
  migrate:
    image: zerotham-backend-migrate:local
    env_file: backend/.env
    environment:
      BACKEND_URL: ""
    profiles: [tools]
    depends_on:
      postgres:
        condition: service_healthy
```

Define this shell helper for the remaining commands. Recreate it in new shells. Use the same Compose project name and files on every deployment; for an existing installation, retain its original project name so Docker uses the existing database volume.

```sh
dc() {
  docker compose -p zerotham --env-file backend/.env.compose \
    -f compose.backend.yaml -f compose.backend.vps.yaml "$@"
}

dc config --quiet
dc up -d postgres
dc build backend
docker build -f backend/Dockerfile --target migrate -t zerotham-backend-migrate:local .

# First installation into a genuinely empty database ONLY:
dc run --rm migrate node scripts/backend-migrate.mjs --bootstrap

# Existing database / subsequent releases: use this INSTEAD of bootstrap.
# dc run --rm migrate

# First installation: configure SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD, then:
dc run --rm migrate node --import tsx prisma/seed.ts

dc up -d backend
```

Run migrations as a separate one-off container before updating the backend; never migrate on every application startup. Back up existing data and schedule a maintenance window for migrations that may block writes or be incompatible with the running release. The migration image contains tooling absent from the runtime image. Seeding is an initial setup step, not a release step.

### 3. Configure Caddy HTTPS and trusted client IPs

Add the API site to the host's `/etc/caddy/Caddyfile`, preserving any other sites:

```caddyfile
api.your-domain.example {
    reverse_proxy 127.0.0.1:4000 {
        header_up X-Real-IP {remote_host}
    }
}
```

Caddy obtains and renews certificates and redirects HTTP to HTTPS when DNS, reachable ports and persistent writable certificate storage are configured; see [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https). The explicit upstream header overwrites a caller-supplied `X-Real-IP` with the connecting client address, matching `CUSTOMER_AUTH_IP_HEADER=x-real-ip`; see [Caddy reverse proxy headers](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#headers).

This example assumes clients connect directly to Caddy. If a CDN or another proxy precedes it, configure trusted proxy ranges and verified client-IP handling before using that address for auth throttling. Keep backend ingress private. If Caddy is containerized instead, attach it to the backend's Docker network and proxy to `backend:4000`; `127.0.0.1` inside the Caddy container refers to Caddy itself. Publish only Caddy's 80/443 ports and persist its `/data` and `/config` directories.

Validate and reload the host configuration:

```sh
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
curl --fail https://api.your-domain.example/health/live
curl --fail https://api.your-domain.example/health/ready
```

Liveness checks the process; readiness checks PostgreSQL and returns 503 when the database is unavailable. Do not cache authenticated API responses or signed internal-dispatch requests. Preserve authorization headers, cookies, query strings and HTTP methods. Keep confirmation tokens/query strings out of Caddy access logs and any upstream request logs; the minimal site above does not enable access logging.

### 4. Connect clients, webhooks and scheduled jobs

Set frontend `BACKEND_URL=https://api.your-domain.example`, matching staff/HMAC secrets, and `NEXTAUTH_URL=https://admin.your-domain.example`, then rebuild/restart the frontend. Set mobile `API_BASE_URL` to the API HTTPS origin and rebuild the native app. Keep `CHECKOUT_BASE_URL` on the frontend domain. Customers log in again after migrating from Supabase; preserving staff sessions requires the same NextAuth secret.

Configure Razorpay webhooks at `https://api.your-domain.example/api/payments/webhook`. Use host cron or systemd timers to POST to `/api/jobs/auth` at least once per minute and `/api/jobs/payments` at your payment-reconciliation interval. Both calls require `Authorization: Bearer <CRON_SECRET>`. Keep the token in a protected scheduler environment/configuration rather than embedding it in a public crontab or logs. Monitor non-2xx results and avoid overlapping runs. The Compose stack does not create these schedules automatically.

### 5. Updates, logs and backups

For each release, take a database backup, check out the reviewed revision, rebuild the backend and migration images, run `dc run --rm migrate`, then run `dc up -d backend`. Check readiness and smoke-test staff login, customer auth/email delivery, bookings, checkout, webhooks and scheduled jobs before completing the rollout. A single backend container can have a brief interruption during recreation.

```sh
dc ps
dc logs --tail=100 backend postgres
sudo journalctl -u caddy --since "30 minutes ago"

# Logical backup; store this file in a protected backup directory.
umask 077
dc exec -T postgres pg_dump -U zerotham -d zerotham -Fc > zerotham-backup.dump
```

Keep encrypted backups off the VPS with a retention policy and rehearse restores into an isolated staging database. A Docker volume persists across container recreation but does not protect against VPS/disk loss. Never run `docker compose down -v` on the production stack: it deletes the database volume. Keep copies of the protected runtime configuration and Caddy configuration/certificate storage. For recovery, restore a verified database backup with its matching application revision; rolling back an image alone does not undo migrations. Use verified TLS for any database connection that leaves the VPS.

## Verification

```sh
npm test
npm run test:integration
npm run backend:build
npm run build
# In application-readify:
npx tsc --noEmit
npm test -- --runInBand
```

`tests/integration/separate-backend.test.ts` runs the actual bootstrap and portable migration chain on disposable PostgreSQL-compatible PGlite, then checks customer isolation and write restrictions. Transport tests cover signatures, stale requests, dates and multipart files. Native Jest tests cover the API data adapter. A real VPS/Caddy/container staging smoke test is still required before production cutover.

## Query efficiency audit (2026-11-27)

The customer history read path is now `GET /api/customer/history?kind=bookings|subscriptions&limit=50&offset=0`. Limits are validated (maximum 100), ordering is deterministic, and ownership comes from the verified customer token. The mobile histories initially fetch 50 rows and expose Load more. Booking tabs filter in SQL before pagination so older upcoming bookings are not hidden behind recent completed bookings. Payment metadata is joined only for the selected history targets. Deploy the backend before releasing the mobile changes; older pagination clients can continue using the existing data/RPC endpoints only while their authentication provider is supported. Supabase-auth binaries require an upgrade at the custom-auth cutover.

Implemented reductions:

| Read path                        | Before                                                                                                  | After                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer booking history         | Three sequential API requests, three token verifications, up to 500 rows per source, all payment orders | One API request and token verification; one transaction-context query plus one paginated SQL query with payment metadata                    |
| Customer subscription history    | Two sequential API requests and all customer payment metadata                                           | One authenticated request; payment metadata for the current page only                                                                       |
| Active subscription lookup       | Load subscription/payment history and filter on the device                                              | Filter vendor and active status in SQL, limit one                                                                                           |
| Platform dashboard               | 16 logical database queries, including unused recent listings                                           | Nine logical queries; vendor counts and live category distribution share one grouped scan; initial client data remains fresh for 30 seconds |
| Partner customers                | Six business queries plus a profile lookup; load all subscriptions and paginate in JavaScript           | One SQL statement returns totals and the current page, with profile/payment details for that page                                           |
| Order-status polling             | Global expiry batch could update 100 unrelated checkouts                                                | Expiry work restricted to the requested order; scheduled jobs retain the global batch                                                       |
| Admin lists                      | Full vendor, related plan/vendor, and payment-order records                                             | Explicit fields for listing, subscription, review, pending-payment and payment-ledger tables                                                |
| Vendor bookings                  | Two profile lookups; full seat rows                                                                     | One combined profile lookup and only seat IDs/labels; skip empty seat lookups                                                               |
| Public nearby/availability calls | Logged-in mobile requests perform token lookup and server-side verification                             | No token for `nearby_vendors`, `get_slot_availability`, or `get_purchase_options`; banners retain identity/location context                 |

`20261127120000_query_efficiency_indexes` adds ten indexes: customer ID + history order on bookings/flex bookings/subscriptions; payment status + expiry; vendor + payment creation order; customer + open attendance; listing image selection order; published top-rated listings by category and rating (partial index); profile creation order; and the profile ID text expression used by legacy text-ID joins. Modeled indexes are also recorded in `prisma/schema.prisma`. Profile lookup/checkout validation now compares native UUID IDs where possible. Identity mirroring avoids rewriting unchanged email values. Single-row data requests read at most two rows, retaining multiple-result detection.

The migration is additive and must be applied to the target database through the existing migration process. It has been verified on disposable PostgreSQL-compatible PGlite, not applied to a live Supabase project. Index creation uses regular `CREATE INDEX` and can block writes on each indexed table while it runs; schedule the production migration appropriately for table size and traffic.

Audit limits: the legacy generic data endpoint still supports its existing 500-row ceiling for old clients. Legacy directory/wishlist reads, per-listing editors/catalogs, occupancy calculations and the Plans page's per-vendor plan/draft calls remain distinct workloads; they are not covered by a claim that every query is paginated. Full rows used for editing, revision snapshots or payment state transitions were retained where the operation needs them. The largest time-dependent availability functions still require production query-plan and timing evidence before rewriting their booking rules.

Validate impact using the same traffic window before and after deployment: query duration and calls in Supabase Query Performance, active connections, actual memory/swap, and memory commitment relative to the commit limit. Use representative `EXPLAIN (ANALYZE, BUFFERS)` plans to confirm index selection. No live latency or memory reduction is claimed from local tests.

### Mobile query follow-up

The data endpoint now accepts an optional bounded `offset` and a parameterized `search` on `published_listings` only. Search is applied before ordering/limits, so directory pages can return only the fields displayed on cards. Memberships accept validated `limit` (maximum 100) and `offset` parameters and apply the page before signing photo URLs; old clients without these parameters retain their existing response. Deploy the backend before the updated mobile app. No SQL migration is required for these API changes.

New mobile builds load directory cards and notifications in pages of 30, reviews in pages of 20 and membership cards in pages of 50, in addition to the previously paginated booking/subscription history. Availability request bursts, duplicate reads and offscreen polling are controlled on the client; see the application repository README for cache lifetimes and lifecycle behavior.
