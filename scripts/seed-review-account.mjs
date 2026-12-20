// Creates (or repairs) one email-verified customer account for the Google Play
// reviewers. Server-side only: run it from a protected shell against the
// production database, never from the mobile app.
//
//   REVIEW_EMAIL=review@zerotham.com \
//   REVIEW_PASSWORD='<a long unique password>' \
//   DIRECT_URL='postgresql://...' \
//   node scripts/seed-review-account.mjs            # dry run: shows the plan
//   ... node scripts/seed-review-account.mjs --apply # actually writes
//
// Optional: REVIEW_NAME, REVIEW_PHONE (international format, not a real
// customer's number). Safe to re-run: it resets the password, re-confirms the
// email and re-activates the account, which also repairs one that was deleted.
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import pg from "pg";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+[1-9]\d{7,14}$/;

export function validateInput(env) {
  const email = (env.REVIEW_EMAIL ?? "").trim().toLowerCase();
  const password = env.REVIEW_PASSWORD ?? "";
  const phone = (env.REVIEW_PHONE ?? "+919999900000").replace(/[\s()-]/g, "");
  const fullName = (env.REVIEW_NAME ?? "Play Store Reviewer").trim();
  if (!EMAIL.test(email) || email.length > 320)
    throw new Error("Set REVIEW_EMAIL to a valid email address");
  // Same limits as sign-up: bcrypt only reads the first 72 bytes.
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72)
    throw new Error("REVIEW_PASSWORD must be 8-72 bytes");
  if (!PHONE.test(phone))
    throw new Error("REVIEW_PHONE must look like +919999900000");
  if (fullName.length < 2 || fullName.length > 100)
    throw new Error("REVIEW_NAME must be 2-100 characters");
  return { email, password, phone, fullName };
}

// `db` only needs query(sql, params) -> { rows }, so tests can pass PGlite.
export async function seedReviewAccount(db, input) {
  const { email, password, phone, fullName } = validateInput(input);
  const passwordHash = await bcrypt.hash(password, 12);
  await db.query("BEGIN");
  try {
    // Same lock sign-up takes, so a concurrent signup cannot race this.
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `customer-signup:${email}`,
    ]);
    const existing = (
      await db.query(
        "SELECT user_id::text AS id FROM customer_auth.credentials WHERE email=$1 FOR UPDATE",
        [email],
      )
    ).rows[0];
    const created = !existing;
    const id = existing?.id ?? randomUUID();
    if (created) {
      const mirrored = await db.query(
        "SELECT id::text FROM auth.users WHERE lower(email)=$1",
        [email],
      );
      if (mirrored.rows.length)
        throw new Error(
          "An auth.users row already uses this email without credentials; reconcile it first",
        );
      await db.query("INSERT INTO auth.users(id,email) VALUES($1::uuid,$2)", [
        id,
        email,
      ]);
      await db.query(
        "INSERT INTO public.profiles(id,full_name) VALUES($1::uuid,$2)",
        [id, fullName],
      );
      await db.query(
        "INSERT INTO customer_auth.credentials(user_id,email,password_hash,email_verified_at) VALUES($1::uuid,$2,$3,now())",
        [id, email, passwordHash],
      );
    } else {
      await db.query(
        "UPDATE customer_auth.credentials SET password_hash=$2,disabled=false,email_verified_at=coalesce(email_verified_at,now()) WHERE user_id=$1::uuid",
        [id, passwordHash],
      );
      await db.query(
        "UPDATE public.profiles SET is_active=true,full_name=$2 WHERE id=$1::uuid",
        [id, fullName],
      );
      // Existing sessions and any pending codes are void after a reset.
      await db.query(
        "DELETE FROM customer_auth.sessions WHERE user_id=$1::uuid",
        [id],
      );
      await db.query(
        "DELETE FROM customer_auth.challenges WHERE user_id=$1::uuid",
        [id],
      );
    }
    // A complete profile lets the reviewer reach checkout without an OTP.
    await db.query(
      `INSERT INTO admin.customer_booking_details(user_id,full_name,phone,education,purpose,requirements)
       VALUES($1,$2,$3,'Graduation','Studying','')
       ON CONFLICT(user_id) DO UPDATE SET full_name=EXCLUDED.full_name,phone=EXCLUDED.phone,education=EXCLUDED.education,purpose=EXCLUDED.purpose`,
      [id, fullName, phone],
    );
    await db.query("COMMIT");
    return { id, email, created };
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

async function main() {
  const input = validateInput(process.env);
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("Set DIRECT_URL (or DATABASE_URL)");
  const target = new URL(url);
  console.log(
    `Target database: ${target.hostname}${target.pathname}\nAccount: ${input.email} (${input.fullName}, ${input.phone})`,
  );
  if (!process.argv.includes("--apply")) {
    console.log("Dry run only. Re-run with --apply to write.");
    return;
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const result = await seedReviewAccount(client, process.env);
    console.log(
      `${result.created ? "Created" : "Updated"} ${result.email} (${result.id}); email confirmed, profile complete.`,
    );
    console.log(
      "Next: sign in once in the app and make a Pay at Partner booking so the passes screens are not empty.",
    );
  } finally {
    await client.end();
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
