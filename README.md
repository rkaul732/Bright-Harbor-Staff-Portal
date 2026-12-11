# Bright Harbor Staff Portal

Employee resources and staff account management for Bright Harbor Staffing.

## Netlify deployment

Netlify uses `netlify.toml`: `npm run build:netlify` produces the `.next` directory required by Netlify's Next.js plugin. Node 22 is configured there. The older `npm run build` command is retained for the original ChatGPT Sites deployment.

The Netlify app authenticates against the existing Bright Harbor Staffing Supabase Auth project. Its roles and directory live in the Staff Portal Supabase project. Apply all SQL files in `supabase/migrations/` in order, then configure these environment variables under **Netlify → Project configuration → Environment variables**:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Staff Portal Supabase project URL |
| `SUPABASE_SECRET_KEY` | Staff Portal server-only key for profile and directory data |
| `STAFFING_SUPABASE_URL` | Optional override for the Bright Harbor Staffing Auth URL |
| `STAFFING_SUPABASE_PUBLISHABLE_KEY` | Optional override for its public publishable key |
| `OPENAI_API_KEY` | Server-only key for the Portal Help AI chat |
| `OPENAI_HELP_MODEL` | Optional model override; defaults to `gpt-4.1-mini` |

Do not commit the Staff Portal secret key. The Staffing URL and publishable key have browser-safe defaults in `lib/staffing-auth.ts`. Environment variable changes require a new Netlify deploy.

Add `OPENAI_API_KEY` in Netlify to enable the Help chatbot. Keep it server-only; never prefix it with `NEXT_PUBLIC_`. The chatbot provides instructions about the portal and has no tools or access to profile-changing actions. Without the key, it directs staff to Rebecca Kaul.

`rkaul@brightharbor.org` is the first Super Admin. Everyone signs in with their Bright Harbor Staffing work email and existing password. The Staff Portal does not create passwords or require a first-login password change. A password changed from the portal is changed in Bright Harbor Staffing Auth and therefore applies to other sites using that Auth project.

## Local development

Create an ignored `.env.local` with the same Supabase variables, then run `npm run build:netlify` or `npx next dev`. The generated `.next` directory is ignored by Git.
