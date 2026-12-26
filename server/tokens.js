import { createHmac, timingSafeEqual } from 'node:crypto';
const sign = (secret, body) => createHmac('sha256', secret).update(`ticket:${body}`).digest('base64url');
/** Small signed passes between the sign-in server and the trading worker. Both need the same APP_SECRET. */
export const ticket = (secret, data) => { const b = Buffer.from(JSON.stringify(data)).toString('base64url'); return `${b}.${sign(secret, b)}`; };
export function openTicket(secret, t, kind, now) { const [b, s] = String(t ?? '').split('.'); if (!b || !s) return null; const a = Buffer.from(sign(secret, b)), c = Buffer.from(s); if (a.length !== c.length || !timingSafeEqual(a, c)) return null; const d = JSON.parse(Buffer.from(b, 'base64url')); return d.k === kind && d.e > now ? d : null; }
