export function employeePaymentState(
  booking: {
    paymentStatus: string;
    paymentMethod: string;
    activated: boolean;
    cancelledAt: Date | string | null;
    expiresAt: Date | string;
    approvalStatus?: string | null;
  },
  now = Date.now(),
) {
  if (booking.approvalStatus === "REJECTED")
    return {
      canConfirm: false,
      label: "Rejected by admin",
      message:
        "The partner admin rejected this booking. Return any cash collected at this location.",
    };
  if (
    booking.cancelledAt ||
    !["CREATED", "CAPTURED"].includes(booking.paymentStatus)
  )
    return {
      canConfirm: false,
      label: "Unavailable",
      message:
        "This booking was cancelled, expired, or is no longer payable. Ask your manager to review it.",
    };
  if (booking.activated)
    return {
      canConfirm: false,
      label: "Paid · Activated",
      message:
        "Payment and verification are complete. Do not collect payment again.",
    };
  if (booking.approvalStatus === "PENDING")
    return {
      canConfirm: false,
      label: "Awaiting admin approval",
      message:
        "Verification is submitted. The pass appears after the partner admin approves. Do not collect payment again.",
    };
  if (
    booking.paymentStatus === "CREATED" &&
    new Date(booking.expiresAt).getTime() <= now
  )
    return {
      canConfirm: false,
      label: "Payment deadline passed",
      message:
        "The payment deadline has passed. Ask the customer to create a new booking.",
    };
  if (
    booking.paymentMethod === "ONLINE" &&
    booking.paymentStatus !== "CAPTURED"
  )
    return {
      canConfirm: false,
      label: "Awaiting online payment",
      message:
        "Online payment must be confirmed by the gateway. Refresh the status after the customer pays.",
    };
  if (booking.paymentStatus === "CAPTURED")
    return {
      canConfirm: true,
      label: "Paid · Verification pending",
      message:
        "Payment is already recorded. Verify the customer to activate their membership. Do not collect payment again.",
    };
  return {
    canConfirm: true,
    label: "Payment due",
    message:
      "Collect the full amount shown below, then confirm receipt and verify the customer.",
  };
}
