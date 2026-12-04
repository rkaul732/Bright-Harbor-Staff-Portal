import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";

export const dynamic = "force-dynamic";
const roles = ["employee", "supervisor", "director", "super_admin"] as const;
type Role = typeof roles[number];
type Profile = { id: string; email: string; role: Role; must_reset: boolean; activated_at: string | null };
const firstSuperAdmin = "rkaul@brightharbor.org";
const accessCookie = "bh_access";
const refreshCookie = "bh_refresh";
const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}
function client(key: string) {
  return createClient(projectUrl, key, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
}
function admin() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not configured in Netlify.");
  return client(key);
}
function validPassword(value: string) {
  return [...value].length === 10 && /[A-Z]/.test(value) && /[a-z]/.test(value) && (value.match(/[^A-Za-z0-9\s]/g) ?? []).length >= 2 && value !== "Bright123!";
}
function roleRank(role: string) { return roles.indexOf(role as Role); }
async function setSession(session: Session) {
  const jar = await cookies();
  const options = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/" };
  jar.set(accessCookie, session.access_token, { ...options, maxAge: session.expires_in });
  jar.set(refreshCookie, session.refresh_token, { ...options, maxAge: 7 * 24 * 60 * 60 });
}
async function clearSession() {
  const jar = await cookies();
  jar.delete(accessCookie);
  jar.delete(refreshCookie);
}
async function currentUser(): Promise<{ profile: Profile; accessToken: string; refreshToken: string } | null> {
  const jar = await cookies();
  let accessToken = jar.get(accessCookie)?.value;
  let refreshToken = jar.get(refreshCookie)?.value;
  if (!refreshToken) return null;
  const auth = client(publishableKey);
  let identity = accessToken ? await auth.auth.getUser(accessToken) : null;
  if (!identity?.data.user) {
    const refreshed = await auth.auth.refreshSession({ refresh_token: refreshToken });
    if (refreshed.error || !refreshed.data.session || !refreshed.data.user) return null;
    await setSession(refreshed.data.session);
    accessToken = refreshed.data.session.access_token;
    refreshToken = refreshed.data.session.refresh_token;
    identity = { data: { user: refreshed.data.user } } as typeof identity;
  }
  const userId = identity?.data.user?.id;
  if (!userId || !accessToken || !refreshToken) return null;
  const { data, error } = await admin().from("portal_profiles").select("id,email,role,must_reset,activated_at").eq("id", userId).single();
  if (error || !data) return null;
  return { profile: data as Profile, accessToken, refreshToken };
}
async function notifyActivation(email: string) {
  const db = admin();
  const { data, error } = await db.from("portal_notifications").insert({ email }).select("id").single();
  if (error || !data) return false;
  if (!process.env.RESEND_API_KEY || !process.env.NOTIFICATION_FROM_EMAIL) return false;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.NOTIFICATION_FROM_EMAIL, to: email, subject: "Your Bright Harbor account is active", html: "<p>Your password has been changed and your Bright Harbor Staff Portal account has been successfully activated.</p><p>If you did not make this change, contact your administrator immediately.</p>" }),
    });
    if (!response.ok) return false;
    await db.from("portal_notifications").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", data.id);
    return true;
  } catch { return false; }
}
async function sendPendingEmail(db: SupabaseClient, id: number, email: string) {
  if (!process.env.RESEND_API_KEY || !process.env.NOTIFICATION_FROM_EMAIL) return false;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.NOTIFICATION_FROM_EMAIL, to: email, subject: "Your Bright Harbor account is active", html: "<p>Your password has been changed and your Bright Harbor Staff Portal account has been successfully activated.</p>" }),
    });
    if (!response.ok) return false;
    await db.from("portal_notifications").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", id);
    return true;
  } catch { return false; }
}

export async function GET() {
  if (!projectUrl || !publishableKey || !process.env.SUPABASE_SECRET_KEY) return json({ authenticated: false, setupAvailable: false, configurationNeeded: true });
  try {
    const active = await currentUser();
    if (active) return json({ authenticated: true, email: active.profile.email, role: active.profile.role, mustReset: active.profile.must_reset });
    const { data, error } = await admin().from("portal_profiles").select("id").eq("role", "super_admin").limit(1);
    if (error) return json({ authenticated: false, setupAvailable: false, configurationNeeded: true });
    return json({ authenticated: false, setupAvailable: !data?.length });
  } catch { return json({ authenticated: false, setupAvailable: false, configurationNeeded: true }); }
}

