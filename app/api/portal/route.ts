import { env } from "cloudflare:workers";
import { eq, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { getDb } from "@/db";
import { notifications, sessions, users } from "@/db/schema";

export const dynamic = "force-dynamic";
const encoder = new TextEncoder();
const cookieName = "bh_session";
const sevenDays = 7 * 24 * 60 * 60 * 1000;
const roles = ["employee", "supervisor", "director", "super_admin"] as const;
type Role = typeof roles[number];
const roleRank = (role: string) => roles.indexOf(role as Role);
const firstSuperAdmin = "rkaul@brightharbor.org";

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}
function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
async function sha256(value: string) {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}
async function hashPassword(password: string, salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)))) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: encoder.encode(salt), iterations: 180000, hash: "SHA-256" }, key, 256);
  return `${salt}:${bytesToHex(new Uint8Array(bits))}`;
}
async function verifyPassword(password: string, stored: string) {
  const [salt] = stored.split(":");
  if (!salt) return false;
  const candidate = await hashPassword(password, salt);
  const a = encoder.encode(candidate), b = encoder.encode(stored);
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}
function validPassword(value: string) {
  return [...value].length === 10 && /[A-Z]/.test(value) && /[a-z]/.test(value) && (value.match(/[^A-Za-z0-9\s]/g) ?? []).length >= 2 && value !== "Bright123!";
}
async function currentUser() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  const db = getDb();
  const tokenHash = await sha256(token);
  const session = await db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash)).get();
  if (!session || session.expiresAt < Date.now()) return null;
  return await db.select().from(users).where(eq(users.email, session.email)).get() ?? null;
}
async function createSession(email: string) {
  const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const db = getDb();
  await db.insert(sessions).values({ tokenHash: await sha256(token), email, expiresAt: Date.now() + sevenDays });
  (await cookies()).set(cookieName, token, { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: sevenDays / 1000 });
}
async function notifyActivation(email: string) {
  const db = getDb();
  const result = await db.insert(notifications).values({ email, createdAt: new Date().toISOString() }).returning({ id: notifications.id });
  if (!env.RESEND_API_KEY || !env.NOTIFICATION_FROM_EMAIL) return false;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: env.NOTIFICATION_FROM_EMAIL, to: email, subject: "Your Bright Harbor account is active", html: "<p>Your password has been changed and your Bright Harbor Staff Portal account has been successfully activated.</p><p>If you did not make this change, contact your administrator immediately.</p>" }),
    });
    if (!response.ok) return false;
    await db.update(notifications).set({ status: "sent", sentAt: new Date().toISOString() }).where(eq(notifications.id, result[0].id));
    return true;
  } catch { return false; }
}

export async function GET() {
  const user = await currentUser();
  if (!user) {
    const existing = await getDb().select({ email: users.email }).from(users).where(eq(users.role, "super_admin")).get();
    return json({ authenticated: false, setupAvailable: !existing });
  }
  return json({ authenticated: true, email: user.email, role: user.role, mustReset: Boolean(user.mustReset) });
}

