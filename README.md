# Bright Harbor Staff Portal

Employee resources and staff account management for Bright Harbor Staffing.

## Netlify deployment

Netlify uses `netlify.toml`: `npm run build:netlify` produces the `.next` directory required by Netlify's Next.js plugin. Node 22 is configured there. The older `npm run build` command is retained for the original ChatGPT Sites deployment.

The Netlify app authenticates against the existing Bright Harbor Staffing Supabase Auth project. Its roles and directory live in the Staff Portal Supabase project. Apply all SQL files in `supabase/migrations/` to the Portal project and the `shared_portal_password_status` migration in the Staffing repository to the Staffing project. Then configure these environment variables under **Netlify → Project configuration → Environment variables**:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Staff Portal Supabase project URL |
| `SUPABASE_SECRET_KEY` | Staff Portal server-only key for profile and directory data |
| `RESEND_API_KEY` | Server-only key for activation emails |
| `NOTIFICATION_FROM_EMAIL` | Verified sender for activation emails |
| `OPENAI_API_KEY` | Server-only key for the Portal Help AI chat |
| `OPENAI_HELP_MODEL` | Optional model override; defaults to `gpt-4.1-mini` |

Do not commit the Staff Portal secret key. The shared Staffing Auth URL and public publishable key are fixed in `lib/staffing-auth.ts`; the public key is not a service key. Environment variable changes require a new Netlify deploy.

Add `OPENAI_API_KEY` in Netlify to enable the Help chatbot. Keep it server-only; never prefix it with `NEXT_PUBLIC_`. The chatbot provides instructions about the portal and has no tools or access to profile-changing actions. Without the key, it directs staff to Rebecca Kaul.

`rkaul@brightharbor.org` is the first Super Admin. Staff who already replaced the temporary password sign in with their existing Bright Harbor Staffing password. Staff whose shared Auth password is still `Bright123!` must change it in the Portal before using other Portal features or Awards. The Portal changes the password in the shared Staffing Auth project, so the new password applies to every site using that Auth project. The first-time password must be exactly 10 characters with uppercase, lowercase, a number, and at least two special characters. Once changed, the Portal records activation and queues a confirmation email; Resend sends it when configured.

## Local development

Create an ignored `.env.local` with the same Supabase variables, then run `npm run build:netlify` or `npx next dev`. The generated `.next` directory is ignored by Git.
