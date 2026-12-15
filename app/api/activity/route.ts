import { createClient } from "@supabase/supabase-js";
import { staffingUser } from "@/lib/staffing-auth";

export const dynamic = "force-dynamic";
const pageSize = 50;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });

export async function GET(request: Request) {
  const identity = await staffingUser();
  const email = identity?.user.email?.trim().toLowerCase();
  if (!email) return json({ error: "Please sign in." }, 401);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return json({ error: "Activity history is unavailable." }, 503);
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const account = await db.from("portal_profiles").select("role,must_reset").eq("email", email).maybeSingle();
  if (account.error) return json({ error: "Could not verify access." }, 503);
  if (account.data?.must_reset) return json({ error: "Change your temporary password first." }, 403);
  if (account.data?.role !== "super_admin") return json({ error: "Super Admin access required." }, 403);

  const params = new URL(request.url).searchParams;
  const rawPage = Number(params.get("page") ?? "0");
  if (!Number.isSafeInteger(rawPage) || rawPage < 0 || rawPage > 10000) return json({ error: "Invalid page." }, 400);
  const search = (params.get("search") ?? "").trim().toLowerCase();
  if (search.length > 100) return json({ error: "Search is too long." }, 400);

  let query = db.from("portal_sign_in_events")
    .select("id,email,signed_in_at,source", { count: "exact" })
    .order("signed_in_at", { ascending: false })
    .order("id", { ascending: false })
    .range(rawPage * pageSize, (rawPage + 1) * pageSize - 1);
  if (search) query = query.ilike("email", `%${search.replace(/[\\%_]/g, "\\$&")}%`);
  const { data, count, error } = await query;
  if (error) return json({ error: "Could not load activity history." }, 503);

  const emails = [...new Set((data ?? []).map(event => event.email))];
  const names = new Map<string, string>();
  if (emails.length) {
    const directory = await db.from("staff_directory").select("work_email,data").in("work_email", emails);
    if (!directory.error) for (const person of directory.data ?? []) {
      const fullName = [person.data?.first_name, person.data?.last_name].filter(Boolean).join(" ").trim();
      if (fullName) names.set(person.work_email, fullName);
    }
  }
  return json({
    events: (data ?? []).map(event => ({ id: event.id, email: event.email, name: names.get(event.email) ?? "", signedInAt: event.signed_in_at, source: event.source })),
    total: count ?? 0,
    page: rawPage,
    pageSize,
  });
}
