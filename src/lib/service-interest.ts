import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const text = (max: number) => z.string().trim().min(1).max(max);

export const serviceInterestSchema = z
  .object({
    // Accepts the app's ids (co_working_space) and category slugs (co-working-space).
    service: text(100),
    name: text(100).optional(),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email().max(320))
      .optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[\d\s-]{7,20}$/)
      .transform((value) => {
        const digits = value.replace(/[\s-]/g, "");
        // One Indian mobile number, however it was typed.
        return digits.replace(/^(?:\+?91|0)(?=\d{10}$)/, "");
      })
      .optional(),
    area: text(300).optional(),
    city: text(100).optional(),
    pincode: z
      .string()
      .trim()
      .regex(/^[1-9]\d{5}$/)
      .optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  })
  .strict()
  .refine((v) => (v.latitude === undefined) === (v.longitude === undefined), {
    message: "Send latitude and longitude together",
  })
  .refine(
    (v) => v.area || v.city || v.pincode || v.latitude !== undefined,
    { message: "A location is required" },
  );

export type ServiceInterest = z.infer<typeof serviceInterestSchema>;

export class ServiceInterestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function throttleServiceInterest(key: string, limit: number) {
  const hour = Math.floor(Date.now() / 3_600_000);
  const hash = createHash("sha256")
    .update(`service-interest:${key}:${hour}`)
    .digest("hex");
  const [row] = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO admin.request_throttles(key,count,expires_at) VALUES(${hash},1,now()+interval '2 hours')
    ON CONFLICT(key) DO UPDATE SET count=admin.request_throttles.count+1 RETURNING count`;
  if (row.count > limit)
    throw new ServiceInterestError("Too many requests. Please try later.", 429);
}

export async function recordServiceInterest(
  input: ServiceInterest,
  customerId: string | null,
) {
  const slug = input.service.replaceAll("_", "-");
  const [category] = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM admin.vendor_categories WHERE slug=${slug} AND status='ACTIVE'`;
  if (!category) throw new ServiceInterestError("Unknown service", 400);

  let email = input.email ?? null;
  if (customerId) {
    // A signed-in customer is identified by the account, not by the request body.
    const [account] = await prisma.$queryRaw<{ email: string | null }[]>`
      SELECT email FROM auth.users WHERE id=${customerId}::uuid`;
    email = account?.email?.toLowerCase() ?? null;
  }
  const phone = input.phone ?? null;
  const contactKey = email ?? phone ?? customerId;
  if (!contactKey)
    throw new ServiceInterestError("Enter an email address or phone number", 400);

  // Only a signed-in customer may change an existing entry. An anonymous repeat
  // is ignored, so knowing someone's email is not enough to move their location.
  await prisma.$executeRaw`
    INSERT INTO admin.service_interests
      (id,category_id,contact_key,customer_id,name,email,phone,area,city,pincode,latitude,longitude,source)
    VALUES
      (${randomUUID()},${category.id},${contactKey},${customerId}::uuid,${input.name ?? null},${email},${phone},
       ${input.area ?? null},${input.city ?? null},${input.pincode ?? null},${input.latitude ?? null},${input.longitude ?? null},
       ${customerId ? "app" : "website"})
    ON CONFLICT (category_id,contact_key) DO UPDATE SET
      customer_id=EXCLUDED.customer_id,
      name=COALESCE(EXCLUDED.name,admin.service_interests.name),
      phone=COALESCE(EXCLUDED.phone,admin.service_interests.phone),
      area=EXCLUDED.area, city=EXCLUDED.city, pincode=EXCLUDED.pincode,
      latitude=EXCLUDED.latitude, longitude=EXCLUDED.longitude,
      source=EXCLUDED.source, notified_at=NULL, updated_at=now()
    WHERE EXCLUDED.customer_id IS NOT NULL`;
}
