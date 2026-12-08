type AuthEmail =
  | { purpose: "confirmation"; link: string }
  | { purpose: "recovery"; code: string };

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

export function createCustomerAuthEmail(input: AuthEmail) {
  const confirmation = input.purpose === "confirmation";
  const subject = confirmation
    ? "Verify your ZEROTHAM email address"
    : "Reset your ZEROTHAM password";
  const preheader = confirmation
    ? "One click to verify your email and get started. This link expires in 24 hours."
    : "Your password reset code expires in 10 minutes.";
  const title = confirmation
    ? "You're almost there."
    : "Let's get you back in.";
  const description = confirmation
    ? "Welcome to ZEROTHAM. Verify your email address to finish setting up your account."
    : "We received a request to reset your password. Enter this code in the ZEROTHAM app to choose a new password.";
  const action =
    input.purpose === "confirmation"
      ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:28px 0"><tr><td bgcolor="#285b36" style="border-radius:8px"><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:16px 26px;color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;border:1px solid #285b36;border-radius:8px">Verify email address &rarr;</a></td></tr></table><p style="font-size:13px;color:#65716a;line-height:1.6">This link expires in <strong>24 hours</strong> and can be used once. After verification, return to the app and sign in.</p><p style="font-size:12px;color:#65716a;line-height:1.6">Button not working? Copy this link into your browser:<br><a href="${escapeHtml(input.link)}" style="color:#285b36;word-break:break-all">${escapeHtml(input.link)}</a></p>`
      : `<table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="margin:28px 0"><tr><td align="center" bgcolor="#edf3e8" style="padding:24px 12px;border:1px solid #dce7d5;border-radius:8px"><span dir="ltr" style="font-family:Consolas,monospace;font-size:36px;font-weight:700;letter-spacing:8px;color:#23462d">${escapeHtml(input.code)}</span></td></tr></table><p style="font-size:13px;color:#65716a;line-height:1.6">This code expires in <strong>10 minutes</strong> and can be used once. Keep it private.</p>`;
  const text =
    input.purpose === "confirmation"
      ? `Welcome to ZEROTHAM. Verify your email address by opening this link:\n${input.link}\nThis link expires in 24 hours and can be used once. After verification, return to the app and sign in. If you did not create an account, ignore this email.`
      : `Your ZEROTHAM password reset code is ${input.code}. It expires in 10 minutes and can be used once. Enter it in the app to choose a new password. If you did not request this, ignore this email.`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;padding:0;background-color:#f3f5ef;font-family:Arial,Helvetica,sans-serif;color:#25352b">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${preheader}</div>
<table role="presentation" cellspacing="0" cellpadding="0" width="100%" bgcolor="#f3f5ef"><tr><td align="center" style="padding:36px 16px">
<table role="presentation" cellspacing="0" cellpadding="0" width="560" style="width:100%;max-width:560px">
<tr><td style="padding:0 8px 22px;font-size:24px;font-weight:800;letter-spacing:3px;color:#285b36">ZEROTHAM</td></tr>
<tr><td bgcolor="#ffffff" style="padding:36px 28px;border:1px solid #e0e6dc;border-top:5px solid #9fc64a;border-radius:12px">
<p style="margin:0 0 14px;font-size:11px;font-weight:700;letter-spacing:2px;color:#687a56">${confirmation ? "EMAIL VERIFICATION" : "PASSWORD RECOVERY"}</p>
<h1 style="margin:0 0 18px;font-size:28px;line-height:1.25;color:#23462d">${title}</h1>
<p style="margin:0;font-size:16px;line-height:1.7;color:#536157">${description}</p>
${action}
<hr style="border:0;border-top:1px solid #e9ede4;margin:28px 0 20px">
<p style="margin:0;font-size:12px;line-height:1.7;color:#788176">${confirmation ? "If you didn't create a ZEROTHAM account, you can ignore this email." : "If you didn't request a password reset, you can ignore this email. Your password will stay the same."}</p>
</td></tr>
<tr><td align="center" style="padding:22px 12px;font-size:12px;line-height:1.7;color:#7a8575">ZEROTHAM &middot; A Better Way to Grow.<br>This is an automated account email.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
