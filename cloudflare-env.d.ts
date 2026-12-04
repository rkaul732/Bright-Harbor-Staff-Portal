declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    ADMIN_SETUP_TOKEN?: string;
    RESEND_API_KEY?: string;
    NOTIFICATION_FROM_EMAIL?: string;
  }
}
