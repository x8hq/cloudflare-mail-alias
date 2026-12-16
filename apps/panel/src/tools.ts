// Layer 4: tools. Talking to the outside: the mail-alias Worker API, the
// Cloudflare API (Email Routing mode), better-auth, addy.io and SimpleLogin.

import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";
import { magicLinkClient } from "better-auth/client/plugins";

import type * as api from "../../worker/src/types";
import { _35001_normalize_worker_url } from "./parsing";

// ---------------------------------------------------------------- the shapes the UI uses

export type zone = { id: string; name: string; shared?: boolean };
export type alias_domain = { domain: string; zone_id: string };
export type zone_status = { ready: boolean; setup_url?: string };
export type destination = { id: string; email: string; verified: boolean };
export type alias_stats = { forwarded: number; blocked: number; sent: number; last_email_at: number | null };
export type alias = {
    id: string;
    zone_id: string;
    address: string;
    destination: string;
    description: string;
    enabled: boolean;
    /** Email Routing: a rule not made with mail-alias. */
    external: boolean;
    /** Sort key, higher is newer. */
    order: number;
    stats?: alias_stats;
};
export type new_alias = {
    zone_id: string;
    address: string;
    destination: string;
    description: string;
    enabled?: boolean;
    order?: number;
};
export type alias_changes = Partial<Pick<alias, "destination" | "description" | "enabled">>;

/** Domains, inboxes, accounts and keys the Worker stores itself. */
export type management = {
    add_domain(name: string, shared: boolean): Promise<zone>;
    remove_domain(id: string): Promise<void>;
    set_domain_shared(id: string, shared: boolean): Promise<void>;
    add_destination(email: string): Promise<destination>;
    remove_destination(id: string): Promise<void>;
    resend_confirmation(id: string): Promise<void>;
    me(): Promise<api.me>;
    list_users(): Promise<api.user[]>;
    update_user(id: string, changes: api.update_user): Promise<api.user>;
    list_api_keys(): Promise<api.api_key[]>;
    create_api_key(key: api.create_api_key): Promise<api.new_api_key>;
    delete_api_key(id: string): Promise<void>;
    sign_out(): Promise<void>;
};

export type backend = {
    kind: "worker" | "cloudflare";
    management?: management;
    list_zones(): Promise<zone[]>;
    list_domains(): Promise<alias_domain[]>;
    zone_status(zone_id: string): Promise<zone_status | null>;
    list_destinations(): Promise<destination[]>;
    /** zone_id null: every zone (Worker only). */
    list_aliases(zone_id: string | null): Promise<alias[]>;
    create_alias(a: new_alias): Promise<alias>;
    update_alias(a: alias, changes: alias_changes): Promise<alias>;
    delete_alias(a: alias): Promise<void>;
};

// ---------------------------------------------------------------- HTTP

/** fetch with a JSON body; throws the API's own error message on failure. */
export async function _40001_http<T>(
    url: string,
    init: { method?: string; headers?: Record<string, string>; json?: unknown } = {},
): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json", ...init.headers };
    if (init.json !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(url, {
        method: init.method ?? "GET",
        headers,
        body: init.json === undefined ? undefined : JSON.stringify(init.json),
    });
    const text = await response.text();
    let data: unknown = null;
    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = text;
    }
    if (!response.ok) {
        const d = data as { error?: { message?: string } | string; message?: string; errors?: { message: string }[] } | null;
        const message =
            (typeof d?.error === "object" ? d.error?.message : d?.error) ??
            d?.errors?.[0]?.message ??
            d?.message ??
            `${response.status} ${response.statusText}`;
        throw new Error(message);
    }
    return data as T;
}

// ---------------------------------------------------------------- Worker backend

const SUPPORTED_API_VERSION = 1;

