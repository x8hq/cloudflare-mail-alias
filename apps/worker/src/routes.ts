// Layer 1: routes. The HTTP API (Hono). Callers send the ADMIN_TOKEN or an
// account session token as a bearer token. The panel and the extension are
// the clients; /api/addy and /api/simplelogin serve password managers.

import { type Context, Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";

import { VERSION } from "./version";
import {
    ALIAS_FORMATS,
    DOMAIN_PATTERN,
    PREFIX_FORMATS,
    _30003_read_settings,
    _30011_split_address,
    _30023_hostname_in,
    _30110_seconds,
    type key_format,
} from "./parsing";
import {
    RESEND_INTERVAL_S,
    _20001_not_found,
    _20002_is_admin,
    _20003_owner_of,
    _20004_require_admin,
    _20005_limits_for,
    _20010_create_alias,
    _20011_create_for_key,
    _20013_new_api_key,
    _20020_check_verification_mails,
    _20021_send_destination_verification,
    _20022_verify_destination,
    api_exception,
    type caller,
} from "./jobs";
import {
    _50001_list_domains,
    _50002_find_domain_by_name,
    _50003_find_domain,
    _50005_insert_domain,
    _50006_set_domain_shared,
    _50007_delete_domain,
    _50008_domain_has_aliases,
    _50020_list_destinations,
    _50021_find_destination_by_email,
    _50022_find_destination,
    _50023_any_destination_on_domain,
    _50024_count_destinations,
    _50025_insert_destination,
    _50029_destination_in_use,
    _50030_delete_destination,
    _50040_list_aliases,
    _50041_find_alias,
    _50046_update_alias,
    _50047_delete_alias,
    _50061_retire_addresses,
    _50090_list_users,
    _50091_find_user,
    _50093_update_user,
    _50094_delete_sessions,
    _50095_delete_session_token,
    _50100_list_api_keys,
    _50101_find_api_key,
    _50102_find_api_key_by_hash,
    _50103_insert_api_key,
    _50104_delete_api_key,
    type alias_full,
    type api_key_row,
    type destination_row,
    type domain_row,
    type user_row,
} from "./store";
import {
    AUTH_BASE_PATH,
    OWN_EXTENSION_IDS,
    _40001_sha256_hex,
    _40004_tokens_match,
    _40011_is_extension_redirect,
    _40031_create_auth,
    _40041_proxy_cloudflare,
    type auth,
    type session_user,
} from "./tools";
import { API_VERSION, type api_error, type api_info } from "./types";
import type * as api from "./types";

type principal =
    | { kind: "token" }
    | { kind: "user"; user: session_user; session: { token: string; createdAt: Date }; auth: auth };

type app_env = { Bindings: Env; Variables: { principal: principal } };

// ---------------------------------------------------------------- output shapes

export function _10001_to_domain(d: domain_row): api.domain {
    return { id: d.id, name: d.name, shared: !!d.shared, created_at: d.created_at };
}

export function _10002_to_destination(d: destination_row): api.destination {
    return { id: d.id, email: d.email, verified: d.verified_at !== null, created_at: d.created_at };
}

export function _10003_to_alias(a: alias_full): api.alias {
    return {
        id: a.id,
        address: a.address,
        domain_id: a.domain_id,
        destination: a.destination_email,
        description: a.description,
        enabled: !!a.enabled,
        created_at: a.created_at,
        forwarded_count: a.forwarded_count,
        blocked_count: a.blocked_count,
        sent_count: a.sent_count,
        last_email_at: a.last_email_at,
    };
}

export function _10004_to_api_key(k: api_key_row): api.api_key {
    return {
        id: k.id,
        name: k.name,
        start: k.start,
        destination: k.destination_email,
        domain: k.domain_name,
        format: JSON.parse(k.format) as key_format,
        created_at: k.created_at,
        last_used_at: k.last_used_at,
    };
}

export function _10005_to_user(u: user_row): api.user {
    return {
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role === "admin" ? "admin" : "user",
        email_verified: !!u.email_verified,
        banned: !!u.banned,
        created_at: _30110_seconds(new Date(u.created_at)),
    };
}

// ---------------------------------------------------------------- input checks

const email_schema = z.string().trim().toLowerCase().pipe(z.email({ message: "Must be an email address" }));
const domain_schema = z.string().trim().toLowerCase().regex(DOMAIN_PATTERN, "Must be a domain name like example.com");
const description_schema = z.string().max(500);

const key_format_schema = z
    .object({
        format: z.enum(ALIAS_FORMATS).exclude(["custom"]),
        character_count: z.number().int().min(3).max(25).optional(),
        word_count: z.number().int().min(1).max(5).optional(),
        separator: z.string().regex(/^[._-]?$/, "Use ., _, - or nothing").optional(),
        prefix_format: z.enum(PREFIX_FORMATS).exclude(["custom"]).optional(),
    })
    .refine((f) => f.format !== "domain" || (f.prefix_format ?? "none") !== "none", {
        path: ["prefix_format"],
        message: "The website domain format needs a domain prefix",
    });

/** Reads and checks a JSON body, answering 400 with the first problem. */
export async function _10010_read_json<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
    let value: unknown;
    try {
        value = await c.req.json();
    } catch {
        throw new api_exception(400, "invalid_request", "The body must be JSON");
    }
    const result = schema.safeParse(value);
    if (!result.success) {
        const issue = result.error.issues[0];
        const field = issue?.path.join(".");
        throw new api_exception(400, "invalid_request", field ? `${field}: ${issue?.message}` : (issue?.message ?? "Invalid request"));
    }
    return result.data;
}

