import { describe, expect, it } from "vitest";
import { createCustomerAuthEmail } from "@/lib/customer-auth-email-template";

describe("customer authentication emails", () => {
  it("includes an escaped verification button, fallback link and expiry", () => {
    const link =
      'https://api.zerotham.com/api/customer/auth/confirm?userId=one&token=zcv_"<test>';
    const mail = createCustomerAuthEmail({ purpose: "confirmation", link });
    expect(mail.html).toContain("Verify email address");
    expect(mail.html).toContain("24 hours");
    expect(mail.html).toContain("&amp;token=zcv_&quot;&lt;test&gt;");
    expect(mail.html).not.toContain(link);
    expect(mail.text).toContain(link);
    expect(mail.text).not.toContain("<html");
    expect(mail.html).not.toMatch(/<script|<form|<input/);
  });

  it("renders a recovery code in HTML and text with its ten-minute expiry", () => {
    const mail = createCustomerAuthEmail({
      purpose: "recovery",
      code: "012345",
    });
    expect(mail.subject).toBe("Reset your ZEROTHAM password");
    expect(mail.html).toContain("012345");
    expect(mail.html).toContain("10 minutes");
    expect(mail.text).toContain("code is 012345");
    expect(mail.text).toContain("10 minutes");
    expect(mail.html).not.toContain("Verify email address");
  });
});