export function _40010_worker_backend(url: string, token: string): backend {
    const base = `${_35001_normalize_worker_url(url)}/api/v1`;
    const call = <T>(path: string, method = "GET", json?: unknown) =>
        _40001_http<T>(`${base}/${path}`, { method, json, headers: { Authorization: `Bearer ${token}` } });
    const id = encodeURIComponent;
    const to_alias = (a: api.alias): alias => ({
        id: a.id,
        zone_id: a.domain_id,
        address: a.address,
        destination: a.destination,
        description: a.description,
        enabled: a.enabled,
        external: false,
        order: a.created_at,
        stats: { forwarded: a.forwarded_count, blocked: a.blocked_count, sent: a.sent_count, last_email_at: a.last_email_at },
    });
    const to_zone = (d: api.domain): zone => ({ id: d.id, name: d.name, shared: d.shared });
    return {
        kind: "worker",
        list_zones: async () => (await call<api.domain[]>("domains")).map(to_zone),
        list_domains: async () => (await call<api.domain[]>("domains")).map((d) => ({ domain: d.name, zone_id: d.id })),
        zone_status: async () => null,
        list_destinations: async () => await call<api.destination[]>("destinations"),
        list_aliases: async (zone_id) =>
            (await call<api.alias[]>(zone_id ? `aliases?domain_id=${id(zone_id)}` : "aliases")).map(to_alias),
        create_alias: async (a) =>
            to_alias(
                await call<api.alias>("aliases", "POST", {
                    address: a.address,
                    destination: a.destination,
                    description: a.description,
                    enabled: a.enabled ?? true,
                }),
            ),
        update_alias: async (a, changes) => to_alias(await call<api.alias>(`aliases/${id(a.id)}`, "PATCH", changes)),
        delete_alias: async (a) => void (await call(`aliases/${id(a.id)}`, "DELETE")),
        management: {
            add_domain: async (name, shared) => to_zone(await call<api.domain>("domains", "POST", { name, shared })),
            remove_domain: async (zone_id) => void (await call(`domains/${id(zone_id)}`, "DELETE")),
            set_domain_shared: async (zone_id, shared) => void (await call(`domains/${id(zone_id)}`, "PATCH", { shared })),
            add_destination: async (email) => await call<api.destination>("destinations", "POST", { email }),
            remove_destination: async (d) => void (await call(`destinations/${id(d)}`, "DELETE")),
            resend_confirmation: async (d) => void (await call(`destinations/${id(d)}/verify`, "POST")),
            me: () => call<api.me>("me"),
            list_users: () => call<api.user[]>("users"),
            update_user: (u, changes) => call<api.user>(`users/${id(u)}`, "PATCH", changes),
            list_api_keys: () => call<api.api_key[]>("api-keys"),
            create_api_key: (k) => call<api.new_api_key>("api-keys", "POST", k),
            delete_api_key: async (k) => void (await call(`api-keys/${id(k)}`, "DELETE")),
            sign_out: async () => void (await call("session", "DELETE")),
        },
    };
}

/** Checks that the URL is a compatible mail-alias Worker; returns its info. */
export async function _40011_worker_info(url: string): Promise<api.api_info> {
    const info = await _40001_http<Partial<api.api_info>>(`${_35001_normalize_worker_url(url)}/api/info`);
    if (info.name !== "mail-alias") throw new Error("This URL is not a mail-alias Worker");
    if (info.api_version !== SUPPORTED_API_VERSION) {
        throw new Error(`Unsupported Worker API version ${info.api_version}; update the panel or the Worker`);
    }
    return info as api.api_info;
}

/** Checks a token against the Worker; returns an error message or null. */
export async function _40012_verify_worker(url: string, token: string): Promise<string | null> {
    try {
        await _40011_worker_info(url);
        await _40010_worker_backend(url, token).management!.me();
        return null;
    } catch (error) {
        return error instanceof Error ? error.message : String(error);
    }
}

// ---------------------------------------------------------------- Cloudflare Email Routing backend

/** Rule names of aliases made here start with this. */
export const RULE_PREFIX = "mail-alias:";
export const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";

type cf_response<T> = {
    success: boolean;
    errors: { message: string }[];
    result: T;
    result_info?: { page: number; per_page: number; total_count: number };
};
type cf_rule = {
    tag: string;
    name: string;
    enabled: boolean;
    priority: number;
    matchers: { type: string; field?: string; value?: string }[];
    actions: { type: string; value: string[] }[];
};
type cf_zone = { id: string; name: string; account: { id: string } };
type cf_routing = { id: string; name: string; enabled: boolean; status: string; subdomains?: { name: string }[] };