export function _10011_origin_of(c: Context): string {
    return new URL(c.req.url).origin;
}

export function _10012_caller_of(p: principal): caller {
    return p.kind === "token" ? p : { kind: "user", user: p.user };
}

/** A verified destination of the caller, by email. */
export async function _10013_find_verified_destination(env: Env, c: caller, email: string) {
    const d = await _50021_find_destination_by_email(env.DB, _20003_owner_of(c), email);
    if (!d) throw new api_exception(400, "unknown_destination", `Unknown destination ${email}`);
    if (d.verified_at === null) {
        throw new api_exception(400, "unverified_destination", `Confirm ${email} with the link we mailed to it first`);
    }
    return d;
}

/** Refuses a redirect that is not one of the extension's own. */
export async function _10014_check_redirect(env: Env, redirect_uri: string): Promise<void> {
    const ids = [...OWN_EXTENSION_IDS, ..._30003_read_settings(env).extension_ids];
    if (!(await _40011_is_extension_redirect(redirect_uri, ids))) {
        throw new api_exception(400, "unknown_app", "This app may not use accounts of this Worker");
    }
}

// ---------------------------------------------------------------- /api/v1

const v1 = new Hono<app_env>();

v1.use(async (c, next) => {
    const header = c.req.header("Authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const auth = _40031_create_auth(c.env, c.executionCtx, _10011_origin_of(c));
    if (!c.env.ADMIN_TOKEN && !auth) {
        throw new api_exception(503, "not_configured", "Set the ADMIN_TOKEN or AUTH_SECRET secret to use the API");
    }
    let p: principal | null = null;
    if (token && c.env.ADMIN_TOKEN && (await _40004_tokens_match(token, c.env.ADMIN_TOKEN))) {
        p = { kind: "token" };
    } else if (auth && token) {
        // Bearer tokens only: cookies are never accepted here.
        const session = await auth.api.getSession({ headers: new Headers({ Authorization: header }) });
        if (session?.user.banned) throw new api_exception(403, "banned", "This account is suspended");
        if (session) p = { kind: "user", user: session.user, session: session.session, auth };
    }
    if (!p) throw new api_exception(401, "unauthorized", "Invalid or missing API token");
    c.set("principal", p);
    await next();
});

v1.get("/me", (c) => {
    const p = c.var.principal;
    const who = _10012_caller_of(p);
    return c.json<api.me>({
        role: _20002_is_admin(who) ? "admin" : "user",
        user: p.kind === "user" ? { id: p.user.id, email: p.user.email, name: p.user.name } : null,
        limits: _20005_limits_for(c.env, who),
    });
});

// Sessions: the panel hands the extension a session of its own.

v1.post("/sessions", async (c) => {
    const p = c.var.principal;
    if (p.kind !== "user") throw new api_exception(400, "not_an_account", "Only accounts can authorize apps");
    const { redirect_uri } = await _10010_read_json(c, z.object({ redirect_uri: z.string() }));
    await _10014_check_redirect(c.env, redirect_uri);
    const context = await p.auth.$context;
    // As old as the session it comes from, so it is never fresher.
    const session = await context.internalAdapter.createSession(
        p.user.id,
        false,
        { userAgent: "mail-alias extension", createdAt: p.session.createdAt },
        true,
    );
    return c.json<api.new_session>({ token: session.token }, 201);
});

/** The panel asks this before it offers Allow or Deny: both go to the redirect. */
v1.post("/sessions/check", async (c) => {
    const { redirect_uri } = await _10010_read_json(c, z.object({ redirect_uri: z.string() }));
    await _10014_check_redirect(c.env, redirect_uri);
    return c.body(null, 204);
});

v1.delete("/session", async (c) => {
    const p = c.var.principal;
    if (p.kind === "user") await _50095_delete_session_token(c.env.DB, p.session.token);
    return c.body(null, 204);
});

// Domains: admins manage them; accounts see the shared ones.

v1.get("/domains", async (c) => {
    const rows = await _50001_list_domains(c.env.DB, !_20002_is_admin(_10012_caller_of(c.var.principal)));
    return c.json<api.domain[]>(rows.map(_10001_to_domain));
});

v1.post("/domains", async (c) => {
    _20004_require_admin(_10012_caller_of(c.var.principal));
    const { name, shared } = await _10010_read_json(c, z.object({ name: domain_schema, shared: z.boolean().optional() }));
    if (await _50002_find_domain_by_name(c.env.DB, name)) {
        throw new api_exception(409, "already_exists", `Domain ${name} already exists`);
    }
    if (await _50023_any_destination_on_domain(c.env.DB, name)) {
        throw new api_exception(400, "mail_loop", `A destination already uses ${name}`);
    }
    return c.json<api.domain>(_10001_to_domain(await _50005_insert_domain(c.env.DB, name, shared ?? false)), 201);
});

v1.patch("/domains/:id", async (c) => {
    _20004_require_admin(_10012_caller_of(c.var.principal));
    const id = c.req.param("id");
    const { shared } = await _10010_read_json(c, z.object({ shared: z.boolean().optional() }));
    if (shared !== undefined) await _50006_set_domain_shared(c.env.DB, id, shared);
    const domain = await _50003_find_domain(c.env.DB, id);
    if (!domain) throw _20001_not_found("Domain");
    return c.json<api.domain>(_10001_to_domain(domain));
});

v1.delete("/domains/:id", async (c) => {
    _20004_require_admin(_10012_caller_of(c.var.principal));
    const id = c.req.param("id");
    if (!(await _50003_find_domain(c.env.DB, id))) throw _20001_not_found("Domain");
    if (await _50008_domain_has_aliases(c.env.DB, id)) {
        throw new api_exception(409, "in_use", "Delete the domain's aliases first");
    }
    await _50007_delete_domain(c.env.DB, id);
    return c.body(null, 204);
});

// Destinations

v1.get("/destinations", async (c) => {
    const rows = await _50020_list_destinations(c.env.DB, _20003_owner_of(_10012_caller_of(c.var.principal)));
    return c.json<api.destination[]>(rows.map(_10002_to_destination));
});

v1.post("/destinations", async (c) => {
    const p = c.var.principal;
    const who = _10012_caller_of(p);
    const owner = _20003_owner_of(who);
    const { email } = await _10010_read_json(c, z.object({ email: email_schema }));
    if (await _50021_find_destination_by_email(c.env.DB, owner, email)) {
        throw new api_exception(409, "already_exists", `Destination ${email} already exists`);
    }
    if (await _50002_find_domain_by_name(c.env.DB, _30011_split_address(email)?.domain ?? "")) {
        throw new api_exception(400, "mail_loop", "Destinations cannot use this Worker's domains");
    }
    const limits = _20005_limits_for(c.env, who);
    if (limits && (await _50024_count_destinations(c.env.DB, owner)) >= limits.destinations) {
        throw new api_exception(403, "limit_reached", `Accounts can have up to ${limits.destinations} destinations`);
    }
    // The token's destinations are trusted; an account's own verified email needs no second check.
    const pre_verified =
        p.kind === "token" || (p.user.emailVerified && p.user.email.toLowerCase() === email);
    if (!pre_verified) await _20020_check_verification_mails(c.env, who, email);
    const destination = await _50025_insert_destination(c.env.DB, owner, email, pre_verified);
    if (!pre_verified) await _20021_send_destination_verification(c.env, who, destination, _10011_origin_of(c));
    return c.json<api.destination>(_10002_to_destination(destination), 201);
});

v1.post("/destinations/:id/verify", async (c) => {
    const who = _10012_caller_of(c.var.principal);
    const d = await _50022_find_destination(c.env.DB, _20003_owner_of(who), c.req.param("id"));
    if (!d) throw _20001_not_found("Destination");
    if (d.verified_at !== null) throw new api_exception(409, "already_verified", "This destination is already verified");
    if (_30110_seconds(Date.now()) - (d.verification_sent_at ?? 0) < RESEND_INTERVAL_S) {
        throw new api_exception(429, "too_soon", "Wait a minute before requesting another email");
    }
    await _20020_check_verification_mails(c.env, who, d.email);
    await _20021_send_destination_verification(c.env, who, d, _10011_origin_of(c));
    return c.body(null, 204);
});

v1.delete("/destinations/:id", async (c) => {
    const owner = _20003_owner_of(_10012_caller_of(c.var.principal));
    const id = c.req.param("id");
    if (!(await _50022_find_destination(c.env.DB, owner, id))) throw _20001_not_found("Destination");
    const used = await _50029_destination_in_use(c.env.DB, id);
    if (used === "aliases") throw new api_exception(409, "in_use", "Aliases still forward to this destination");
    if (used === "api_keys") throw new api_exception(409, "in_use", "API keys still create aliases for this destination");
    await _50030_delete_destination(c.env.DB, id);
    return c.body(null, 204);
});

// Aliases

v1.get("/aliases", async (c) => {
    const owner = _20003_owner_of(_10012_caller_of(c.var.principal));
    const rows = await _50040_list_aliases(c.env.DB, owner, c.req.query("domain_id") || undefined);
    return c.json<api.alias[]>(rows.map(_10003_to_alias));
});

v1.post("/aliases", async (c) => {
    const who = _10012_caller_of(c.var.principal);
    const body = await _10010_read_json(
        c,
        z.object({
            address: z.string().trim().toLowerCase(),
            destination: email_schema,
            description: description_schema.optional(),
            enabled: z.boolean().optional(),
        }),
    );
    const destination = await _10013_find_verified_destination(c.env, who, body.destination);
    return c.json<api.alias>(_10003_to_alias(await _20010_create_alias(c.env, who, { ...body, destination })), 201);
});

v1.patch("/aliases/:id", async (c) => {
    const who = _10012_caller_of(c.var.principal);
    const owner = _20003_owner_of(who);
    const id = c.req.param("id");
    const body = await _10010_read_json(
        c,
        z.object({
            destination: email_schema.optional(),
            description: description_schema.optional(),
            enabled: z.boolean().optional(),
        }),
    );
    if (!(await _50041_find_alias(c.env.DB, owner, id))) throw _20001_not_found("Alias");
    const destination = body.destination !== undefined ? await _10013_find_verified_destination(c.env, who, body.destination) : null;
    await _50046_update_alias(c.env.DB, id, {
        destination_id: destination?.id,
        description: body.description,
        enabled: body.enabled,
    });
    return c.json<api.alias>(_10003_to_alias((await _50041_find_alias(c.env.DB, owner, id))!));
});

v1.delete("/aliases/:id", async (c) => {
    const owner = _20003_owner_of(_10012_caller_of(c.var.principal));
    const deleted = await _50047_delete_alias(c.env.DB, owner, c.req.param("id"));
    if (!deleted) throw _20001_not_found("Alias");
    await _50061_retire_addresses(c.env.DB, [deleted]);
    return c.body(null, 204);
});

// Accounts (admins only)

v1.get("/users", async (c) => {
    _20004_require_admin(_10012_caller_of(c.var.principal));
    return c.json<api.user[]>((await _50090_list_users(c.env.DB)).map(_10005_to_user));
});

v1.patch("/users/:id", async (c) => {
    const p = c.var.principal;
    _20004_require_admin(_10012_caller_of(p));
    const id = c.req.param("id");
    const body = await _10010_read_json(
        c,
        z.object({ role: z.enum(["admin", "user"]).optional(), banned: z.boolean().optional() }),
    );
    if (p.kind === "user" && p.user.id === id) {
        throw new api_exception(400, "self", "You cannot change your own role or ban yourself");
    }
    await _50093_update_user(c.env.DB, id, body);
    if (body.banned) await _50094_delete_sessions(c.env.DB, id);
    const user = await _50091_find_user(c.env.DB, id);
    if (!user) throw _20001_not_found("User");
    return c.json<api.user>(_10005_to_user(user));
});

// API keys for password managers. Managed with the token or a session, never with a key.

export const MAX_API_KEYS = 20;

v1.get("/api-keys", async (c) => {
    const rows = await _50100_list_api_keys(c.env.DB, _20003_owner_of(_10012_caller_of(c.var.principal)));
    return c.json<api.api_key[]>(rows.map(_10004_to_api_key));
});

v1.post("/api-keys", async (c) => {
    const who = _10012_caller_of(c.var.principal);
    const owner = _20003_owner_of(who);
    const body = await _10010_read_json(
        c,
        z.object({
            name: z.string().trim().min(1).max(100),
            destination: email_schema,
            domain: domain_schema.nullable(),
            format: key_format_schema,
        }),
    );
    const limit_reached = () => new api_exception(403, "limit_reached", `Up to ${MAX_API_KEYS} API keys`);
    if ((await _50100_list_api_keys(c.env.DB, owner)).length >= MAX_API_KEYS) throw limit_reached();
    const destination = await _10013_find_verified_destination(c.env, who, body.destination);
    let domain: domain_row | null = null;
    if (body.domain) {
        domain = await _50002_find_domain_by_name(c.env.DB, body.domain);
        if (!domain || (!domain.shared && !_20002_is_admin(who))) {
            throw new api_exception(400, "unknown_domain", `Domain ${body.domain} is not available`);
        }
    }
    const { key, key_hash, start } = await _20013_new_api_key();
    const id = crypto.randomUUID();
    const ok = await _50103_insert_api_key(
        c.env.DB,
        { id, owner, name: body.name, key_hash, start, destination_id: destination.id, domain_id: domain?.id ?? null, format: body.format },
        MAX_API_KEYS,
    );
    if (!ok) throw limit_reached();
    return c.json<api.new_api_key>({ api_key: _10004_to_api_key((await _50101_find_api_key(c.env.DB, id))!), key }, 201);
});

v1.delete("/api-keys/:id", async (c) => {
    const owner = _20003_owner_of(_10012_caller_of(c.var.principal));
    if (!(await _50104_delete_api_key(c.env.DB, owner, c.req.param("id")))) throw _20001_not_found("API key");
    return c.body(null, 204);
});

// ---------------------------------------------------------------- password managers

const KEY_PREFIX = "ma_";

/** The key's row; 401 for unknown keys, 403 for suspended accounts. */
export async function _10020_authenticate_key(env: Env, key: string): Promise<api_key_row> {
    const unauthorized = new api_exception(401, "unauthorized", "Invalid API key");
    if (!key.startsWith(KEY_PREFIX)) throw unauthorized;
    const row = await _50102_find_api_key_by_hash(env.DB, await _40001_sha256_hex(key));
    if (!row) throw unauthorized;
    if (row.user_banned) throw new api_exception(403, "banned", "This account is suspended");
    return row;
}

export async function _10021_body_of(c: Context): Promise<Record<string, unknown>> {
    try {
        const parsed: unknown = await c.req.json();
        return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
        return {};
    }
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Errors as the service's own clients read them (Bitwarden: `error` or `message`). */
export function _10022_with_errors(app: Hono<{ Bindings: Env }>, field: "error" | "message") {
    app.onError((error, c) => {
        if (error instanceof api_exception) return c.json({ [field]: error.message }, error.status);
        console.error(error);
        return c.json({ [field]: "Internal error" }, 500);
    });
    app.notFound((c) => c.json({ [field]: "Not found" }, 404));
    return app;
}

/** addy.io: POST /api/v1/aliases with { domain, description }. */
const addy = _10022_with_errors(new Hono<{ Bindings: Env }>(), "message");

addy.post("/api/v1/aliases", async (c) => {
    const header = c.req.header("Authorization") ?? "";
    const key = await _10020_authenticate_key(c.env, header.startsWith("Bearer ") ? header.slice(7).trim() : "");
    const { domain, description } = await _10021_body_of(c);
    const alias = await _20011_create_for_key(c.env, key, {
        domain: text(domain),
        description: text(description),
        hostname: _30023_hostname_in(text(description)),
    });
    const [local_part, alias_domain] = alias.address.split("@");
    const created = new Date(alias.created_at * 1000).toISOString();
    return c.json(
        {
            data: {
                id: alias.id,
                email: alias.address,
                local_part,
                domain: alias_domain,
                description: alias.description,
                active: !!alias.enabled,
                created_at: created,
                updated_at: created,
            },
        },
        201,
    );
});

/** SimpleLogin: POST /api/alias/random/new?hostname= with { note }. */
const simplelogin = _10022_with_errors(new Hono<{ Bindings: Env }>(), "error");

simplelogin.post("/api/alias/random/new", async (c) => {
    const key = await _10020_authenticate_key(c.env, (c.req.header("Authentication") ?? "").trim());
    const { note } = await _10021_body_of(c);
    const hostname = c.req.query("hostname");
    const alias = await _20011_create_for_key(c.env, key, {
        description: text(note),
        hostname: hostname ? _30023_hostname_in(hostname) : _30023_hostname_in(text(note)),
    });
    return c.json(
        {
            id: alias.id,
            alias: alias.address,
            email: alias.address,
            note: alias.description,
            enabled: !!alias.enabled,
            creation_timestamp: alias.created_at,
        },
        201,
    );
});

// ---------------------------------------------------------------- the app

export const app = new Hono<{ Bindings: Env }>();

// Bearer tokens, no cookies: any origin may call the API, only with a token.
app.use(
    "/api/*",
    cors({
        origin: "*",
        allowHeaders: ["Authorization", "Authentication", "Content-Type", "Accept"],
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
        exposeHeaders: ["set-auth-token"],
        maxAge: 86400,
    }),
);

app.get("/api/info", (c) =>
    c.json<api_info>({
        name: "mail-alias",
        version: VERSION,
        api_version: API_VERSION,
        accounts: {
            enabled: !!c.env.AUTH_SECRET,
            public_signups: !!c.env.AUTH_SECRET && _30003_read_settings(c.env).public_signups,
        },
    }),
);

app.on(["GET", "POST"], `${AUTH_BASE_PATH}/*`, (c) => {
    // The admin plugin's own endpoints (impersonation, setting passwords) stay closed.
    if (c.req.path.startsWith(`${AUTH_BASE_PATH}/admin/`)) throw _20001_not_found("Endpoint");
    const auth = _40031_create_auth(c.env, c.executionCtx, _10011_origin_of(c));
    if (!auth) throw new api_exception(503, "not_configured", "Set the AUTH_SECRET secret for accounts");
    return auth.handler(c.req.raw);
});

app.post("/api/verify-destination", async (c) => {
    const { token } = await _10010_read_json(c, z.object({ token: z.string() }));
    if (!(await _20022_verify_destination(c.env, token))) {
        throw new api_exception(400, "invalid_token", "This link is invalid or has expired. Request a new one in the panel.");
    }
    return c.json({ verified: true });
});

/** Email Routing mode of the panel: the Cloudflare API, which browsers can't call directly. */
app.on(["GET", "POST", "PUT", "DELETE"], "/api/cloudflare/*", (c) =>
    _40041_proxy_cloudflare(c.req.raw, c.req.path.replace(/^\/api\/cloudflare\//, "")),
);

app.route("/api/v1", v1);
app.route("/api/addy", addy);
app.route("/api/simplelogin", simplelogin);

app.notFound((c) => c.json<api_error>({ error: { code: "not_found", message: "Not found" } }, 404));

app.onError((error, c) => {
    if (error instanceof api_exception) {
        return c.json<api_error>({ error: { code: error.code, message: error.message } }, error.status);
    }
    console.error(error);
    return c.json<api_error>({ error: { code: "internal_error", message: "Internal error" } }, 500);
});
