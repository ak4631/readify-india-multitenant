import { requirePermissionOrRedirect } from "@/lib/rbac";
import { getAccountOrganization } from "@/server/actions/page-data.actions";
import { listEmployeeConfirmations } from "@/server/actions/membership-activation.actions";
import { EmployeePayments } from "@/components/employee/employee-payments";

export const metadata = { title: "Employee payments | ZEROTHAM" };

export default async function EmployeePage() {
  const session = await requirePermissionOrRedirect("payment.review");
  const [account, recent] = await Promise.all([
    getAccountOrganization(),
    listEmployeeConfirmations(),
  ]);
  return (
    <EmployeePayments
      employeeName={session.user.name ?? "Employee"}
      organizationName={account?.partner?.name ?? "Authorized locations"}
      canConfirm={session.user.permissions.includes("payment.confirm")}
      initialRecent={recent}
    />
  );
}