export async function POST(request: Request) {
  const origin = (await headers()).get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Invalid request origin." }, 403);
  if (!projectUrl || !publishableKey || !process.env.SUPABASE_SECRET_KEY) return json({ error: "The portal is awaiting its Supabase configuration in Netlify." }, 503);
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return json({ error: "Invalid request." }, 400); }
  const action = String(body.action ?? "");
  const db = admin();

  if (action === "login") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const result = await client(publishableKey).auth.signInWithPassword({ email, password });
    if (result.error || !result.data.session || !result.data.user) return json({ error: "Email or password is incorrect." }, 401);
    const { data: profile } = await db.from("portal_profiles").select("id,email,role,must_reset").eq("id", result.data.user.id).single();
    if (!profile) return json({ error: "This account is not registered for the staff portal." }, 403);
    await setSession(result.data.session);
    return json({ ok: true, email: profile.email, role: profile.role, mustReset: profile.must_reset });
  }
  if (action === "setup") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const token = String(body.token ?? "");
    if (!process.env.ADMIN_SETUP_TOKEN || token !== process.env.ADMIN_SETUP_TOKEN || email !== firstSuperAdmin) return json({ error: "Setup details are invalid." }, 403);
    const { data: existing, error: lookupError } = await db.from("portal_profiles").select("id").eq("role", "super_admin").limit(1);
    if (lookupError) return json({ error: "The portal database has not been set up yet." }, 503);
    if (existing?.length) return json({ error: "A Super Admin already exists." }, 409);
    const created = await db.auth.admin.createUser({ email, password: "Bright123!", email_confirm: true });
    if (created.error || !created.data.user) return json({ error: created.error?.message ?? "Could not create the account." }, 400);
    const inserted = await db.from("portal_profiles").insert({ id: created.data.user.id, email, role: "super_admin", must_reset: true });
    if (inserted.error) {
      await db.auth.admin.deleteUser(created.data.user.id);
      return json({ error: "Could not finish creating the account." }, 500);
    }
    return json({ ok: true });
  }

  const active = await currentUser();
  if (!active) return json({ error: "Please sign in." }, 401);
  const user = active.profile;
  if (action === "logout") {
    const auth = client(publishableKey);
    await auth.auth.setSession({ access_token: active.accessToken, refresh_token: active.refreshToken });
    await auth.auth.signOut();
    await clearSession();
    return json({ ok: true });
  }
  if (action === "reset") {
    const password = String(body.password ?? "");
    if (!user.must_reset) return json({ error: "Your account is already active." }, 409);
    if (!validPassword(password)) return json({ error: "Use exactly 10 characters with an uppercase letter, a lowercase letter, and two special characters." }, 400);
    const auth = client(publishableKey);
    const session = await auth.auth.setSession({ access_token: active.accessToken, refresh_token: active.refreshToken });
    if (session.error) return json({ error: "Please sign in again." }, 401);
    const updated = await auth.auth.updateUser({ password });
    if (updated.error) return json({ error: updated.error.message }, 400);
    const signedIn = await client(publishableKey).auth.signInWithPassword({ email: user.email, password });
    if (signedIn.error || !signedIn.data.session) return json({ error: "Password changed. Sign in again with your new password." }, 409);
    await setSession(signedIn.data.session);
    const activation = await db.from("portal_profiles").update({ must_reset: false, activated_at: new Date().toISOString() }).eq("id", user.id);
    if (activation.error) return json({ error: "Password changed. Sign in again to complete activation." }, 500);
    const emailSent = await notifyActivation(user.email);
    return json({ ok: true, emailSent });
  }
  if (user.must_reset) return json({ error: "Activate your account first." }, 403);
  if (roleRank(user.role) < roleRank("supervisor")) return json({ error: "Management access required." }, 403);

  if (action === "list") {
    const [accounts, pending] = await Promise.all([
      db.from("portal_profiles").select("email,role,must_reset,activated_at").order("email"),
      db.from("portal_notifications").select("id", { count: "exact", head: true }).eq("status", "pending"),
    ]);
    if (accounts.error || pending.error) return json({ error: "Could not load accounts." }, 500);
    return json({ accounts: (accounts.data ?? []).map(a => ({ email: a.email, role: a.role, mustReset: a.must_reset, activatedAt: a.activated_at })), pendingEmails: pending.count ?? 0 });
  }
  if (action === "import") {
    if (roleRank(user.role) < roleRank("director")) return json({ error: "Director access required." }, 403);
    const raw = String(body.emails ?? "");
    const emailList = [...new Set((raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map(v => v.toLowerCase()))];
    if (raw.length > 10000 || !emailList.length || emailList.length > 25) return json({ error: "Include 1 to 25 valid work email addresses at a time." }, 400);
    let added = 0, skipped = 0;
    for (const email of emailList) {
      const existing = await db.from("portal_profiles").select("id").eq("email", email).maybeSingle();
      if (existing.error) return json({ error: "Could not check the staff directory." }, 500);
      if (existing.data) { skipped++; continue; }
      const created = await db.auth.admin.createUser({ email, password: "Bright123!", email_confirm: true });
      if (created.error || !created.data.user) { skipped++; continue; }
      const inserted = await db.from("portal_profiles").insert({ id: created.data.user.id, email, role: "employee", must_reset: true });
      if (inserted.error) { await db.auth.admin.deleteUser(created.data.user.id); skipped++; }
      else added++;
    }
    return json({ ok: true, added, skipped });
  }
  if (action === "retry") {
    if (roleRank(user.role) < roleRank("director")) return json({ error: "Director access required." }, 403);
    if (!process.env.RESEND_API_KEY || !process.env.NOTIFICATION_FROM_EMAIL) return json({ error: "Email delivery is not configured." }, 503);
    const { data: pending } = await db.from("portal_notifications").select("id,email").eq("status", "pending").limit(50);
    let sent = 0;
    for (const item of pending ?? []) if (await sendPendingEmail(db, item.id, item.email)) sent++;
    return json({ ok: true, sent });
  }
  if (action === "setRole") {
    if (user.role !== "super_admin") return json({ error: "Super Admin access required." }, 403);
    const email = String(body.email ?? "").trim().toLowerCase();
    const role = String(body.role ?? "");
    if (!roles.includes(role as Role)) return json({ error: "Choose a valid account level." }, 400);
    if (email === user.email && role !== "super_admin") return json({ error: "You cannot remove your own Super Admin access." }, 400);
    const { data, error } = await db.from("portal_profiles").update({ role }).eq("email", email).select("id").maybeSingle();
    if (error || !data) return json({ error: "Account not found." }, 404);
    return json({ ok: true });
  }
  return json({ error: "Unknown action." }, 400);
}
