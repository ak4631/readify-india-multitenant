import { createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  restrictEmployeePermissions,
  type PermissionKey,
} from "@/config/permissions";

const prefix = "zems_";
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
) {
  if (secret().length < 32)
    throw new Error("Employee mobile authentication is not configured.");
  const payload = Buffer.from(
    JSON.stringify({ ...claims, exp: now + 8 * 60 * 60 * 1000 }),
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

export async function authenticateEmployee(email: string, password: string) {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase().trim() },
    include: {
      partner: {
        select: { id: true, name: true, status: true, approvalStatus: true },
      },
      roles: {
        include: {
          role: { include: { permissions: { include: { permission: true } } } },
        },
      },
    },
  });
  if (
    !user ||
    user.status !== "ACTIVE" ||
    !user.partnerId ||
    user.partner?.status !== "ACTIVE" ||
    user.partner.approvalStatus !== "APPROVED" ||
    !(await bcrypt.compare(password, user.passwordHash))
  )
    return null;
  const roles = user.roles.map((entry) => entry.role.name);
  if (!roles.includes("PARTNER_EMPLOYEE")) return null;
  const permissions = restrictEmployeePermissions(
    roles,
    user.roles.flatMap((entry) =>
      entry.role.permissions.map(
        (item) => item.permission.key as PermissionKey,
      ),
    ),
  );
  const token = issueEmployeeMobileToken({
    id: user.id,
    email: user.email,
    name: user.name,
    partnerId: user.partnerId,
    roles,
    permissions,
  });
  return {
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      organizationName: user.partner.name,
      permissions,
    },
  };
}
