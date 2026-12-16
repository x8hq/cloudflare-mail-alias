// Layer 2: state and actions. One plain object holds what the panel shows;
// actions change it and call `changed()`, which redraws the page.

import type * as api from "../../worker/src/types";
import { _30022_generate_local_part } from "../../worker/src/parsing";
import { _35001_normalize_worker_url, _35003_filter_aliases, type sort_key } from "./parsing";
import {
    KEYS,
    _50003_load_settings,
    type alias_defaults,
    type connection,
    type settings,
    type storage,
    DEFAULT_SETTINGS,
} from "./store";
import {
    CLOUDFLARE_API,
    _40010_worker_backend,
    _40011_worker_info,
    _40012_verify_worker,
    _40020_cloudflare_backend,
    _40021_verify_cloudflare,
    type alias,
    type alias_changes,
    type alias_domain,
    type backend,
    type destination,
    type zone,
    type zone_status,
} from "./tools";

export type mode = "web" | "popup";

export const app = {
    mode: "web" as mode,
    storage: null as unknown as storage,
    connection: null as connection | null,
    backend: null as backend | null,
    info: null as api.api_info | null,
    me: null as api.me | null,
    settings: { ...DEFAULT_SETTINGS } as settings,
    defaults: {} as alias_defaults,
    zones: [] as zone[],
    domains: [] as alias_domain[],
    destinations: [] as destination[],
    aliases: [] as alias[],
    /** The zone listed; "" lists every zone (Worker). */
    zone_id: "",
    zone_status: null as zone_status | null,
    query: "",
    sort: "newest" as sort_key,
    selected: new Set<string>(),
    loading: false,
    error: null as string | null,
    /** The page shown (popup); the web panel uses the URL path. */
    page: "aliases",
    /** The site the popup was opened on, for the alias prefix. */
    hostname: undefined as string | undefined,
};

let redraw: () => void = () => {};

export function _20001_on_change(fn: () => void) {
    redraw = fn;
}

export function _20002_changed() {
    redraw();
}

/** The Cloudflare API base: the Worker's proxy on the web, the API itself in the extension. */
export function _20003_cloudflare_base(): string {
    return app.mode === "web" ? `${location.origin}/api/cloudflare` : CLOUDFLARE_API;
}

export function _20004_backend_for(c: connection): backend {
    return c.kind === "worker" ? _40010_worker_backend(c.url, c.token) : _40020_cloudflare_backend(c.token, _20003_cloudflare_base());
}

/** Loads what is stored, then the data if there is a connection. */
export async function _20005_start(storage: storage, mode: mode) {
    app.storage = storage;
    app.mode = mode;
    app.settings = await _50003_load_settings(storage);
    app.defaults = (await storage.get<alias_defaults>(KEYS.alias_defaults)) ?? {};
    app.zone_id = (await storage.get<string>(KEYS.zone)) ?? "";
    app.connection = (await storage.get<connection>(KEYS.connection)) ?? null;
    if (app.connection) {
        app.backend = _20004_backend_for(app.connection);
        await _20010_load_all();
    }
    _20002_changed();
}

/** Checks a connection, stores it and loads everything. */
export async function _20006_connect(c: connection): Promise<void> {
    const error =
        c.kind === "worker"
            ? await _40012_verify_worker(c.url, c.token)
            : await _40021_verify_cloudflare(c.token, _20003_cloudflare_base());
    if (error) throw new Error(error);
    if (c.kind === "worker") c = { ...c, url: _35001_normalize_worker_url(c.url) };
    // Defaults name another deployment's domains and inboxes.
    const same =
        app.connection?.kind === c.kind && (c.kind === "cloudflare" || (app.connection as { url: string }).url === c.url);
    if (!same) {
        app.defaults = {};
        app.zone_id = "";
        await app.storage.remove(KEYS.alias_defaults);
        await app.storage.remove(KEYS.zone);
    }
    app.connection = c;
    app.backend = _20004_backend_for(c);
    await app.storage.set(KEYS.connection, c);
    await _20010_load_all();
}

/** Signs out (ending an account session) and forgets the connection. */
export async function _20007_disconnect() {
    if (app.connection?.kind === "worker" && app.connection.account) {
        await app.backend?.management?.sign_out().catch(() => {});
    }
    app.connection = null;
    app.backend = null;
    app.me = null;
    app.info = null;
    app.zones = [];
    app.domains = [];
    app.destinations = [];
    app.aliases = [];
    app.selected.clear();
    await app.storage.remove(KEYS.connection);
    _20002_changed();
}

export async function _20008_save_settings(changes: Partial<settings>) {
    app.settings = { ...app.settings, ...changes };
    await app.storage.set(KEYS.settings, app.settings);
    _20002_changed();
}

export async function _20009_save_defaults(changes: Partial<alias_defaults>) {
    app.defaults = { ...app.defaults, ...changes };
    await app.storage.set(KEYS.alias_defaults, app.defaults);
}