export async function POST(request: Request) {
  const origin = (await headers()).get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Invalid request origin." }, 403);
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return json({ error: "Invalid request." }, 400); }
  const action = String(body.action ?? "");
  const db = getDb();

  if (action === "login") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const user = await db.select().from(users).where(eq(users.email, email)).get();
    if (!user || user.lockedUntil > Date.now() || !(await verifyPassword(password, user.passwordHash))) {
      if (user && user.lockedUntil <= Date.now()) {
        const failedAttempts = user.failedAttempts + 1;
        await db.update(users).set({ failedAttempts, lockedUntil: failedAttempts >= 5 ? Date.now() + 15 * 60 * 1000 : 0 }).where(eq(users.email, email));
      }
      return json({ error: "Email or password is incorrect. After five attempts, try again in 15 minutes." }, 401);
    }
    await db.update(users).set({ failedAttempts: 0, lockedUntil: 0 }).where(eq(users.email, email));
    await createSession(email);
    return json({ ok: true, email, role: user.role, mustReset: Boolean(user.mustReset) });
  }

  if (action === "setup") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const token = String(body.token ?? "");
    if (!env.ADMIN_SETUP_TOKEN || token !== env.ADMIN_SETUP_TOKEN || email !== firstSuperAdmin) return json({ error: "Setup details are invalid." }, 403);
    const existing = await db.select({ email: users.email }).from(users).where(eq(users.role, "super_admin")).get();
    if (existing) return json({ error: "A Super Admin already exists." }, 409);
    await db.insert(users).values({ email, passwordHash: await hashPassword("Bright123!"), role: "super_admin", mustReset: 1, createdAt: new Date().toISOString() });
    return json({ ok: true });
  }

  const user = await currentUser();
  if (!user) return json({ error: "Please sign in." }, 401);

  if (action === "logout") {
    const token = (await cookies()).get(cookieName)?.value;
    if (token) await db.delete(sessions).where(eq(sessions.tokenHash, await sha256(token)));
    (await cookies()).delete(cookieName);
    return json({ ok: true });
  }
  if (action === "reset") {
    const password = String(body.password ?? "");
    if (!user.mustReset) return json({ error: "Your account is already active." }, 409);
    if (!validPassword(password)) return json({ error: "Use exactly 10 characters with an uppercase letter, a lowercase letter, and two special characters." }, 400);
    await db.update(users).set({ passwordHash: await hashPassword(password), mustReset: 0, activatedAt: new Date().toISOString() }).where(eq(users.email, user.email));
    await db.delete(sessions).where(eq(sessions.email, user.email));
    await createSession(user.email);
    const emailSent = await notifyActivation(user.email);
    return json({ ok: true, emailSent });
  }
  if (user.mustReset) return json({ error: "Activate your account first." }, 403);
  if (roleRank(user.role) < roleRank("supervisor")) return json({ error: "Management access required." }, 403);

  if (action === "import") {
    if (roleRank(user.role) < roleRank("director")) return json({ error: "Director access required." }, 403);
    const raw = String(body.emails ?? "");
    if (raw.length > 30000) return json({ error: "Import is too large. Upload up to 500 addresses at a time." }, 400);
    const emailList = [...new Set((raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map(v => v.toLowerCase()))];
    if (!emailList.length || emailList.length > 500) return json({ error: "Include 1 to 500 valid work email addresses." }, 400);
    const passwordHash = await hashPassword("Bright123!");
    const createdAt = new Date().toISOString();
    let added = 0;
    for (let i = 0; i < emailList.length; i += 50) {
      const batch = emailList.slice(i, i + 50).map(email => ({ email, passwordHash, role: "employee", mustReset: 1, createdAt }));
      const inserted = await db.insert(users).values(batch).onConflictDoNothing().returning({ email: users.email });
      added += inserted.length;
    }
    return json({ ok: true, added, skipped: emailList.length - added });
  }
  if (action === "list") {
    const accounts = await db.select({ email: users.email, role: users.role, mustReset: users.mustReset, activatedAt: users.activatedAt }).from(users).orderBy(users.email);
    const pending = await db.select({ count: sql<number>`count(*)` }).from(notifications).where(eq(notifications.status, "pending")).get();
    return json({ accounts, pendingEmails: pending?.count ?? 0 });
  }
  if (action === "retry") {
    if (roleRank(user.role) < roleRank("director")) return json({ error: "Director access required." }, 403);
    if (!env.RESEND_API_KEY || !env.NOTIFICATION_FROM_EMAIL) return json({ error: "Email delivery is not configured." }, 503);
    const pending = await db.select().from(notifications).where(eq(notifications.status, "pending")).limit(50);
    let sent = 0;
    for (const item of pending) {
      try {
        const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ from: env.NOTIFICATION_FROM_EMAIL, to: item.email, subject: "Your Bright Harbor account is active", html: "<p>Your password has been changed and your Bright Harbor Staff Portal account has been successfully activated.</p>" }) });
        if (response.ok) { await db.update(notifications).set({ status: "sent", sentAt: new Date().toISOString() }).where(eq(notifications.id, item.id)); sent++; }
      } catch { /* Leave queued for another attempt. */ }
    }
    return json({ ok: true, sent });
  }
  if (action === "setRole") {
    if (user.role !== "super_admin") return json({ error: "Super Admin access required." }, 403);
    const email = String(body.email ?? "").trim().toLowerCase();
    const role = String(body.role ?? "");
    if (!roles.includes(role as Role)) return json({ error: "Choose a valid account level." }, 400);
    if (email === user.email && role !== "super_admin") return json({ error: "You cannot remove your own Super Admin access." }, 400);
    const target = await db.select({ email: users.email }).from(users).where(eq(users.email, email)).get();
    if (!target) return json({ error: "Account not found." }, 404);
    await db.update(users).set({ role }).where(eq(users.email, email));
    return json({ ok: true });
  }
  return json({ error: "Unknown action." }, 400);
}
