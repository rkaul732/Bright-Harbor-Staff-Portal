import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { clearStaffingSession, saveStaffingSession, staffingClient, staffingConfigured, staffingUser } from "@/lib/staffing-auth";

export const dynamic = "force-dynamic";
const roles = ["employee", "supervisor", "director", "super_admin"] as const;
type Role = typeof roles[number];
type Profile = { id: string; email: string; role: Role; role_override: boolean; must_reset: boolean; activated_at: string | null };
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
  return [...value].length === 10 && /[A-Z]/.test(value) && /[a-z]/.test(value) && /[0-9]/.test(value) && (value.match(/[^A-Za-z0-9\s]/g) ?? []).length >= 2 && value !== "Bright123!";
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
async function staffingDetails(userId: string, email: string, accessToken: string) {
  const staffing = staffingClient(accessToken);
  const [adminProfile, supervisorProfile, person, passwordStatus] = await Promise.all([
    staffing.from("admin_profiles").select("status,is_super_admin").eq("user_id", userId).maybeSingle(),
    staffing.from("supervisor_profiles").select("status").eq("user_id", userId).maybeSingle(),
    staffing.from("users").select("full_name").eq("id", userId).maybeSingle(),
    staffing.rpc("staff_portal_password_reset_required"),
  ]);
  if (passwordStatus.error || typeof passwordStatus.data !== "boolean") throw new Error("Shared password status is unavailable.");
  const role: Role | null = adminProfile.error || supervisorProfile.error ? null
    : adminProfile.data?.status === "approved" ? (adminProfile.data.is_super_admin ? "super_admin" : "director")
    : supervisorProfile.data?.status === "approved" ? "supervisor" : "employee";
  const fullName = String(person.data?.full_name ?? "").trim();
  const parts = fullName.split(/\s+/).filter(Boolean);
  const name = !person.error && parts.length > 1 && fullName.toLowerCase() !== email.split("@")[0]
    ? { first_name: parts[0], last_name: parts.slice(1).join(" ") } : null;
  return { role, name, mustReset: passwordStatus.data };
}
async function ensureProfile(userId: string, email: string, accessToken: string): Promise<Profile | null> {
  const db = admin();
  const existing = await db.from("portal_profiles").select("id,email,role,role_override,must_reset,activated_at").eq("email", email).maybeSingle();
  if (existing.error) return null;
  const details = await staffingDetails(userId, email, accessToken);
  let data = existing.data;
  if (!data) {
    const created = await db.from("portal_profiles").insert({ id: userId, email, role: details.role ?? (email === firstSuperAdmin ? "super_admin" : "employee"), must_reset: details.mustReset, activated_at: details.mustReset ? null : new Date().toISOString() }).select("id,email,role,role_override,must_reset,activated_at").single();
    if (created.error || !created.data) return null;
    data = created.data;
    if (details.name) await db.from("staff_directory").upsert({ work_email: email, data: { work_email: email, ...details.name } }, { onConflict: "work_email", ignoreDuplicates: true });
  } else if (data.must_reset !== details.mustReset || (!data.role_override && details.role && data.role !== details.role)) {
    const updated = await db.from("portal_profiles").update({
      ...(!data.role_override && details.role ? { role: details.role } : {}),
      must_reset: details.mustReset,
      activated_at: details.mustReset ? null : (data.activated_at ?? new Date().toISOString()),
    }).eq("email", email).select("id,email,role,role_override,must_reset,activated_at").single();
    if (updated.error || !updated.data) return null;
    data = updated.data;
  }
  return data as Profile;
}
async function currentUser(): Promise<{ profile: Profile; accessToken: string; refreshToken: string } | null> {
  const identity = await staffingUser();
  const email = identity?.user.email?.trim().toLowerCase();
  if (!email || !identity) return null;
  const profile = await ensureProfile(identity.user.id, email, identity.accessToken);
  return profile ? { profile, accessToken: identity.accessToken, refreshToken: identity.refreshToken } : null;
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
  if (!projectUrl || !process.env.SUPABASE_SECRET_KEY || !staffingConfigured()) return json({ authenticated: false, configurationNeeded: true });
  try {
    const active = await currentUser();
    if (active) return json({ authenticated: true, email: active.profile.email, role: active.profile.role, mustReset: active.profile.must_reset });
    return json({ authenticated: false });
  } catch { return json({ authenticated: false, configurationNeeded: true }); }
}

