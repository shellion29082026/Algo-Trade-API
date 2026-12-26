import nodemailer from 'nodemailer';
/** Sends straight to your own SMTP server. No email service API is used. */
export function smtpMailer(env = process.env) {
  if (!env.SMTP_HOST) return null;
  const port = Number(env.SMTP_PORT || 587);
  const t = nodemailer.createTransport({ host: env.SMTP_HOST, port, secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465, requireTLS: port !== 465 && env.SMTP_ALLOW_PLAIN !== 'true', auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  return { send: m => t.sendMail({ from: env.MAIL_FROM || env.SMTP_USER, ...m }) };
}
export const consoleMailer = () => ({ send: async m => { console.log(`\n--- Email to ${m.to} ---\n${m.subject}\n${m.text}\n---\n`); } });
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const WHY = { login: 'sign in', register: 'confirm your email', reset: 'reset your password', stepup: 'approve a change to your trading account', 'staff-login': 'sign in to the staff apps', 'staff-reset': 'set your staff password' };
export function codeMail({ brand, code, purpose, minutes }) {
  const why = WHY[purpose];
  return { subject: `${code} is your ${brand} code`, text: `Your code to ${why} is ${code}.\n\nIt works for ${minutes} minutes and can be used once.\n\nIf you did not ask for this, do not share the code. Change your password if it happens again.\n\n${brand} staff will never ask for this code.`, html: `<div style="font:16px/1.5 Arial,sans-serif;color:#1d1b26;max-width:460px"><p>Your code to ${esc(why)}:</p><p style="font-size:34px;font-weight:bold;letter-spacing:6px;margin:18px 0">${esc(code)}</p><p>It works for ${minutes} minutes and can be used once.</p><p style="color:#625f70;font-size:14px">If you did not ask for this, do not share the code. ${esc(brand)} staff will never ask for it.</p></div>` };
}
export const existsMail = brand => ({ subject: `You already have a ${brand} account`, text: `Someone tried to open a ${brand} account with this email address, but you already have one.\n\nIf it was you, sign in or reset your password. If not, you can ignore this email.` });
