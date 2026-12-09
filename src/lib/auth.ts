import bcrypt from "bcryptjs";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import {
  restrictEmployeePermissions,
  type PermissionKey,
} from "@/config/permissions";

async function loadRolesAndPermissions(userId: string) {
  const userRoles = await prisma.userRole.findMany({
    where: { userId },
    include: {
      role: { include: { permissions: { include: { permission: true } } } },
    },
  });

  const roles = userRoles.map((ur) => ur.role.name);
  const permissions = Array.from(
    new Set(
      userRoles.flatMap((ur) =>
        ur.role.permissions.map((rp) => rp.permission.key),
      ),
    ),
  ) as PermissionKey[];

  return {
    roles,
    permissions: restrictEmployeePermissions(roles, permissions),
  };
}

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (process.env.BACKEND_URL) {
          const { callBackend } = await import("@/lib/backend-client");
          return callBackend("identity.authenticate", [credentials]);
        }
        if (!credentials?.email || !credentials?.password) return null;

        const user = await prisma.user.findUnique({
          where: { email: credentials.email },
          include: {
            partner: { select: { status: true, approvalStatus: true } },
          },
        });

        if (
          !user ||
          user.status !== "ACTIVE" ||
          (user.partnerId &&
            (user.partner?.status !== "ACTIVE" ||
              user.partner.approvalStatus !== "APPROVED"))
        )
          return null;

        const isValid = await bcrypt.compare(
          credentials.password,
          user.passwordHash,
        );
        if (!isValid) return null;

        const { roles, permissions } = await loadRolesAndPermissions(user.id);
        if (
          roles.some((r) =>
            ["PARTNER_ADMIN", "PARTNER_EMPLOYEE"].includes(r),
          ) &&
          !user.partnerId
        )
          return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          roles,
          permissions,
          status: user.status,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.roles = user.roles;
        token.permissions = user.permissions;
        return token;
      }

      if (process.env.BACKEND_URL && token.id) {
        const { callBackend } = await import("@/lib/backend-client");
        return callBackend("identity.refresh", [token]);
      }

      // Revalidate on every authenticated request: removed staff must lose access
      // before their next action, regardless of JWT age or cookie rotation.
      if (token.id) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token.id },
          include: {
            partner: { select: { status: true, approvalStatus: true } },
          },
        });
        if (
          !dbUser ||
          dbUser.status !== "ACTIVE" ||
          (dbUser.partnerId &&
            (dbUser.partner?.status !== "ACTIVE" ||
              dbUser.partner.approvalStatus !== "APPROVED"))
        ) {
          // Force sign-out: an empty/invalid token gets rejected by the session callback.
          return { ...token, id: "", roles: [], permissions: [] };
        }
        const { roles, permissions } = await loadRolesAndPermissions(dbUser.id);
        if (
          roles.some((r) =>
            ["PARTNER_ADMIN", "PARTNER_EMPLOYEE"].includes(r),
          ) &&
          !dbUser.partnerId
        )
          return { ...token, id: "", roles: [], permissions: [] };
        token.roles = roles;
        token.permissions = permissions;
      }

      return token;
    },
    async session({ session, token }) {
      if (!token.id) {
        // Signals an invalidated session (see jwt callback) — treat as logged out.
        return { ...session, user: undefined as never };
      }
      session.user.id = token.id;
      session.user.roles = token.roles;
      session.user.permissions = token.permissions;
      return session;
    },
  },
};
