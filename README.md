# Bright Harbor Staff Portal

Employee resources and staff account management for Bright Harbor Staffing.

## Netlify deployment

Netlify uses `netlify.toml`: `npm run build:netlify` produces the `.next` directory required by Netlify's Next.js plugin. Node 22 is configured there. The older `npm run build` command is retained for the original ChatGPT Sites deployment.

The Netlify app uses Supabase Auth and the tables defined in `supabase/migrations/20261204164658_portal_core.sql`. Configure these environment variables under **Netlify → Project configuration → Environment variables**:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public browser-safe project key |
| `SUPABASE_SECRET_KEY` | Server-only key for account and profile management |
| `ADMIN_SETUP_TOKEN` | Private one-time first Super Admin setup key |
| `RESEND_API_KEY` | Activation email delivery through Resend |
| `NOTIFICATION_FROM_EMAIL` | Verified sender address in Resend |

Do not commit secret values. Environment variable changes require a new Netlify deploy. The app displays a setup notice until the three required Supabase variables are configured. Both Resend variables are needed for the requested activation emails; without them, confirmations stay in the portal's pending queue.

The first Super Admin account is `rkaul@brightharbor.org`. After the schema is installed and environment variables are configured, use the portal's **Super Admin setup** form with the private setup key. The initial password is `Bright123!`; a new password is required at first sign in.

## Local development

Create an ignored `.env.local` with the same Supabase variables, then run `npm run build:netlify` or `npx next dev`. The generated `.next` directory is ignored by Git.
