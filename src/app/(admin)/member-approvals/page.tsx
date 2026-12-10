import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/rbac";
import { getMemberApprovals } from "@/server/actions/member-approvals.actions";
import { PageHeader } from "@/components/layout/page-header";
import {
  ApprovalDecision,
  OutletApprovalToggle,
} from "@/components/approvals/member-approval-controls";
import { Card, CardContent } from "@/components/ui/card";

export default async function MemberApprovalsPage() {
  const session = await getCurrentSession();
  if (
    !session?.user?.roles.includes("PARTNER_ADMIN") ||
    session.user.roles.includes("PARTNER_EMPLOYEE")
  )
    redirect("/403");
  const { outlets, pending } = await getMemberApprovals();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Pass Approvals"
        description="Review customers verified by your employees before their digital pass is issued."
      />
      <Card>
        <CardContent className="space-y-3">
          <h2 className="font-semibold">Require admin approval</h2>
          <p className="text-sm text-muted-foreground">
            When off, the pass appears as soon as an employee confirms the
            customer.
          </p>
          {outlets.length ? (
            outlets.map((outlet) => (
              <OutletApprovalToggle
                key={outlet.id}
                vendorId={outlet.id}
                name={outlet.name}
                enabled={outlet.requireAdminApproval}
              />
            ))
          ) : (
            <p className="text-sm">No outlets yet.</p>
          )}
        </CardContent>
      </Card>
      <section className="space-y-3" aria-label="Pending approvals">
        <h2 className="font-semibold">Waiting for you ({pending.length})</h2>
        {pending.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nothing is waiting for approval.
          </p>
        )}
        {pending.map((item) => (
          <Card key={item.orderId}>
            <CardContent className="flex flex-col gap-4 sm:flex-row">
              {/* Short-lived signed URL, issued after the owner check. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.photoUrl}
                alt={`Selfie of ${item.customerName}`}
                className="h-32 w-32 rounded-lg object-cover"
              />
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <p className="text-base font-semibold">{item.customerName}</p>
                <p>
                  {item.vendorName} · {item.planName}
                </p>
                <p>
                  ₹{(item.amountPaise / 100).toFixed(2)} ·{" "}
                  {item.paymentMethod === "OFFLINE"
                    ? "Cash received at outlet"
                    : "Paid online"}
                </p>
                {item.details && (
                  <dl className="grid gap-x-4 sm:grid-cols-2">
                    <div>Phone: {item.details.phone}</div>
                    <div>Name on booking: {item.details.fullName}</div>
                    <div>Education: {item.details.education || "—"}</div>
                    <div>Purpose: {item.details.purpose || "—"}</div>
                    <div>Requirements: {item.details.requirements || "—"}</div>
                  </dl>
                )}
                <p className="text-muted-foreground">
                  Verified by {item.submittedBy} on{" "}
                  {item.submittedAt.toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}
                </p>
              </div>
              <ApprovalDecision
                orderId={item.orderId}
                cash={item.paymentMethod === "OFFLINE"}
              />
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  );
}
