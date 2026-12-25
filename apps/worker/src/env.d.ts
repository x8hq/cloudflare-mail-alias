// Bindings and variables of the Worker (see wrangler.jsonc and README.md).

declare namespace Cloudflare {
    interface Env {
        DB: D1Database;
        /** Bearer token for the API with full rights. Secret. */
        ADMIN_TOKEN?: string;
        /** Signs account sessions; without it there are no accounts. Secret. */
        AUTH_SECRET?: string;
        /** Email Service binding: re-sending mail, sending from aliases, account mail. */
        EMAIL?: SendEmail;
        /** "true" lets anyone create an account. */
        AUTH_PUBLIC_SIGNUPS?: string;
        /** Comma-separated emails that get the admin role. */
        ADMIN_EMAILS?: string;
        /** Sender of account emails, e.g. "mail-alias <accounts@example.com>". */
        MAIL_FROM?: string;
        /** Comma-separated extra origins allowed to call the auth API. */
        AUTH_TRUSTED_ORIGINS?: string;
        /** Comma-separated IDs of extension builds that may sign in. */
        AUTH_EXTENSION_IDS?: string;
        MAX_ALIASES_PER_USER?: string;
        MAX_DESTINATIONS_PER_USER?: string;
        MAX_DAILY_SENDS_PER_USER?: string;
    }
}

interface Env extends Cloudflare.Env {}
