// Layer 4: tools. Talking to things outside our own code: Web Crypto, the
// Email Service binding, better-auth and the Cloudflare API.

import { passkey } from "@better-auth/passkey";
import { APIError } from "better-auth/api";
import { betterAuth } from "better-auth";
import { admin, bearer, magicLink } from "better-auth/plugins";

import { _30003_read_settings, _30011_split_address, _30060_parse_address_list } from "./parsing";
import {
    _50002_find_domain_by_name,
    _50004_first_domain,
    _50026_upsert_verified_destination,
    _50048_owned_addresses,
    _50061_retire_addresses,
    _50092_find_user_by_email,
    _50093_update_user,
} from "./store";

// ---------------------------------------------------------------- crypto

export async function _40001_sha256_hex(text: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function _40002_sha1_hex(text: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 32 random bytes as base64url. */
export function _40003_random_token(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Equal-time comparison of two secrets (their digests always have equal length). */
export async function _40004_tokens_match(given: string, expected: string): Promise<boolean> {
    const encoder = new TextEncoder();
    const [a, b] = await Promise.all([
        crypto.subtle.digest("SHA-256", encoder.encode(given)),
        crypto.subtle.digest("SHA-256", encoder.encode(expected)),
    ]);
    return crypto.subtle.timingSafeEqual(a, b);
}

// ---------------------------------------------------------------- extensions

/** The mail-alias extension's Firefox ID (fixed in its manifest). */
export const OWN_EXTENSION_IDS = ["mail-alias@nullhxh"];

const CHROMIUM_ID = /^[a-p]{32}$/;

/** The host identity.getRedirectURL() returns for an extension ID. */
export async function _40010_redirect_host(id: string): Promise<string> {
    return CHROMIUM_ID.test(id) ? `${id}.chromiumapp.org` : `${await _40002_sha1_hex(id)}.extensions.allizom.org`;
}

/** Whether `uri` is the identity.launchWebAuthFlow redirect of one of these extensions. */
export async function _40011_is_extension_redirect(uri: string, ids: Iterable<string>): Promise<boolean> {
    let url: URL;
    try {
        url = new URL(uri);
    } catch {
        return false;
    }
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return false;
    const hosts = await Promise.all([...ids].map(_40010_redirect_host));
    return hosts.includes(url.hostname);
}

// ---------------------------------------------------------------- account mail

export type account_email = { to: string; subject: string; text: string };

/** MAIL_FROM, or "mail-alias <mail-alias@first-domain>". */
export async function _40020_sender(env: Env): Promise<{ name: string; email: string }> {
    const configured = _30003_read_settings(env).mail_from;
    if (configured) {
        const [m] = _30060_parse_address_list(configured);
        if (m) return { name: m.name || "mail-alias", email: m.address };
    }
    const domain = await _50004_first_domain(env.DB, false);
    if (!domain) throw new Error("Set MAIL_FROM or add a domain to send account emails");
    return { name: "mail-alias", email: `mail-alias@${domain.name}` };
}

export async function _40021_send_account_email(env: Env, mail: account_email): Promise<void> {
    if (!env.EMAIL) throw new Error("The EMAIL binding is required to send account emails");
    await env.EMAIL.send({ from: await _40020_sender(env), to: mail.to, subject: mail.subject, text: mail.text });
}

// ---------------------------------------------------------------- accounts (better-auth)

export const AUTH_BASE_PATH = "/api/auth";
export const VERIFY_EMAIL_PAGE = "/verify-email";
export const RESET_PASSWORD_PAGE = "/reset-password";

/** better-auth's fields mapped onto our snake_case columns. */
const SNAKE = {
    user: {
        fields: {
            emailVerified: "email_verified",
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    },
    session: {
        fields: {
            userId: "user_id",
            expiresAt: "expires_at",
            ipAddress: "ip_address",
            userAgent: "user_agent",
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    },
    account: {
        fields: {
            userId: "user_id",
            accountId: "account_id",
            providerId: "provider_id",
            accessToken: "access_token",
            refreshToken: "refresh_token",
            idToken: "id_token",
            accessTokenExpiresAt: "access_token_expires_at",
            refreshTokenExpiresAt: "refresh_token_expires_at",
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    },
    verification: {
        fields: { expiresAt: "expires_at", createdAt: "created_at", updatedAt: "updated_at" },
    },
} as const;

/**
 * The account email is a destination once verified, unless it is on one of
 * the Worker's own domains (forwarding there would loop).
 */
export async function _40030_add_account_destination(env: Env, user: { id: string; email: string }) {
    const email = user.email.toLowerCase();
    const domain = _30011_split_address(email)?.domain ?? "";
    if (await _50002_find_domain_by_name(env.DB, domain)) return;
    await _50026_upsert_verified_destination(env.DB, user.id, email);
}

/** better-auth for one request; the origin is also the passkey relying party. */
export function _40031_create_auth(env: Env, ctx: Pick<ExecutionContext, "waitUntil"> | undefined, origin: string) {
    if (!env.AUTH_SECRET) return null;
    const settings = _30003_read_settings(env);

    // Not awaited, so response times don't reveal whether an account exists.
    const send = (mail: account_email | (() => Promise<account_email | null>)) => {
        const sending = (async () => {
            const m = typeof mail === "function" ? await mail() : mail;
            if (m) await _40021_send_account_email(env, m);
        })().catch((error: unknown) => {
            console.error(`Account email failed: ${error instanceof Error ? error.message : String(error)}`);
        });
        ctx?.waitUntil(sending);
    };

    return betterAuth({
        appName: "mail-alias",
        baseURL: origin,
        basePath: AUTH_BASE_PATH,
        secret: env.AUTH_SECRET,
        database: env.DB,
        trustedOrigins: settings.trusted_origins,
        rateLimit: { enabled: true, storage: "database", modelName: "rate_limit", fields: { lastRequest: "last_request" } },
        advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
        user: {
            ...SNAKE.user,
            deleteUser: {
                enabled: true,
                // The aliases go with the account; their addresses stay reserved for it.
                beforeDelete: async (user) => {
                    await _50061_retire_addresses(env.DB, await _50048_owned_addresses(env.DB, user.id));
                },
            },
        },
        session: SNAKE.session,
        account: SNAKE.account,
        verification: SNAKE.verification,
        emailAndPassword: {
            enabled: true,
            requireEmailVerification: true,
            revokeSessionsOnPasswordReset: true,
            sendResetPassword: async ({ user, url }) =>
                send({
                    to: user.email,
                    subject: "Reset your mail-alias password",
                    text: `Someone asked to reset the password of your mail-alias account.\n\nSet a new password: ${url}\n\nIf this wasn't you, ignore this email.`,
                }),
        },
        emailVerification: {
            sendOnSignUp: true,
            sendOnSignIn: true,
            autoSignInAfterVerification: true,
            sendVerificationEmail: async ({ user, token }) =>
                send({
                    to: user.email,
                    subject: "Verify your email for mail-alias",
                    text: `Confirm your email address to finish creating your mail-alias account:\n\n${origin}${VERIFY_EMAIL_PAGE}?token=${encodeURIComponent(token)}\n\nIf you didn't sign up, ignore this email.`,
                }),
            // ADMIN_EMAILS get the admin role once the address is proven theirs.
            afterEmailVerification: async (user) => {
                if (settings.admin_emails.has(user.email.toLowerCase())) {
                    await _50093_update_user(env.DB, user.id, { role: "admin" });
                }
            },
        },
        databaseHooks: {
            user: {
                create: {
                    before: async (user) => {
                        const email = user.email.toLowerCase();
                        const is_admin = settings.admin_emails.has(email);
                        if (!settings.public_signups && !is_admin) {
                            throw new APIError("FORBIDDEN", { message: "Sign-ups are closed on this mail-alias Worker" });
                        }
                        const role = is_admin && user.emailVerified ? "admin" : "user";
                        return { data: { ...user, email, role } };
                    },
                    after: async (user) => {
                        if (user.emailVerified) await _40030_add_account_destination(env, user);
                    },
                },
                update: {
                    after: async (user) => {
                        if (user.emailVerified) await _40030_add_account_destination(env, user);
                    },
                },
            },
        },
        plugins: [
            admin({
                schema: {
                    user: { fields: { banReason: "ban_reason", banExpires: "ban_expires" } },
                    session: { fields: { impersonatedBy: "impersonated_by" } },
                },
            }),
            bearer(),
            magicLink({
                storeToken: "hashed",
                sendMagicLink: async ({ email, url }) =>
                    send(async () => {
                        // Magic links also sign up: don't mail strangers when that's refused.
                        const address = email.toLowerCase();
                        if (!settings.public_signups && !settings.admin_emails.has(address)) {
                            if (!(await _50092_find_user_by_email(env.DB, address))) return null;
                        }
                        return {
                            to: email,
                            subject: "Sign in to mail-alias",
                            text: `Sign in to your mail-alias account:\n\n${url}\n\nThe link works once and expires in 5 minutes. If you didn't ask for it, ignore this email.`,
                        };
                    }),
            }),
            passkey({
                rpID: new URL(origin).hostname,
                rpName: "mail-alias",
                origin,
                schema: {
                    passkey: {
                        fields: {
                            publicKey: "public_key",
                            userId: "user_id",
                            credentialID: "credential_id",
                            deviceType: "device_type",
                            backedUp: "backed_up",
                            createdAt: "created_at",
                        },
                    },
                },
            }),
        ],
    });
}

export type auth = NonNullable<ReturnType<typeof _40031_create_auth>>;
export type session_user = auth["$Infer"]["Session"]["user"];

// ---------------------------------------------------------------- Cloudflare API proxy

const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";
const ID = "[A-Za-z0-9-]+";

/** The only requests the panel's Email Routing mode makes. */
const CLOUDFLARE_ALLOWED: [string, RegExp][] = [
    ["GET", /^user\/tokens\/verify$/],
    ["GET", /^zones$/],
    ["GET", new RegExp(`^accounts/${ID}/email/routing/addresses$`)],
    ["GET", new RegExp(`^zones/${ID}/email/routing$`)],
    ["GET", new RegExp(`^zones/${ID}/email/routing/rules$`)],
    ["POST", new RegExp(`^zones/${ID}/email/routing/rules$`)],
    ["PUT", new RegExp(`^zones/${ID}/email/routing/rules/${ID}$`)],
    ["DELETE", new RegExp(`^zones/${ID}/email/routing/rules/${ID}$`)],
];

function _40040_cloudflare_error(status: number, message: string): Response {
    return Response.json({ success: false, errors: [{ code: status, message }], messages: [] }, { status });
}

/**
 * Passes the panel's Email Routing requests on to the Cloudflare API, which
 * browsers can't call directly (CORS). Only the token and body type go along.
 */
export async function _40041_proxy_cloudflare(request: Request, path: string): Promise<Response> {
    if (!CLOUDFLARE_ALLOWED.some(([m, p]) => m === request.method && p.test(path))) {
        return _40040_cloudflare_error(404, "Not available through the mail-alias proxy");
    }
    const headers = new Headers();
    for (const name of ["Authorization", "Content-Type"]) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
    }
    const search = new URL(request.url).search;
    try {
        const response = await fetch(`${CLOUDFLARE_API}/${path}${search}`, {
            method: request.method,
            headers,
            body: request.method === "GET" || request.method === "DELETE" ? undefined : request.body,
        });
        return new Response(response.body, {
            status: response.status,
            headers: {
                "Content-Type": response.headers.get("Content-Type") ?? "application/json",
                "Cache-Control": "no-store",
            },
        });
    } catch {
        return _40040_cloudflare_error(502, "The Cloudflare API could not be reached");
    }
}