export async function POST(request: Request) {
  const origin = (await headers()).get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Invalid request origin." }, 403);
  if (!projectUrl || !process.env.SUPABASE_SECRET_KEY || !staffingConfigured()) return json({ error: "The portal is awaiting its Supabase configuration in Netlify." }, 503);
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return json({ error: "Invalid request." }, 400); }
  const action = String(body.action ?? "");
  const db = admin();

  if (action === "login") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const result = await staffingClient().auth.signInWithPassword({ email, password });
    if (result.error) {
      if (result.error.code === "email_not_confirmed") return json({ error: "Confirm your work email using the Bright Harbor setup message, or contact Rebecca Kaul for a new confirmation link." }, 403);
      return result.error.code === "invalid_credentials"
        ? json({ error: "Email or password is incorrect." }, 401)
        : json({ error: "Staff Portal sign-in is temporarily unavailable. Please try again later." }, 503);
    }
    if (!result.data.session || !result.data.user) return json({ error: "Could not start your session. Please try again." }, 503);
    const signedInEmail = result.data.user.email?.trim().toLowerCase();
    if (!signedInEmail) return json({ error: "Work email is required." }, 400);
    const profile = await ensureProfile(result.data.user.id, signedInEmail, result.data.session.access_token);
    if (!profile) return json({ error: "Could not load your portal account." }, 500);
    const recorded = await db.from("portal_sign_in_events").insert({ email: profile.email });
    if (recorded.error) return json({ error: "Could not record this sign-in. Please try again." }, 503);
    await saveStaffingSession(result.data.session);
    return json({ ok: true, email: profile.email, role: profile.role, mustReset: profile.must_reset });
  }

  const active = await currentUser();
  if (!active) return json({ error: "Please sign in." }, 401);
  const user = active.profile;
  if (action === "logout") {
    const auth = staffingClient();
    await auth.auth.setSession({ access_token: active.accessToken, refresh_token: active.refreshToken });
    await auth.auth.signOut({ scope: "local" });
    await clearStaffingSession();
    return json({ ok: true });
  }
  if (action === "reset") {
    if (!user.must_reset) return json({ error: "This account does not need a temporary-password reset." }, 409);
    const password = String(body.password ?? "");
    if (!validPassword(password)) return json({ error: "Use exactly 10 characters with an uppercase letter, a lowercase letter, a number, and two special characters." }, 400);
    const auth = staffingClient();
    const restored = await auth.auth.setSession({ access_token: active.accessToken, refresh_token: active.refreshToken });
    if (restored.error) return json({ error: "Please sign in again before changing your password." }, 401);
    const changed = await auth.auth.updateUser({ password });
    if (changed.error) return json({ error: changed.error.message }, 400);
    const renewed = await staffingClient().auth.signInWithPassword({ email: user.email, password });
    if (!renewed.data.session) return json({ error: "Password changed. Please sign in again with your new password." }, 503);
    const passwordStatus = await staffingClient(renewed.data.session.access_token).rpc("staff_portal_password_reset_required");
    if (passwordStatus.error || passwordStatus.data !== false) return json({ error: "Password changed, but activation could not finish. Please sign in again." }, 503);
    const activated = await db.from("portal_profiles").update({ must_reset: false, activated_at: new Date().toISOString() }).eq("email", user.email);
    if (activated.error) return json({ error: "Password changed, but activation could not finish. Please sign in again." }, 503);
    await saveStaffingSession(renewed.data.session);
    return json({ ok: true, emailSent: await notifyActivation(user.email) });
  }
  if (user.must_reset) return json({ error: "Change your temporary password to activate your account." }, 403);
  if (action === "changePassword") {
    const password = String(body.password ?? "");
    const currentPassword = String(body.currentPassword ?? "");
    if (!validPassword(password)) return json({ error: "Use exactly 10 characters with an uppercase letter, a lowercase letter, a number, and two special characters." }, 400);
    const auth = staffingClient();
    const confirmed = await auth.auth.signInWithPassword({ email: user.email, password: currentPassword });
    if (confirmed.error || !confirmed.data.session) return json({ error: "Current password is incorrect." }, 401);
    const updated = await auth.auth.updateUser({ password });
    if (updated.error) return json({ error: updated.error.message }, 400);
    const renewed = await staffingClient().auth.signInWithPassword({ email: user.email, password });
    if (renewed.data.session) await saveStaffingSession(renewed.data.session);
    return json({ ok: true });
  }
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
      const inserted = await db.from("portal_profiles").insert({ email, role: "employee", must_reset: false });
      if (inserted.error) skipped++;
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
    const { data, error } = await db.from("portal_profiles").update({ role, role_override: true }).eq("email", email).select("id").maybeSingle();
    if (error || !data) return json({ error: "Account not found." }, 404);
    return json({ ok: true });
  }
  return json({ error: "Unknown action." }, 400);
}