/**
 * Aliases as Email Routing rules: one literal "to" matcher with one forward
 * action each. `api_base` is the Worker's proxy on the web, the API itself in
 * the extension.
 */
export function _40020_cloudflare_backend(token: string, api_base = CLOUDFLARE_API): backend {
    const call = async <T>(path: string, method = "GET", json?: unknown) => {
        const r = await _40001_http<cf_response<T>>(`${api_base}/${path}`, {
            method,
            json,
            headers: { Authorization: `Bearer ${token}` },
        });
        if (!r.success) throw new Error(r.errors[0]?.message ?? "Unknown Cloudflare API error");
        return r;
    };
    const all = async <T>(path: string) => {
        const items: T[] = [];
        for (let page = 1; ; page += 1) {
            const r = await call<T[]>(`${path}${path.includes("?") ? "&" : "?"}page=${page}&per_page=50`);
            items.push(...r.result);
            const info = r.result_info;
            if (!info || page >= Math.ceil(info.total_count / info.per_page)) return items;
        }
    };
    let first_zone: Promise<cf_zone | undefined> | null = null;
    const account_id = async () => {
        first_zone ??= call<cf_zone[]>("zones?page=1&per_page=1").then((r) => r.result[0]);
        try {
            const z = await first_zone;
            if (!z) throw new Error("No zones found for this API token");
            return z.account.id;
        } catch (error) {
            first_zone = null;
            throw error;
        }
    };
    const routing = (zone_id: string) => call<cf_routing>(`zones/${zone_id}/email/routing`).then((r) => r.result);
    const to_alias = (rule: cf_rule, zone_id: string): alias => {
        const external = !rule.name.toLowerCase().startsWith(RULE_PREFIX);
        return {
            id: rule.tag,
            zone_id,
            address: rule.matchers[0]?.value ?? "",
            destination: rule.actions[0]?.value[0] ?? "",
            description: external ? rule.name : rule.name.slice(RULE_PREFIX.length).trimStart(),
            enabled: rule.enabled,
            external,
            order: rule.priority,
        };
    };
    const to_rule = (a: Omit<alias, "id" | "zone_id" | "stats">) => ({
        name: a.external ? a.description : `${RULE_PREFIX} ${a.description}`,
        enabled: a.enabled,
        priority: a.order,
        matchers: [{ type: "literal", field: "to", value: a.address }],
        actions: [{ type: "forward", value: [a.destination] }],
    });
    return {
        kind: "cloudflare",
        list_zones: async () => (await all<cf_zone>("zones")).map((z) => ({ id: z.id, name: z.name })),
        list_domains: async () => {
            const zones = await all<cf_zone>("zones");
            const routings = await Promise.all(zones.map((z) => routing(z.id).catch(() => null)));
            return routings.flatMap((r) =>
                r ? [r, ...(r.subdomains ?? [])].map((d) => ({ domain: d.name, zone_id: r.id })) : [],
            );
        },
        zone_status: async (zone_id) => {
            const r = await routing(zone_id).catch(() => null);
            if (!r) return null;
            const account = await account_id().catch(() => null);
            return {
                ready: r.enabled && r.status === "ready",
                setup_url: account ? `https://dash.cloudflare.com/${account}/${r.name}/email/routing/overview` : undefined,
            };
        },
        list_destinations: async () =>
            (await all<{ tag: string; email: string; verified: string | null }>(
                `accounts/${await account_id()}/email/routing/addresses`,
            )).map((d) => ({ id: d.tag, email: d.email, verified: d.verified !== null })),
        list_aliases: async (zone_id) => {
            if (!zone_id) return [];
            const rules = await all<cf_rule>(`zones/${zone_id}/email/routing/rules`);
            return rules
                .filter((r) => r.matchers[0]?.type === "literal" && r.actions[0]?.type === "forward")
                .map((r) => to_alias(r, zone_id));
        },
        create_alias: async (a) => {
            const rule = to_rule({
                address: a.address,
                destination: a.destination,
                description: a.description,
                enabled: a.enabled ?? true,
                external: false,
                order: a.order ?? Math.round(Date.now() / 1000),
            });
            return to_alias((await call<cf_rule>(`zones/${a.zone_id}/email/routing/rules`, "POST", rule)).result, a.zone_id);
        },
        update_alias: async (a, changes) => {
            const rule = { ...to_rule({ ...a, ...changes }), tag: a.id };
            return to_alias((await call<cf_rule>(`zones/${a.zone_id}/email/routing/rules/${a.id}`, "PUT", rule)).result, a.zone_id);
        },
        delete_alias: async (a) => void (await call(`zones/${a.zone_id}/email/routing/rules/${a.id}`, "DELETE")),
    };
}

