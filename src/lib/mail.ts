import nodemailer from "nodemailer";

export const mailConfigured = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

export async function sendMail(opts: { to: string; subject: string; html: string; text: string }) {
  if (!mailConfigured()) throw new Error("Email sending is not set up: SMTP_HOST, SMTP_USER and SMTP_PASS are missing on the server.");
  const port = Number(process.env.SMTP_PORT ?? 465);
  const t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
  await t.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, ...opts });
}
