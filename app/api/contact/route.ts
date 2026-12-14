import { NextResponse } from "next/server";
import { checkBotId } from "botid/server";
import nodemailer from "nodemailer";

export const runtime = "nodejs";
export const maxDuration = 10;

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME = 200;
const MAX_MESSAGE = 5000;
const VALID_PROJECTS = ["Custom SaaS", "AI automation", "Full-stack", "Not sure yet"] as const;

type Body = {
  name?: unknown;
  email?: unknown;
  project?: unknown;
  message?: unknown;
  website?: unknown;
};

function bad(reason: string, status = 400) {
  return NextResponse.json({ ok: false, error: reason }, { status });
}

const TEST_MODE = process.env.CONTACT_TEST_MODE === "1";

export async function POST(request: Request) {
  if (!TEST_MODE) {
    const verification = await checkBotId();
    if (verification.isBot) {
      return NextResponse.json({ ok: false, error: "Access denied" }, { status: 403 });
    }
  }

  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!TEST_MODE && (!user || !pass)) {
    const missing = [!user && "GMAIL_USER", !pass && "GMAIL_APP_PASSWORD"].filter(Boolean);
    console.error(`Missing ${missing.join(", ")}`);
    return bad("Mail service not configured", 500);
  }

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return bad("Invalid JSON");
  }

  if (typeof body.website === "string" && body.website.trim() !== "") {
    return NextResponse.json({ ok: true });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const project = typeof body.project === "string" ? body.project : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";

  if (name.length < 2 || name.length > MAX_NAME) return bad("Invalid name");
  if (!EMAIL_RX.test(email)) return bad("Invalid email");
  if (!VALID_PROJECTS.includes(project as (typeof VALID_PROJECTS)[number])) return bad("Invalid project");
  if (message.length < 12 || message.length > MAX_MESSAGE) return bad("Invalid message");

  if (TEST_MODE) {
    return NextResponse.json({ ok: true });
  }

  // Line breaks and control characters in a name must not reach the mail header.
  const subject = `New WrenchIt enquiry — ${name.replace(/[\p{Cc}\u2028\u2029]+/gu, " ")}`;
  const plain = [
    `Name:    ${name}`,
    `Email:   ${email}`,
    `Project: ${project}`,
    ``,
    message,
  ].join("\n");
  const html = `<div style="font-family:ui-sans-serif,system-ui,sans-serif;font-size:15px;line-height:1.55;color:#15161B">
    <p style="margin:0 0 16px"><strong>New WrenchIt enquiry</strong></p>
    <table style="border-collapse:collapse;margin:0 0 16px">
      <tr><td style="padding:4px 12px 4px 0;color:#6B6B6B">Name</td><td style="padding:4px 0"><strong>${escapeHtml(name)}</strong></td></tr>
      <tr><td style="padding:4px 12px 4px 0;color:#6B6B6B">Email</td><td style="padding:4px 0"><a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></td></tr>
      <tr><td style="padding:4px 12px 4px 0;color:#6B6B6B">Project</td><td style="padding:4px 0">${escapeHtml(project)}</td></tr>
    </table>
    <div style="white-space:pre-wrap;border-top:1px solid #eee;padding-top:16px">${escapeHtml(message)}</div>
  </div>`;

  try {
    // Timeouts keep a stalled SMTP server from running past maxDuration.
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user, pass },
      dnsTimeout: 2000,
      connectionTimeout: 3000,
      greetingTimeout: 2000,
      socketTimeout: 4000,
    });
    await transporter.sendMail({
      from: user,
      to: process.env.CONTACT_TO || "carl@wrenchit.io",
      // Object form so the visitor's input is never parsed as an address list.
      replyTo: { name: "", address: email },
      subject,
      text: plain,
      html,
    });
  } catch (err) {
    const { code, responseCode, command } = err as { code?: string; responseCode?: number; command?: string };
    console.error("SMTP send failed", { code, responseCode, command });
    return bad("Mail send failed", 502);
  }

  return NextResponse.json({ ok: true });
}

function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
