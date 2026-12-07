# Supabase sample test dataset

Prepared on 7 December 2026 in the isolated `feat/deployed-api-local` branch.

The existing Supabase source contains 8 listings, 9 plans, 7 bookings and 9 customer profiles. The generator reads business templates in a repeatable-read, read-only transaction. It does not read customer records, auth credentials, staff passwords or sessions.

The generated batch adds:

- 100 visibly marked `[LOAD TEST]` listings, based on the 8 source listings, retaining their categories and publication statuses.
- Source listing descriptions, addresses, facilities, image URLs and plan definitions, with new IDs and synthetic business contact values.
- One test organization and 100 synthetic customer profiles under `fixture.invalid`. Customer login credentials are not created.
- 1,000 synthetic bookings with historical and upcoming dates, seat reservations for active visits, customer snapshots and offline payment records. These records never call a payment gateway or enqueue customer mail.
- Consistent test opening hours, 25 seats per library, and an additional one-hour test plan for each listing.

The actual prepared batch has 12 listings exposed through the public discovery view. Other listings retain sample draft/review/category availability states and can be inspected in the staff portal. This dataset supports functional checks and a small-volume baseline; it does not by itself measure concurrency or establish capacity.

## Generate

From this worktree:

```sh
node scripts/build-load-fixture.mjs ../../readify-india-multitenant/.env
```

Artifacts are stored in ignored `.local-data/loadtest-v1/import.sql` and `cleanup.sql`. Treat them as internal business samples. The SQL contains no database credentials. The import uses the existing active SUPER_ADMIN as the creator; it does not change the admin account or category launch flags.

## Load on the VPS

From a local terminal, copy the generated file:

```sh
scp .local-data/loadtest-v1/import.sql root@api.zerotham.com:/var/www/zerotham-backend/loadtest-v1-import.sql
```

Then, in the existing VPS session:

```sh
cd /var/www/zerotham-backend
docker exec -i zerotham-backend-postgres-1 \
  sh -c 'exec psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < loadtest-v1-import.sql
```

The import applies in a transaction under an advisory lock. It skips a complete existing batch; partial or conflicting batches stop rather than overwriting data. Expected final counts are 100 listings, 1,000 bookings and 100 customer profiles. Refresh the portal after import; no application rebuild is required.

## Remove the test batch

Copy `cleanup.sql` to the VPS in the same way, then pipe it into the same PostgreSQL command. Cleanup targets the reserved `loadtest-v1` IDs and synthetic customer IDs. Unexpected dependencies stop and roll back cleanup. Do not use these fixtures for real purchases or add real records beneath them.

## Verification

The integration test bootstraps a disposable PGlite PostgreSQL-compatible database, applies the full migration chain and verifies import, repeat import, customer-credential exclusion, offline payments, cleanup and preservation of the existing admin. The actual Supabase-derived SQL was also independently executed on a disposable migrated database: 100 listings, 1,000 bookings, 100 profiles, 1,000 offline payment records and 12 public listings; repeat import and cleanup passed.

Live deployment has not been modified: automated SSH authentication to the VPS is unavailable. Real PostgreSQL execution and portal verification remain pending the server import.
