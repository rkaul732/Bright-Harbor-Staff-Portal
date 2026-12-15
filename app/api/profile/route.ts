import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { staffingClient, staffingUser } from "@/lib/staffing-auth";

export const dynamic = "force-dynamic";
const fields = ["first_name", "last_name", "preferred_name", "title", "work_phone", "tshirt_size", "preferred_contact"] as const;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });

async function context() {
  const identity = await staffingUser();
  const email = identity?.user.email?.trim().toLowerCase();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!email) return null;
  if (!url || !key) throw new Error("Profile storage is not configured.");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const account = await db.from("portal_profiles").select("must_reset").eq("email", email).maybeSingle();
  if (account.error || !account.data || account.data.must_reset) return null;
  return { email, identity, db };
}

export async function GET() {
  try {
    const ctx = await context();
    if (!ctx) return json({ error: "Please sign in." }, 401);
    const { data, error } = await ctx.db.from("staff_directory").select("data").eq("work_email", ctx.email).maybeSingle();
    if (error) return json({ error: "Could not load your profile." }, 500);
    const metadata = ctx.identity!.user.user_metadata ?? {};
    const staffing = staffingClient(ctx.identity!.accessToken);
    const [sourceResult, staffResult] = await Promise.all([
      staffing.from("profiles").select("first_name,last_name,full_name,title,phone").eq("id", ctx.identity!.user.id).maybeSingle(),
      staffing.from("users").select("full_name").eq("id", ctx.identity!.user.id).maybeSingle(),
    ]);
    const source = sourceResult.data;
    const fullName = String(source?.full_name || staffResult.data?.full_name || metadata.full_name || "").trim();
    const parts = fullName.split(/\s+/).filter(Boolean);
    const nameFromEmail = fullName.toLowerCase() === ctx.email.split("@")[0];
    const sourceProfile: Record<string, string> = {
      first_name: String(source?.first_name ?? metadata.first_name ?? (!nameFromEmail && parts.length > 1 ? parts[0] : "")),
      last_name: String(source?.last_name ?? metadata.last_name ?? (!nameFromEmail && parts.length > 1 ? parts.slice(1).join(" ") : "")),
      title: String(source?.title ?? ""),
      work_phone: String(source?.phone ?? ""),
    };
    return json({ profile: Object.fromEntries(fields.map(field => [field, String(data?.data?.[field] || sourceProfile[field] || "")])), email: ctx.email });
  } catch { return json({ error: "Profile storage is unavailable." }, 503); }
}

export async function PATCH(request: Request) {
  const origin = (await headers()).get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Invalid request origin." }, 403);
  let input: Record<string, unknown>;
  try { input = await request.json(); } catch { return json({ error: "Invalid profile data." }, 400); }
  if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "Invalid profile data." }, 400);
  if (Object.keys(input).some(key => !fields.includes(key as typeof fields[number]))) return json({ error: "This field cannot be edited here." }, 400);
  if (input.preferred_contact !== undefined && !["", "email", "phone"].includes(String(input.preferred_contact))) return json({ error: "Choose email or phone." }, 400);
  const update: Record<string, string> = {};
  for (const field of fields) {
    if (input[field] === undefined) continue;
    if (typeof input[field] !== "string") return json({ error: "Profile fields must be text." }, 400);
    update[field] = input[field].trim().slice(0, field === "work_phone" ? 40 : 100);
  }
  try {
    const ctx = await context();
    if (!ctx) return json({ error: "Please sign in." }, 401);
    const { data: prior, error: readError } = await ctx.db.from("staff_directory").select("data").eq("work_email", ctx.email).maybeSingle();
    if (readError) return json({ error: "Could not load your profile." }, 500);
    const data = { ...(prior?.data ?? {}), ...update, work_email: ctx.email };
    const { error } = await ctx.db.from("staff_directory").upsert({ work_email: ctx.email, data, updated_at: new Date().toISOString() });
    return error ? json({ error: "Could not save your profile." }, 500) : json({ profile: Object.fromEntries(fields.map(field => [field, String(data[field] ?? "")])) });
  } catch { return json({ error: "Profile storage is unavailable." }, 503); }
}
