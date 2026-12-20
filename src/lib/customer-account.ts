import "server-only";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { CustomerAuthError, throttleAuth } from "@/lib/customer-auth";

export const deleteAccountInput = z
  .object({ password: z.string().min(1).max(1024) })
  .strict();

// Soft delete. The customer can no longer sign in (profiles.is_active and
// credentials.disabled both block login, refresh and every API call), their
// sessions and personal details are removed, and their email address is freed
// so it can register again. Bookings, payments and support tickets stay for
// the partner's and the platform's financial records.
export async function deleteCustomerAccount(
  userId: string,
  input: z.infer<typeof deleteAccountInput>,
) {
  await throttleAuth(`delete-account:${userId}`, 5);
  const [credential] = await prisma.$queryRaw<
    { passwordHash: string | null }[]
  >`SELECT password_hash AS "passwordHash" FROM customer_auth.credentials WHERE user_id=${userId}::uuid`;
  const valid =
    !!credential?.passwordHash &&
    (await bcrypt.compare(
      input.password,
      credential.passwordHash.replace(/^\$2y\$/, "$2b$"),
    ));
  if (!valid) throw new CustomerAuthError("Incorrect password.", 403);
  const tombstone = `deleted+${userId}@deleted.invalid`;
  await prisma.$transaction(async (tx) => {
    // Lock the credential row so a concurrent login cannot mint a session
    // between the disable and the session purge.
    await tx.$executeRaw`SELECT 1 FROM customer_auth.credentials WHERE user_id=${userId}::uuid FOR UPDATE`;
    await tx.$executeRaw`UPDATE customer_auth.credentials SET disabled=true,password_hash=NULL,email=${tombstone} WHERE user_id=${userId}::uuid`;
    await tx.$executeRaw`UPDATE auth.users SET email=${tombstone} WHERE id=${userId}::uuid`;
    await tx.$executeRaw`UPDATE public.profiles SET is_active=false,full_name='Deleted user',avatar_url=NULL WHERE id=${userId}::uuid`;
    // Sessions cascade to refresh tokens; challenges cascade from credentials.
    await tx.$executeRaw`DELETE FROM customer_auth.sessions WHERE user_id=${userId}::uuid`;
    await tx.$executeRaw`DELETE FROM customer_auth.challenges WHERE user_id=${userId}::uuid`;
    await tx.$executeRaw`DELETE FROM admin.customer_push_tokens WHERE user_id=${userId}::uuid`;
    await tx.$executeRaw`DELETE FROM admin.customer_notifications WHERE user_id=${userId}`;
    // Frees a verified phone number for re-use as well.
    await tx.$executeRaw`DELETE FROM admin.customer_booking_details WHERE user_id=${userId}`;
    await tx.$executeRaw`DELETE FROM public.customer_wishlist WHERE user_id=${userId}::uuid`;
  });
  return { success: true };
}
