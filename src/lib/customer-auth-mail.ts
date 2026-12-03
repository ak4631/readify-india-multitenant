import "server-only";
import nodemailer from "nodemailer";
import { prisma } from "@/lib/prisma";
import { decryptMail } from "./customer-auth-crypto";

export function authMailConfig() {
  const host = process.env.SMTP_HOST;
  const from = process.env.SMTP_FROM;
  const port = Number(process.env.SMTP_PORT ?? 587);
  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error(
      "Configure SMTP_HOST, SMTP_FROM and SMTP_PORT for customer authentication",
    );
  return { host, from, port };
}

// Called by the authenticated scheduler. API responses never wait on account-
// dependent SMTP delivery, and never return or log verification secrets.
export async function deliverAuthEmails() {
  const { host, from, port } = authMailConfig();
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: process.env.NODE_ENV === "production" && !secure,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  const rows = await prisma.$queryRaw<{ id: string; payload: string }[]>`
    UPDATE customer_auth.mail_outbox SET leased_until=now()+interval '5 minutes', attempts=attempts+1
    WHERE id IN (SELECT id FROM customer_auth.mail_outbox
      WHERE payload IS NOT NULL AND attempts<5 AND valid_until>now() AND next_attempt_at<=now()
      AND (leased_until IS NULL OR leased_until<now()) ORDER BY next_attempt_at LIMIT 10 FOR UPDATE SKIP LOCKED)
    RETURNING id,payload`;
  let sent = 0,
    failed = 0;
  try {
    for (const row of rows) {
      try {
        await transport.sendMail({ from, ...decryptMail(row.payload) });
        await prisma.$executeRaw`DELETE FROM customer_auth.mail_outbox WHERE id=${row.id}::uuid`;
        sent++;
      } catch {
        // SMTP errors can contain credentials, addresses or message bodies.
        console.error("Customer authentication email delivery failed", {
          id: row.id,
        });
        await prisma.$executeRaw`UPDATE customer_auth.mail_outbox SET leased_until=NULL,next_attempt_at=now()+interval '1 minute' WHERE id=${row.id}::uuid`;
        failed++;
      }
    }
    await prisma.$executeRaw`DELETE FROM customer_auth.mail_outbox WHERE valid_until<=now() OR (attempts>=5 AND (leased_until IS NULL OR leased_until<now()))`;
    await prisma.$executeRaw`DELETE FROM customer_auth.throttles WHERE expires_at<now()`;
    await prisma.$executeRaw`DELETE FROM customer_auth.challenges WHERE expires_at<now()`;
    await prisma.$executeRaw`DELETE FROM customer_auth.sessions WHERE expires_at<now()`;
  } finally {
    transport.close();
  }
  return { sent, failed };
}
