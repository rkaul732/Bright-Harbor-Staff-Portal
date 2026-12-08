import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { cleanRecord, directoryFields, type DirectoryCategory, type DirectoryRecord } from "@/lib/directory";

export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "cache-control": "no-store" } });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
function client(key: string) { return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } }); }
function admin() { return client(process.env.SUPABASE_SECRET_KEY || ""); }
async function currentUser() {
  if (!url || !publicKey || !process.env.SUPABASE_SECRET_KEY) return null;
  const jar = await cookies();
  let access = jar.get("bh_access")?.value;
  const refresh = jar.get("bh_refresh")?.value;
  if (!refresh) return null;
  const auth = client(publicKey);
  let result = access ? await auth.auth.getUser(access) : null;
  if (!result?.data.user) {
    const next = await auth.auth.refreshSession({ refresh_token: refresh });
    if (!next.data.session || !next.data.user) return null;
    access = next.data.session.access_token;
    jar.set("bh_access", access, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: next.data.session.expires_in });
    jar.set("bh_refresh", next.data.session.refresh_token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 604800 });
    result = { data: { user: next.data.user } } as typeof result;
  }
  const id = result?.data.user?.id;
  if (!id) return null;
  const { data } = await admin().from("portal_profiles").select("email,role,must_reset").eq("id", id).single();
  return data && !data.must_reset ? data : null;
}
export async function GET() {
  const user = await currentUser();
  if (!user) return json({ error: "Sign in to view your profile." }, 401);
  const db = admin();
  const categoriesResult = await db.from("directory_categories").select("key,label").order("label");
  if (categoriesResult.error) return json({ error: "Directory is not available yet." }, 503);
  if (user.role === "super_admin") {
    const { data, error } = await db.from("staff_directory").select("data").order("work_email");
    if (error) return json({ error: "Could not load directory." }, 500);
    return json({ records: (data ?? []).map(row => row.data), categories: categoriesResult.data });
  }
  const { data } = await db.from("staff_directory").select("data").eq("work_email", user.email).maybeSingle();
  return json({ record: data?.data ?? null, categories: categoriesResult.data });
}
export async function POST(request: Request) {
  const origin = (await headers()).get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Invalid request origin." }, 403);
  const user = await currentUser();
  if (!user || user.role !== "super_admin") return json({ error: "Only Super Admins can change the directory." }, 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const db = admin();
  if (body.action === "category") {
    const label = String(body.label ?? "").trim().slice(0, 60);
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (!key || key.length < 2 || directoryFields.some(([field, name]) => field === key || name.toLowerCase().replace(/[^a-z0-9]+/g, "_") === key)) return json({ error: "Choose a unique category name." }, 400);
    const { error } = await db.from("directory_categories").insert({ key, label });
    return error ? json({ error: "That category already exists." }, 409) : json({ key, label });
  }
  if (body.action === "import") {
    if (!Array.isArray(body.records) || body.records.length < 1 || body.records.length > 500) return json({ error: "Import 1 to 500 rows at a time." }, 400);
    const { data: categories, error: categoryError } = await db.from("directory_categories").select("key,label");
    if (categoryError) return json({ error: "Could not load categories." }, 500);
    let saved = 0;
    for (const input of body.records) {
      if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "Invalid staff row." }, 400);
      let record: DirectoryRecord;
      try { record = cleanRecord(input as Record<string, unknown>, categories as DirectoryCategory[]); } catch (error) { return json({ error: error instanceof Error ? error.message : "Invalid staff row." }, 400); }
      const { data: prior } = await db.from("staff_directory").select("data").eq("work_email", record.work_email).maybeSingle();
      const merged = { ...(prior?.data ?? {}), ...record };
      const { error } = await db.from("staff_directory").upsert({ work_email: record.work_email, data: merged, updated_at: new Date().toISOString() });
      if (error) return json({ error: `Could not save ${record.work_email}.` }, 500);
      saved++;
    }
    return json({ saved });
  }
  return json({ error: "Unknown directory action." }, 400);
}
