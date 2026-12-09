"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { submitVendorForReview as serverAction_submitVendorForReview } from "@/server/actions/vendors.actions";
import type { ReadinessIssue } from "@/lib/listing-readiness";
import { actionClient } from "@/lib/action-client";
import type { VendorStatus } from "@/generated/prisma/enums";
import { VendorLifecycleActions } from "@/components/vendors/vendor-lifecycle-actions";

const submitVendorForReview = actionClient(serverAction_submitVendorForReview);

export function SetupReview({
  vendorId,
  ready,
  issues,
  status,
  reviewer = false,
  submissionVersion = 0,
}: {
  vendorId: string;
  ready: boolean;
  issues: ReadinessIssue[];
  status: VendorStatus;
  reviewer?: boolean;
  submissionVersion?: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const legacy =
    ["SUBMITTED", "UNDER_REVIEW"].includes(status) && submissionVersion === 0;
  const guidance =
    status === "DRAFT"
      ? "This listing is a draft. Complete the requirements below, then submit it for approval. Approve becomes available after submission; approving the partner account does not submit its listings."
      : legacy
        ? "This older listing has no versioned submission to approve. Return it to draft, complete its setup, then submit it for approval."
        : status === "UNDER_REVIEW"
          ? "Review the listing details and verify the required documents, then approve or reject this submission."
          : status === "APPROVED"
            ? "This listing is approved. Select Publish to make it visible to customers."
            : status === "PUBLISHED"
              ? "This listing is live. Review subsequent updates in the Changes tab."
              : "Reopen or correct the listing before submitting it for approval again.";
  return (
    <div className="space-y-5">
      <h2 className="text-xl font-semibold">
        {reviewer ? "Listing approval" : "Review and submit"}
      </h2>
      {reviewer && (
        <div className="space-y-3 rounded-lg border bg-muted p-4">
          <p className="font-semibold">
            Next step · {status.replaceAll("_", " ")}
          </p>
          <p className="text-sm">{guidance}</p>
          <Link
            href={`/vendors/${vendorId}?tab=verification`}
            className="text-sm text-primary underline"
          >
            Review documents
          </Link>
          {status !== "DRAFT" && (
            <VendorLifecycleActions
              vendorId={vendorId}
              status={status}
              submissionVersion={submissionVersion}
            />
          )}
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Complete the required steps before submitting. Facilities and photos may
        be empty unless your service requires them. Bookings, customers and
        payments are created during operations, not onboarding.
      </p>
      {issues.length > 0 ? (
        <ul className="list-inside list-disc space-y-2 rounded-lg border p-4">
          {issues.map((i, n) => (
            <li key={n}>
              <Link
                href={`/vendors/${vendorId}?tab=${i.section}`}
                className="text-primary underline"
              >
                {i.message}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border p-4">
          {reviewer && ["UNDER_REVIEW", "APPROVED"].includes(status)
            ? "Required details and document checks are complete."
            : "Required listing details are complete. Uploaded documents must be verified before approval."}
        </p>
      )}
      {status === "DRAFT" && (
        <Button
          disabled={!ready || pending}
          aria-busy={pending}
          onClick={() =>
            startTransition(async () => {
              try {
                await submitVendorForReview(vendorId);
                toast.success(
                  "Complete listing submitted for Super Admin approval",
                );
                router.refresh();
              } catch (e) {
                toast.error(
                  e instanceof Error ? e.message : "Could not submit listing",
                );
              }
            })
          }
        >
          {pending
            ? "Submitting…"
            : reviewer
              ? "Submit for approval"
              : "Submit complete listing"}
        </Button>
      )}
      <p className="text-sm text-muted-foreground">
        Current state: {status.replaceAll("_", " ")}. Submission and account
        approval do not make this listing live; Super Admin must approve and
        publish it.
      </p>
    </div>
  );
}
