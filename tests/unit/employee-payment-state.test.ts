import { describe, expect, it } from "vitest";
import { employeePaymentState } from "@/lib/employee-payment-state";
const booking = {
  paymentStatus: "CREATED",
  paymentMethod: "OFFLINE",
  activated: false,
  cancelledAt: null,
  expiresAt: "2030-01-02T00:00:00Z",
};
const now = Date.parse("2030-01-01T00:00:00Z");
describe("employee payment decisions", () => {
  it("allows offline collection while the hold remains valid", () => {
    expect(employeePaymentState(booking, now)).toMatchObject({
      canConfirm: true,
      label: "Payment due",
    });
  });
  it("blocks confirmation at the exact deadline", () => {
    expect(
      employeePaymentState(booking, Date.parse(booking.expiresAt)).canConfirm,
    ).toBe(false);
  });
  it("keeps online payments under gateway control", () => {
    expect(
      employeePaymentState({ ...booking, paymentMethod: "ONLINE" }, now),
    ).toMatchObject({ canConfirm: false, label: "Awaiting online payment" });
  });
  it("allows identity verification after an already-paid hold expires without collecting again", () => {
    expect(
      employeePaymentState(
        { ...booking, paymentStatus: "CAPTURED", expiresAt: "2000-01-01" },
        now,
      ),
    ).toMatchObject({ canConfirm: true, label: "Paid · Verification pending" });
  });
  it.each(["CANCELLED", "EXPIRED", "REFUNDED", "FAILED", "REFUND_PENDING"])(
    "blocks %s even when a membership card exists",
    (paymentStatus) => {
      expect(
        employeePaymentState(
          { ...booking, paymentStatus, activated: true },
          now,
        ).canConfirm,
      ).toBe(false);
    },
  );
  it("does not offer duplicate confirmation", () => {
    expect(
      employeePaymentState(
        { ...booking, paymentStatus: "CAPTURED", activated: true },
        now,
      ),
    ).toMatchObject({ canConfirm: false, label: "Paid · Activated" });
  });
});
