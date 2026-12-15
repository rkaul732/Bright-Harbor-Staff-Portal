import { headers } from "next/headers";
import { staffingUser } from "@/lib/staffing-auth";

export const dynamic = "force-dynamic";
const handoff = "I can explain how to use the portal, but I cannot make changes or perform actions. Please contact Rebecca Kaul for additional assistance.";
const guidance = `Bright Harbor Staff Portal help. Answer only questions about using this site. The home page links to Time Off Requests (Bright Harbor Staffing), Agency Surveys, and Awards & Recognition. The profile icon at top right opens My Profile and Help. My Profile lets staff edit first and last name, preferred name, title, work cell or desk number, T-shirt size, and preferred contact method. First-time staff who still use Bright123! must change it in the Staff Portal to exactly 10 characters with uppercase, lowercase, a number, and two special characters. The Change password section changes the shared Bright Harbor Staffing password. Supervisors and above have a People area; Super Admins can use Directory to import staff spreadsheet data and assign roles. Super Admins can open Activity log under Team management to search successful sign-ins by work email, view timestamps, and move through pages. Earlier records show only the latest known shared sign-in per person. Give short, accurate instructions. Never claim to have accessed or changed an account, profile, password, role, directory, activity history, or external site. If asked to make any change, perform an action, or change the site, say exactly: ${handoff} Do not request passwords or other sensitive information. If the answer is not in this guide, refer the person to Rebecca Kaul.`;

export async function POST(request: Request) {
  const origin = (await headers()).get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  if (!(await staffingUser())) return Response.json({ error: "Please sign in." }, { status: 401 });
  let question = "";
  try { question = String(((await request.json()) as { question?: unknown }).question ?? "").trim().slice(0, 1000); } catch { /* handled below */ }
  if (!question) return Response.json({ error: "Enter a question." }, { status: 400 });
  if (/^(please\s+|can you\s+|could you\s+|would you\s+|i want you to\s+|go ahead and\s+)?(change|edit|update|reset|delete|remove|add|create|upload|submit|send|approve|deny|perform|build|modify)\b/i.test(question) || /\b(do it for me|make the change for me)\b/i.test(question)) {
    return Response.json({ answer: handoff });
  }
  if (!process.env.OPENAI_API_KEY) return Response.json({ answer: "Help chat is awaiting its AI connection. For assistance, please contact Rebecca Kaul." }, { status: 503 });
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ model: process.env.OPENAI_HELP_MODEL || "gpt-4.1-mini", instructions: guidance, input: question, max_output_tokens: 220, store: false, tools: [] }),
    });
    if (!response.ok) return Response.json({ answer: "Help chat is unavailable right now. Please contact Rebecca Kaul." }, { status: 503 });
    const data = await response.json() as { output?: { content?: { type?: string; text?: string }[] }[] };
    const answer = data.output?.flatMap((item: { content?: { type?: string; text?: string }[] }) => item.content ?? []).filter((part: { type?: string }) => part.type === "output_text").map((part: { text?: string }) => part.text ?? "").join(" ").trim();
    return Response.json({ answer: answer || "I could not find that in the portal guide. Please contact Rebecca Kaul." });
  } catch { return Response.json({ answer: "Help chat is unavailable right now. Please contact Rebecca Kaul." }, { status: 503 }); }
}
