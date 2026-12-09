import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/hooks/use-permission", () => ({ usePermission: () => true }));
vi.mock("@/lib/action-client", () => ({
  actionClient: (action: unknown) => action,
}));
vi.mock("@/server/actions/vendors.actions", () => ({
  submitVendorForReview: vi.fn(),
  approveVendor: vi.fn(),
  reopenLegacyListing: vi.fn(),
  publishVendor: vi.fn(),
  rejectVendor: vi.fn(),
  suspendVendor: vi.fn(),
  reviseRejectedVendor: vi.fn(),
  requestListingReactivation: vi.fn(),
}));
import { SetupReview } from "@/components/vendors/setup-review";
const base = {
  vendorId: "listing",
  ready: true,
  issues: [],
  reviewer: true,
  submissionVersion: 1,
};
describe("Super Admin listing approval screen", () => {
  it("explains why a draft cannot be approved and offers submission", () => {
    const html = renderToStaticMarkup(
      createElement(SetupReview, { ...base, status: "DRAFT" }),
    );
    expect(html).toContain("This listing is a draft");
    expect(html).toContain("Submit for approval");
    expect(html).not.toMatch(/>Approve<\/button>/);
  });
  it("links missing setup requirements and disables submission until ready", () => {
    const html = renderToStaticMarkup(
      createElement(SetupReview, {
        ...base,
        status: "DRAFT",
        ready: false,
        issues: [{ section: "plans", message: "Add a required plan" }],
      }),
    );
    expect(html).toContain('href="/vendors/listing?tab=plans"');
    expect(html).toContain("Add a required plan");
    expect(
      html.match(/<button\b[^>]*>Submit for approval<\/button>/)?.[0],
    ).toContain("disabled");
  });
  it("puts approval beside the review instructions for a submitted version", () => {
    const html = renderToStaticMarkup(
      createElement(SetupReview, { ...base, status: "UNDER_REVIEW" }),
    );
    expect(html).toMatch(/>Approve<\/button>/);
    expect(html).toContain("Review documents");
    expect(html).not.toContain("Submit for approval");
  });
  it("offers publication after approval", () => {
    const html = renderToStaticMarkup(
      createElement(SetupReview, { ...base, status: "APPROVED" }),
    );
    expect(html).toMatch(/>Publish<\/button>/);
    expect(html).not.toMatch(/>Approve<\/button>/);
  });
  it("routes legacy submissions through resubmission without a broken approval button", () => {
    const html = renderToStaticMarkup(
      createElement(SetupReview, {
        ...base,
        status: "UNDER_REVIEW",
        submissionVersion: 0,
      }),
    );
    expect(html).toContain("no versioned submission");
    expect(html).toContain("Return legacy review to draft");
    expect(html).not.toMatch(/>Approve<\/button>/);
    expect(html).not.toMatch(/>Reject<\/button>/);
  });
  it("keeps partner submission guidance separate from Super Admin review", () => {
    const html = renderToStaticMarkup(
      createElement(SetupReview, { ...base, reviewer: false, status: "DRAFT" }),
    );
    expect(html).toContain("Submit complete listing");
    expect(html).not.toContain("Listing approval");
  });
});
