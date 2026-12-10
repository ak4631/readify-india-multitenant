"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { actionClient } from "@/lib/action-client";
import {
  decideMemberApproval as serverAction_decide,
  setOutletApproval as serverAction_setOutlet,
} from "@/server/actions/member-approvals.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const decide = actionClient(serverAction_decide);
const setOutlet = actionClient(serverAction_setOutlet);

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (work: () => Promise<unknown>, success: string) =>
    start(async () => {
      try {
        await work();
        toast.success(success);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Request failed");
      }
      router.refresh();
    });
  return { pending, run };
}

export function OutletApprovalToggle({
  vendorId,
  name,
  enabled,
}: {
  vendorId: string;
  name: string;
  enabled: boolean;
}) {
  const { pending, run } = useAction();
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm">
      <input
        type="checkbox"
        className="size-4"
        checked={enabled}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.checked;
          run(
            () => setOutlet(vendorId, next),
            `Admin approval ${next ? "on" : "off"} for ${name}`,
          );
        }}
      />
      <span className="font-medium">{name}</span>
    </label>
  );
}

export function ApprovalDecision({
  orderId,
  cash,
}: {
  orderId: string;
  cash: boolean;
}) {
  const { pending, run } = useAction();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  if (rejecting)
    return (
      <div className="flex flex-col gap-2 sm:w-64">
        <label className="text-sm">
          Reason for rejection
          <Input
            value={reason}
            maxLength={300}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <p className="text-sm text-muted-foreground">
          The booking is cancelled.{" "}
          {cash
            ? "Return the cash at the outlet."
            : "The online payment is refunded."}
        </p>
        <Button
          variant="destructive"
          disabled={pending || reason.trim().length < 3}
          onClick={() =>
            run(
              () => decide({ orderId, decision: "reject", reason }),
              "Booking rejected",
            )
          }
        >
          Confirm rejection
        </Button>
        <Button
          variant="ghost"
          disabled={pending}
          onClick={() => setRejecting(false)}
        >
          Back
        </Button>
      </div>
    );
  return (
    <div className="flex gap-2 sm:flex-col">
      <Button
        disabled={pending}
        onClick={() =>
          run(
            () => decide({ orderId, decision: "approve" }),
            "Approved — pass issued",
          )
        }
      >
        Approve
      </Button>
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() => setRejecting(true)}
      >
        Reject
      </Button>
    </div>
  );
}
