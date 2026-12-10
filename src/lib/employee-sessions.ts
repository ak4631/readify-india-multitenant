import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ACCESS_TOKEN_MS,
  employeeAccess,
  findEmployee,
  verifyEmployeePassword,
} from "@/lib/employee-mobile-auth";

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

async function addRefreshToken(
  tx: Prisma.TransactionClient,
  sessionId: string,
) {
  const refreshToken = `zemr_${randomBytes(32).toString("base64url")}`;
  await tx.employeeRefreshToken.create({
    data: { tokenHash: sha256(refreshToken), sessionId },
  });
  return refreshToken;
}

export async function signInEmployee(
  email: string,
  password: string,
  refreshable: boolean,
) {
  const user = await verifyEmployeePassword(email, password);
  if (!user) return null;
  if (!refreshable) return employeeAccess(user);
  const refreshToken = await prisma.$transaction(async (tx) => {
    await tx.employeeSession.deleteMany({
      where: { userId: user.id, expiresAt: { lte: new Date() } },
    });
    const session = await tx.employeeSession.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        passwordFingerprint: sha256(user.passwordHash),
        expiresAt: new Date(Date.now() + SESSION_MS),
      },
    });
    return addRefreshToken(tx, session.id);
  });
  return { ...employeeAccess(user, ACCESS_TOKEN_MS), refreshToken };
}

/** Rotates the refresh token. Reuse of a spent token ends the whole session. */
export async function refreshEmployeeSession(refreshToken: string) {
  const tokenHash = sha256(refreshToken);
  const found = await prisma.employeeRefreshToken.findUnique({
    where: { tokenHash },
  });
  if (!found) return null;
  const session = await prisma.employeeSession.findUnique({
    where: { id: found.sessionId },
  });
  if (!session) return null;
  // Account status, permissions and password are re-read on every refresh.
  const user = await findEmployee({ id: session.userId });
  const rotated = await prisma.$transaction(async (tx) => {
    // Conditional update: only one concurrent caller can spend this token.
    const spent = await tx.employeeRefreshToken.updateMany({
      where: { tokenHash, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (
      !spent.count ||
      !user ||
      session.expiresAt <= new Date() ||
      session.passwordFingerprint !== sha256(user.passwordHash)
    ) {
      await tx.employeeSession.deleteMany({ where: { id: session.id } });
      return null;
    }
    return addRefreshToken(tx, session.id);
  });
  return rotated && user
    ? { ...employeeAccess(user, ACCESS_TOKEN_MS), refreshToken: rotated }
    : null;
}

export async function signOutEmployee(refreshToken: string) {
  const found = await prisma.employeeRefreshToken.findUnique({
    where: { tokenHash: sha256(refreshToken) },
  });
  if (found)
    await prisma.employeeSession.deleteMany({
      where: { id: found.sessionId },
    });
}
