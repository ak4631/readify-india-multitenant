/* Hallmark · pre-emit critique: P4 H4 E4 S5 R5 V3
 * macrostructure: Workbench · theme: existing ZEROTHAM tokens · enrichment: none */
"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { signOut } from "next-auth/react";
import {
  CheckCircle2,
  ArrowLeft,
  LogOut,
  RefreshCw,
  ScanLine,
  ShieldCheck,
} from "lucide-react";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QrScanner } from "@/components/qr/qr-scanner";
import { actionClient } from "@/lib/action-client";
import { employeePaymentState } from "@/lib/employee-payment-state";
import {
  reviewMembershipBooking as serverAction_reviewAction,
  activateMembership as serverAction_activateAction,
  listEmployeeConfirmations as serverAction_recentAction,
} from "@/server/actions/membership-activation.actions";

const reviewBooking = actionClient(serverAction_reviewAction);
const activate = actionClient(serverAction_activateAction);
const loadRecent = actionClient(serverAction_recentAction);
type Review = Awaited<ReturnType<typeof serverAction_reviewAction>>;
type Recent = Awaited<ReturnType<typeof serverAction_recentAction>>;
const money = (amount: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    amount,
  );

export function EmployeePayments({
  employeeName,
  organizationName,
  canConfirm,
  initialRecent,
}: {
  employeeName: string;
  organizationName: string;
  canConfirm: boolean;
  initialRecent: Recent;
}) {
  const [tab, setTab] = useState<"scan" | "recent">("scan");
  const [code, setCode] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [recent, setRecent] = useState(initialRecent);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [online, setOnline] = useState(true);
  const [now, setNow] = useState(0);
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      setNow(Date.now());
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.clearInterval(timer);
    };
  }, []);
  const state = review ? employeePaymentState(review, now) : null;
  function run(action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setError("");
    startTransition(async () => {
      try {
        await action();
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : "Could not complete this request. Try again.",
        );
      } finally {
        busy.current = false;
      }
    });
  }
  function find(value: string) {
    run(async () => {
      setReview(null);
      setSuccess(false);
      setUncertain(false);
      setCode(value);
      setReview(await reviewBooking(value));
      requestAnimationFrame(() => heading.current?.focus());
    });
  }
  function reset() {
    setReview(null);
    setCode("");
    setSuccess(false);
    setUncertain(false);
    setError("");
  }
  return (
    <div className="min-h-svh overflow-x-clip bg-background text-foreground">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <BrandLogo className="w-28" />
          <div className="min-w-0 flex-1 text-right text-sm">
            <p className="truncate font-semibold">{employeeName}</p>
            <p className="truncate text-muted-foreground">{organizationName}</p>
          </div>
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label="Sign out"
            disabled={pending}
            onClick={() =>
              void signOut({ callbackUrl: "/login?callbackUrl=/employee" })
            }
          >
            <LogOut aria-hidden="true" />
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-5 px-4 py-6 sm:py-8">
        <div>
          <p className="text-sm font-medium text-primary">Employee workspace</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Scan. Review. Confirm.
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Confirm payments and activate verified customer memberships.
          </p>
        </div>
        <nav
          aria-label="Employee workspace"
          className="flex gap-2 border-b pb-3"
        >
          <Button
            variant={tab === "scan" ? "default" : "ghost"}
            aria-current={tab === "scan" ? "page" : undefined}
            disabled={pending}
            onClick={() => setTab("scan")}
          >
            <ScanLine aria-hidden="true" />
            Scan & confirm
          </Button>
          <Button
            variant={tab === "recent" ? "default" : "ghost"}
            aria-current={tab === "recent" ? "page" : undefined}
            disabled={pending}
            onClick={() => {
              setTab("recent");
              run(async () => setRecent(await loadRecent()));
            }}
          >
            My recent
          </Button>
        </nav>
        {!online && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-card p-3 text-sm"
          >
            You’re offline. Connect to the internet before looking up or
            confirming a payment.
          </p>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-card p-4 text-sm text-destructive"
          >
            <p>{error}</p>
            {uncertain && (
              <p className="mt-2">
                The request may have completed. Refresh this booking’s status
                before collecting money or trying again.
              </p>
            )}
          </div>
        )}
        {pending && (
          <p role="status" className="text-sm text-muted-foreground">
            Checking the latest records…
          </p>
        )}
        {tab === "recent" ? (
          <section className="space-y-4" aria-labelledby="recent-heading">
            <div className="flex items-center justify-between gap-2">
              <h2 id="recent-heading" className="text-lg font-semibold">
                Your last 10 confirmations
              </h2>
              <Button
                variant="outline"
                size="icon-lg"
                aria-label="Refresh recent confirmations"
                disabled={pending || !online}
                onClick={() => run(async () => setRecent(await loadRecent()))}
              >
                <RefreshCw aria-hidden="true" />
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              Payments and membership verifications completed by your account.
            </p>
            {!recent.length ? (
              <p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">
                No confirmations yet. Completed verifications will appear here.
              </p>
            ) : (
              <ul className="divide-y rounded-lg border bg-card">
                {recent.map((item) => (
                  <li key={item.id} className="space-y-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 break-words font-medium">
                        {item.customerName}
                      </p>
                      <p className="font-semibold tabular-nums">
                        {money(item.amountPaise / 100)}
                      </p>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {item.vendorName} ·{" "}
                      {item.paymentMethod === "OFFLINE"
                        ? "Paid at location"
                        : "Online payment"}
                    </p>
                    {item.status !== "APPROVED" && (
                      <p className="text-sm font-medium">
                        {item.status === "PENDING"
                          ? "Awaiting admin approval"
                          : "Rejected by admin"}
                      </p>
                    )}
                    <p className="break-all text-xs text-muted-foreground">
                      {item.id}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(item.verifiedAt).toLocaleString("en-IN")}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : !review ? (
          <section
            className="space-y-5 rounded-xl border bg-card p-5 sm:p-6"
            aria-labelledby="scan-heading"
          >
            <div className="flex size-12 items-center justify-center rounded-lg bg-secondary text-primary">
              <ScanLine className="size-6" aria-hidden="true" />
            </div>
            <div>
              <h2 id="scan-heading" className="text-lg font-semibold">
                Scan the customer’s QR
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Use the QR from their booking or membership. Scanning opens the
                booking for review.
              </p>
            </div>
            <QrScanner disabled={pending || !online} onScan={find} />
            <form
              className="space-y-2 border-t pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                find(code.trim());
              }}
            >
              <label
                htmlFor="employee-booking-code"
                className="text-sm font-medium"
              >
                Or enter the Booking ID
              </label>
              <div className="flex gap-2">
                <Input
                  id="employee-booking-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={100}
                  required
                  autoComplete="off"
                  disabled={pending}
                  placeholder="Booking ID"
                />
                <Button
                  type="submit"
                  disabled={pending || !online || !code.trim()}
                >
                  Find
                </Button>
              </div>
            </form>
          </section>
        ) : (
          <section
            className="space-y-5 rounded-xl border bg-card p-5 sm:p-6"
            aria-labelledby="booking-heading"
          >
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={reset}
              >
                <ArrowLeft aria-hidden="true" />
                Scan another
              </Button>
              <Button
                variant="outline"
                size="icon-lg"
                aria-label="Refresh booking status"
                disabled={pending || !online}
                onClick={() =>
                  run(async () => {
                    const updated = await reviewBooking(review.targetId);
                    setReview(updated);
                    setUncertain(false);
                    setSuccess(false);
                  })
                }
              >
                <RefreshCw aria-hidden="true" />
              </Button>
            </div>
            <div>
              <h2
                id="booking-heading"
                ref={heading}
                tabIndex={-1}
                className="break-words text-xl font-semibold"
              >
                {review.customerName}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {review.vendorName} · {review.planName}
              </p>
              <p className="mt-2 break-all text-xs text-muted-foreground">
                Booking: {review.bookingCode}
              </p>
            </div>
            <div
              role="status"
              className="rounded-lg bg-secondary p-4 text-secondary-foreground"
            >
              <p className="flex items-center gap-2 font-semibold">
                {review.activated && (
                  <CheckCircle2
                    className="size-5 shrink-0"
                    aria-hidden="true"
                  />
                )}
                {success ? "Confirmation complete" : state?.label}
              </p>
              <p className="mt-1 text-sm leading-6">{state?.message}</p>
            </div>
            <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-4 text-sm">
              <div>
                <dt className="text-muted-foreground">
                  {review.paymentStatus === "CAPTURED"
                    ? "Amount paid"
                    : "Booking amount"}
                </dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums">
                  {money(review.amount)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Payment method</dt>
                <dd className="mt-1 font-medium">
                  {review.paymentMethod === "OFFLINE"
                    ? "At location"
                    : "Online"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Booked start</dt>
                <dd className="mt-1">
                  {new Date(review.startsAt).toLocaleString("en-IN", {
                    timeZone: review.timeZone,
                  })}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Daily slot</dt>
                <dd className="mt-1">
                  {review.slotLabel ?? "See booking details"}
                </dd>
              </div>
            </dl>
            {review.paymentStatus === "CREATED" && (
              <p className="text-sm text-muted-foreground">
                Payment deadline:{" "}
                {new Date(review.expiresAt).toLocaleString("en-IN", {
                  timeZone: review.timeZone,
                })}
              </p>
            )}
            {review.activated ? (
              <div className="space-y-3 border-t pt-4">
                <p className="break-all text-sm">
                  Confirmation:{" "}
                  <span className="font-mono">{review.confirmationId}</span>
                </p>
                <Button className="w-full" onClick={reset}>
                  Scan next customer
                </Button>
              </div>
            ) : review.approvalStatus ? (
              <div className="border-t pt-4">
                <Button className="w-full" onClick={reset}>
                  Scan next customer
                </Button>
              </div>
            ) : state?.canConfirm && canConfirm ? (
              <form
                className="space-y-4 border-t pt-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  run(async () => {
                    if (!navigator.onLine)
                      throw new Error(
                        "Connect to the internet before confirming.",
                      );
                    setUncertain(true);
                    await activate(data);
                    const updated = await reviewBooking(review.targetId);
                    setReview(updated);
                    setSuccess(updated.activated);
                    setUncertain(false);
                  });
                }}
              >
                <input type="hidden" name="targetId" value={review.targetId} />
                <fieldset
                  disabled={pending || !online || uncertain}
                  className="space-y-4"
                >
                  <label className="flex items-start gap-3 text-sm leading-6">
                    <input
                      className="mt-1 size-4 shrink-0 accent-primary"
                      type="checkbox"
                      name="customerVerified"
                      required
                    />
                    I verified this customer’s identity in person.
                  </label>
                  <label className="block space-y-2 text-sm font-medium">
                    Customer photo
                    <Input
                      type="file"
                      name="selfie"
                      accept="image/jpeg,image/png"
                      capture="user"
                      required
                      className="h-auto py-2"
                    />
                    <span className="block text-xs font-normal text-muted-foreground">
                      Take or upload a JPG or PNG, up to 4 MB.
                    </span>
                  </label>
                  {review.paymentMethod === "OFFLINE" &&
                  review.paymentStatus !== "CAPTURED" ? (
                    <label className="flex items-start gap-3 text-sm leading-6">
                      <input
                        className="mt-1 size-4 shrink-0 accent-primary"
                        type="checkbox"
                        name="paymentReceived"
                        required
                      />
                      I received {money(review.amount)} in full at this
                      location.
                    </label>
                  ) : (
                    <input type="hidden" name="paymentReceived" value="on" />
                  )}
                  <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
                    <ShieldCheck
                      className="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    This confirmation is recorded against your employee account.
                  </p>
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={pending || !online || uncertain}
                    aria-busy={pending}
                  >
                    {pending
                      ? "Confirming…"
                      : review.paymentStatus === "CAPTURED"
                        ? "Verify & activate"
                        : "Confirm payment & activate"}
                  </Button>
                </fieldset>
              </form>
            ) : (
              !canConfirm && (
                <p className="text-sm text-muted-foreground">
                  Your account can review payments. Ask an authorized employee
                  to confirm receipt.
                </p>
              )
            )}
          </section>
        )}
      </main>
    </div>
  );
}
