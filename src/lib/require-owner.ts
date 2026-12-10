import "server-only";
import { requirePermission, resolveDataScope } from "@/lib/rbac";
import { PublicActionError } from "@/lib/public-action-error";

/** Partner admins only; platform staff and employees are refused. */
export async function requireOwner() {
  const session = await requirePermission("vendor.update");
  const roles = session.user.roles;
  if (!roles.includes("PARTNER_ADMIN") || roles.includes("PARTNER_EMPLOYEE"))
    throw new PublicActionError("Partner admin access required");
  const scope = await resolveDataScope(session);
  if (!scope.partnerId)
    throw new PublicActionError("Partner admin access required");
  return { session, partnerId: scope.partnerId };
}
