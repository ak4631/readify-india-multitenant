// Server-only, explicit one-time credential import. Never run from mobile.
import { Client } from "pg";
import { pathToFileURL } from "node:url";

export function validateAuthImport(rows) {
  const emails = new Set(),
    ids = new Set();
  for (const row of rows) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        row.id,
      ) ||
      !row.email ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)
    )
      throw new Error(
        "Import requires UUID accounts with email addresses; resolve unsupported accounts first",
      );
    const email = row.email.trim().toLowerCase();
    if (emails.has(email) || ids.has(row.id))
      throw new Error(
        "Duplicate normalized identities require manual reconciliation",
      );
    emails.add(email);
    ids.add(row.id);
    if (row.has_mfa || row.is_sso_user)
      throw new Error(
        "MFA/SSO accounts require a separate migration preserving their authentication policy",
      );
    if (
      row.password_hash &&
      !/^\$2[aby]\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$/.test(row.password_hash)
    )
      throw new Error(
        "Unsupported password hash; no credentials were imported",
      );
  }
}

export async function importAuthRows(target, rows) {
  validateAuthImport(rows);
  await target.query("BEGIN");
  let imported = 0,
    skipped = 0;
  try {
    await target.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('zerotham-auth-import',0))",
    );
    for (const row of rows) {
      const email = row.email.trim().toLowerCase();
      const existing = await target.query(
        "SELECT user_id::text,email FROM customer_auth.credentials WHERE user_id=$1 OR email=$2",
        [row.id, email],
      );
      if (existing.rows.length) {
        if (
          existing.rows.length !== 1 ||
          existing.rows[0].user_id !== row.id ||
          existing.rows[0].email !== email
        )
          throw new Error(
            "Target identity conflicts; reconcile before importing",
          );
        // Reruns never restore an old password over a newly changed one.
        skipped++;
        continue;
      }
      const mirrors = await target.query(
        "SELECT id::text,email FROM auth.users WHERE id=$1 OR lower(email)=$2",
        [row.id, email],
      );
      if (
        mirrors.rows.some(
          (m) =>
            m.id !== row.id ||
            (m.email && m.email.trim().toLowerCase() !== email),
        )
      )
        throw new Error(
          "Target identity mirror conflicts; reconcile before importing",
        );
      await target.query(
        "INSERT INTO auth.users(id,email) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET email=EXCLUDED.email",
        [row.id, email],
      );
      const disabled =
        row.is_active === false ||
        !!row.deleted_at ||
        (!!row.banned_until &&
          new Date(row.banned_until).getTime() > Date.now());
      await target.query(
        "INSERT INTO public.profiles(id,full_name,avatar_url,role,is_active) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING",
        [
          row.id,
          row.full_name ?? null,
          row.avatar_url ?? null,
          row.role ?? "user",
          row.is_active !== false && !disabled,
        ],
      );
      await target.query(
        "INSERT INTO customer_auth.credentials(user_id,email,password_hash,email_verified_at,disabled) VALUES($1,$2,$3,$4,$5)",
        [
          row.id,
          email,
          row.password_hash || null,
          row.email_verified_at ?? null,
          disabled,
        ],
      );
      imported++;
    }
    await target.query("COMMIT");
    return { imported, skipped };
  } catch (error) {
    await target.query("ROLLBACK");
    throw error;
  }
}

async function main() {
  if (!process.env.AUTH_SOURCE_DATABASE_URL || !process.env.DIRECT_URL)
    throw new Error(
      "Set AUTH_SOURCE_DATABASE_URL and DIRECT_URL in a protected server environment",
    );
  if (process.env.AUTH_SOURCE_DATABASE_URL === process.env.DIRECT_URL)
    throw new Error("Source and target must be different databases");
  const source = new Client({
    connectionString: process.env.AUTH_SOURCE_DATABASE_URL,
  });
  const target = new Client({ connectionString: process.env.DIRECT_URL });
  await source.connect();
  try {
    await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result =
      await source.query(`SELECT u.id::text,u.email,u.encrypted_password AS password_hash,
      u.email_confirmed_at AS email_verified_at,u.banned_until,u.deleted_at,u.is_sso_user,
      EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=u.id AND f.status='verified') AS has_mfa,
      coalesce(p.full_name,u.raw_user_meta_data->>'full_name') AS full_name,p.avatar_url,p.role,p.is_active
      FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id ORDER BY u.id`);
    validateAuthImport(result.rows);
    console.log(
      JSON.stringify({
        accountsValidated: result.rows.length,
        mode: process.argv.includes("--apply") ? "apply" : "dry-run",
      }),
    );
    if (process.argv.includes("--apply")) {
      await target.connect();
      try {
        console.log(JSON.stringify(await importAuthRows(target, result.rows)));
      } finally {
        await target.end();
      }
    }
    await source.query("COMMIT");
  } finally {
    await source.end();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(() => {
    // pg errors may contain password hashes, addresses or connection details.
    console.error(
      "Auth import failed. Check source compatibility, MFA/SSO accounts, duplicates and target identity conflicts. No credentials were logged; target writes are transactional.",
    );
    process.exitCode = 1;
  });
}
