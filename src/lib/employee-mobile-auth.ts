import { createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  restrictEmployeePermissions,
  type PermissionKey,
} from "@/config/permissions";

const prefix = "zems_";
// App builds without refresh support still receive the older long-lived token.
const LEGACY_TOKEN_MS = 8 * 60 * 60 * 1000;
export const ACCESS_TOKEN_MS = 15 * 60 * 1000;
const secret = () => process.env.EMPLOYEE_MOBILE_SECRET ?? "";

function signature(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export type EmployeeMobileClaims = {
  id: string;
  email: string;
  name: string;
  partnerId: string;
  roles: string[];
  permissions: PermissionKey[];
  exp: number;
};

export function issueEmployeeMobileToken(
  claims: Omit<EmployeeMobileClaims, "exp">,
  now = Date.now(),
  ttlMs = LEGACY_TOKEN_MS,
) {
  if (secret().length < 32)
    throw new Error("Employee mobile authentication is not configured.");
  const payload = Buffer.from(
    JSON.stringify({ ...claims, exp: now + ttlMs }),
  ).toString("base64url");
  return `${prefix}${payload}.${signature(payload)}`;
}

export function verifyEmployeeMobileToken(
  token: string | null,
  now = Date.now(),
): EmployeeMobileClaims | null {
  if (!token?.startsWith(prefix) || secret().length < 32) return null;
  const [payload, provided] = token.slice(prefix.length).split(".");
  if (!payload || !provided) return null;
  const expected = signature(payload);
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
  )
    return null;
  try {
    const claims = JSON.parse(
      Buffer.from(payload, "base64url").toString(),
    ) as EmployeeMobileClaims;
    return claims.exp > now && claims.roles.includes("PARTNER_EMPLOYEE")
      ? claims
      : null;
  } catch {
    return null;
  }
}

const employeeInclude = {
  partner: {
    select: { id: true, name: true, status: true, approvalStatus: true },
  },
  roles: {
    include: {
      role: { include: { permissions: { include: { permission: true } } } },
    },
  },
} as const;

/** The account if it may currently use the employee app, otherwise null. */
export async function findEmployee(where: { id: string } | { email: string }) {
  const user = await prisma.user.findUnique({
    where,
    include: employeeInclude,
  });
  if (
    !user ||
    user.status !== "ACTIVE" ||
    !user.partnerId ||
    user.partner?.status !== "ACTIVE" ||
    user.partner.approvalStatus !== "APPROVED" ||
    !user.roles.some((entry) => entry.role.name === "PARTNER_EMPLOYEE")
  )
    return null;
  return user;
}

export function employeeAccess(
  user: NonNullable<Awaited<ReturnType<typeof findEmployee>>>,
  ttlMs = LEGACY_TOKEN_MS,
) {
  const roles = user.roles.map((entry) => entry.role.name);
  const permissions = restrictEmployeePermissions(
    roles,
    user.roles.flatMap((entry) =>
      entry.role.permissions.map(
        (item) => item.permission.key as PermissionKey,
      ),
    ),
  );
  const now = Date.now();
  const token = issueEmployeeMobileToken(
    {
      id: user.id,
      email: user.email,
      name: user.name,
      partnerId: user.partnerId!,
      roles,
      permissions,
    },
    now,
    ttlMs,
  );
  return {
    token,
    expiresAt: now + ttlMs,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      organizationName: user.partner!.name,
      permissions,
    },
  };
}

export async function verifyEmployeePassword(email: string, password: string) {
  const user = await findEmployee({ email: email.toLowerCase().trim() });
  return user && (await bcrypt.compare(password, user.passwordHash))
    ? user
    : null;
}
