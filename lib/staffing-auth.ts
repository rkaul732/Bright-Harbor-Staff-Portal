import { createClient, type Session, type User } from "@supabase/supabase-js";
import { cookies } from "next/headers";

const url = process.env.STAFFING_SUPABASE_URL || "https://oujsnvrmvxnwlbnusbfp.supabase.co";
const configuredKey = process.env.STAFFING_SUPABASE_PUBLISHABLE_KEY?.trim();
const key = configuredKey?.startsWith("sb_publishable_")
  ? configuredKey
  : "sb_publishable_JRD9jTKQzMTFutVzLpsraQ_aC3Gw-Pe";
const accessCookie = "bh_staff_access";
const refreshCookie = "bh_staff_refresh";

export function staffingConfigured() { return Boolean(url && key); }
export function staffingClient(accessToken?: string) {
  if (!staffingConfigured()) throw new Error("Bright Harbor Staffing sign-in is not configured.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, ...(accessToken ? { global: { headers: { Authorization: `Bearer ${accessToken}` } } } : {}) });
}
export async function saveStaffingSession(session: Session) {
  const jar = await cookies();
  const options = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/" };
  jar.set(accessCookie, session.access_token, { ...options, maxAge: session.expires_in });
  jar.set(refreshCookie, session.refresh_token, { ...options, maxAge: 7 * 24 * 60 * 60 });
}
export async function clearStaffingSession() {
  const jar = await cookies();
  jar.delete(accessCookie);
  jar.delete(refreshCookie);
}
export async function staffingUser(): Promise<{ user: User; accessToken: string; refreshToken: string } | null> {
  if (!staffingConfigured()) return null;
  const jar = await cookies();
  let accessToken = jar.get(accessCookie)?.value;
  let refreshToken = jar.get(refreshCookie)?.value;
  if (!refreshToken) return null;
  const auth = staffingClient();
  let identity = accessToken ? await auth.auth.getUser(accessToken) : null;
  if (!identity?.data.user) {
    const refreshed = await auth.auth.refreshSession({ refresh_token: refreshToken });
    if (refreshed.error || !refreshed.data.session || !refreshed.data.user) return null;
    await saveStaffingSession(refreshed.data.session);
    accessToken = refreshed.data.session.access_token;
    refreshToken = refreshed.data.session.refresh_token;
    identity = { data: { user: refreshed.data.user } } as typeof identity;
  }
  return identity?.data.user?.email && accessToken && refreshToken
    ? { user: identity.data.user, accessToken, refreshToken } : null;
}