/** Checks a Cloudflare API token; returns an error message or null. */
export async function _40021_verify_cloudflare(token: string, api_base = CLOUDFLARE_API): Promise<string | null> {
    try {
        const r = await _40001_http<cf_response<unknown>>(`${api_base}/user/tokens/verify`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        return r.success ? null : (r.errors[0]?.message ?? "Invalid token");
    } catch (error) {
        return error instanceof Error ? error.message : String(error);
    }
}

// ---------------------------------------------------------------- accounts (better-auth client)

/**
 * The auth client for a Worker. Sessions are bearer tokens: every answer that
 * signs in carries `set-auth-token`, which `on_token` receives.
 */
export function _40030_auth_client(url: string, token: string | null, on_token: (t: string) => void) {
    return createAuthClient({
        baseURL: `${_35001_normalize_worker_url(url)}/api/auth`,
        plugins: [magicLinkClient(), passkeyClient()],
        fetchOptions: {
            credentials: "omit",
            ...(token && { auth: { type: "Bearer" as const, token } }),
            onSuccess: (ctx) => {
                const t = ctx.response.headers.get("set-auth-token");
                if (t) on_token(t);
            },
        },
    });
}

export type auth_client = ReturnType<typeof _40030_auth_client>;

/** better-auth answers { data, error }; turn an error into a thrown one. */
export async function _40031_unwrap<T>(p: Promise<{ data: T; error: { message?: string; statusText?: string } | null }>): Promise<T> {
    const { data, error } = await p;
    if (error) throw new Error(error.message || error.statusText || "Request failed");
    return data;
}

// ---------------------------------------------------------------- import from other services

export type imported_alias = { email: string; local_part: string; domain: string; enabled: boolean; description: string };

export async function _40040_fetch_addy(token: string, base = "https://app.addy.io"): Promise<imported_alias[]> {
    const out: imported_alias[] = [];
    for (let page = 1, last = 1; page <= last; page += 1) {
        const r = await _40001_http<{
            data: { email: string; local_part: string; domain: string; active: boolean; description: string | null }[];
            meta: { last_page: number };
        }>(`${base}/api/v1/aliases?page[number]=${page}&page[size]=100`, {
            headers: { Authorization: `Bearer ${token}`, "X-Requested-With": "XMLHttpRequest" },
        });
        last = r.meta.last_page;
        for (const a of r.data) {
            out.push({ email: a.email, local_part: a.local_part, domain: a.domain, enabled: a.active, description: a.description ?? "" });
        }
    }
    return out;
}

export async function _40041_fetch_simplelogin(token: string, base = "https://app.simplelogin.io"): Promise<imported_alias[]> {
    const out: imported_alias[] = [];
    for (let page = 0; ; page += 1) {
        const r = await _40001_http<{ aliases: { email: string; name: string | null; enabled: boolean; note: string | null }[] }>(
            `${base}/api/v2/aliases?page_id=${page}`,
            { headers: { Authentication: token } },
        );
        if (r.aliases.length === 0) return out;
        for (const a of r.aliases) {
            const [local_part, domain] = a.email.split("@");
            if (!local_part || !domain) continue;
            out.push({ email: a.email, local_part, domain, enabled: a.enabled, description: a.note ?? a.name ?? "" });
        }
    }
}