/** Zones, domains, inboxes, the caller and the aliases of the chosen zone. */
export async function _20010_load_all() {
    const b = app.backend;
    if (!b) return;
    app.loading = true;
    app.error = null;
    _20002_changed();
    try {
        const [zones, domains, destinations] = await Promise.all([b.list_zones(), b.list_domains(), b.list_destinations()]);
        app.zones = zones;
        app.domains = domains;
        app.destinations = destinations;
        if (b.kind === "worker" && app.connection?.kind === "worker") {
            app.me = await b.management!.me();
            app.info = await _40011_worker_info(app.connection.url).catch(() => null);
        }
        if (!zones.some((z) => z.id === app.zone_id)) {
            app.zone_id = b.kind === "worker" ? "" : (zones[0]?.id ?? "");
        }
        await _20011_load_aliases();
    } catch (error) {
        app.error = error instanceof Error ? error.message : String(error);
    } finally {
        app.loading = false;
        _20002_changed();
    }
}

export async function _20011_load_aliases() {
    const b = app.backend;
    if (!b) return;
    app.aliases = await b.list_aliases(app.zone_id || null);
    app.zone_status = app.zone_id ? await b.zone_status(app.zone_id).catch(() => null) : null;
    app.selected.clear();
}

export async function _20012_choose_zone(zone_id: string) {
    app.zone_id = zone_id;
    await app.storage.set(KEYS.zone, zone_id);
    app.loading = true;
    _20002_changed();
    try {
        await _20011_load_aliases();
    } finally {
        app.loading = false;
        _20002_changed();
    }
}

/** The aliases shown: the search, the sort and the rule filter applied. */
export function _20013_visible_aliases(): alias[] {
    const hide = app.backend?.kind === "cloudflare" && app.settings.rule_filter;
    return _35003_filter_aliases(app.aliases, app.query, app.sort, hide);
}

/** A new local part from the saved defaults, for the site the user is on. */
export function _20014_suggest_local_part(d: alias_defaults = app.defaults): string {
    if (d.format === "custom") return "";
    return _30022_generate_local_part({ ...d, hostname: app.hostname });
}

export async function _20015_create_alias(input: {
    local: string;
    domain: string;
    destination: string;
    description: string;
}): Promise<alias> {
    const b = app.backend!;
    const zone = app.domains.find((d) => d.domain === input.domain);
    if (!zone) throw new Error(`Unknown domain ${input.domain}`);
    const created = await b.create_alias({
        zone_id: zone.zone_id,
        address: `${input.local.trim().toLowerCase()}@${input.domain}`,
        destination: input.destination,
        description: input.description,
    });
    if (!app.zone_id || app.zone_id === created.zone_id) app.aliases = [created, ...app.aliases];
    _20002_changed();
    return created;
}

export async function _20016_update_alias(a: alias, changes: alias_changes) {
    const updated = await app.backend!.update_alias(a, changes);
    app.aliases = app.aliases.map((x) => (x.id === a.id ? updated : x));
    _20002_changed();
}

export async function _20017_delete_alias(a: alias) {
    await app.backend!.delete_alias(a);
    app.aliases = app.aliases.filter((x) => x.id !== a.id);
    app.selected.delete(a.id);
    _20002_changed();
}

/** Applies one action to every selected alias; returns the failures. */
export async function _20018_bulk(action: (a: alias) => Promise<void>): Promise<string[]> {
    const errors: string[] = [];
    for (const a of app.aliases.filter((x) => app.selected.has(x.id))) {
        try {
            await action(a);
        } catch (error) {
            errors.push(`${a.address}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    app.selected.clear();
    _20002_changed();
    return errors;
}

/** Whether the caller may manage domains and accounts. */
export function _20019_is_admin(): boolean {
    return app.backend?.kind === "worker" && app.me?.role === "admin";
}

/** The pages this connection has, in menu order. */
export function _20020_pages(): { id: string; label: string; icon: string }[] {
    const worker = app.backend?.kind === "worker";
    const pages = [
        { id: "aliases", label: "Aliases", icon: "\uf1fa", on: true },
        { id: "inboxes", label: "Inboxes", icon: "\uf01c", on: true },
        { id: "domains", label: "Domains", icon: "\uf0ac", on: worker },
        { id: "accounts", label: "Accounts", icon: "\uf0c0", on: worker && _20019_is_admin() && !!app.info?.accounts.enabled },
        { id: "keys", label: "API keys", icon: "\uf084", on: worker },
        { id: "import", label: "Import", icon: "\uf56f", on: app.mode === "web" },
        { id: "account", label: "Account", icon: "\uf007", on: worker && !!app.me?.user },
        { id: "settings", label: "Settings", icon: "\uf013", on: true },
    ];
    return pages.filter((p) => p.on).map(({ id, label, icon }) => ({ id, label, icon }));
}
