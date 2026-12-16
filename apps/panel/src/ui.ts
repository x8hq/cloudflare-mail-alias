// Layer 1: the pages. Plain DOM: `h()` builds elements, `_10001_render()`
// redraws the page from `app`. Icons are Font Awesome escapes.

import type * as api from "../../worker/src/types";
import { ALIAS_FORMATS, PREFIX_FORMATS, type alias_format, type prefix_format } from "../../worker/src/parsing";
import { _35002_time_ago, _35004_message_of, _35005_link_page, type sort_key } from "./parsing";
import {
    app,
    _20002_changed,
    _20006_connect,
    _20007_disconnect,
    _20008_save_settings,
    _20009_save_defaults,
    _20010_load_all,
    _20012_choose_zone,
    _20013_visible_aliases,
    _20014_suggest_local_part,
    _20015_create_alias,
    _20016_update_alias,
    _20017_delete_alias,
    _20018_bulk,
    _20019_is_admin,
    _20020_pages,
} from "./state";
import type { alias_defaults } from "./store";
import {
    _40001_http,
    _40011_worker_info,
    _40030_auth_client,
    _40031_unwrap,
    _40040_fetch_addy,
    _40041_fetch_simplelogin,
    type alias,
    type imported_alias,
} from "./tools";

// ---------------------------------------------------------------- icons

export const I = {
    at: "\uf1fa",
    plus: "+",
    trash: "\uf1f8",
    pen: "\uf304",
    copy: "\uf0c5",
    search: "\uf002",
    gear: "\uf013",
    globe: "\uf0ac",
    inbox: "\uf01c",
    users: "\uf0c0",
    key: "\uf084",
    user: "\uf007",
    out: "\uf2f5",
    check: "\uf00c",
    x: "\uf00d",
    on: "\uf205",
    off: "\uf204",
    import: "\uf56f",
    shield: "\uf3ed",
    reload: "\uf2f9",
    alert: "\uf06a",
    finger: "\uf577",
    link: "\uf0c1",
    send: "\uf1d8",
    ban: "\uf05e",
    cloud: "\uf0c2",
    server: "\uf233",
    chart: "\ue473",
    back: "\uf060",
    wand: "\ue2ca",
    lock: "\uf023",
    flare: "\uf0e7",
} as const;

// ---------------------------------------------------------------- DOM helpers

type child = Node | string | number | null | undefined | false | child[];
type props = Record<string, unknown> & { class?: string };

export function h(tag: string, p: props | null = null, ...children: child[]): HTMLElement {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(p ?? {})) {
        if (value === undefined || value === null || value === false) continue;
        if (key.startsWith("on") && typeof value === "function") {
            el.addEventListener(key.slice(2), value as EventListener);
        } else if (key === "class") el.className = String(value);
        else if (key in el && key !== "list") (el as unknown as Record<string, unknown>)[key] = value;
        else el.setAttribute(key, value === true ? "" : String(value));
    }
    const add = (c: child) => {
        if (Array.isArray(c)) c.forEach(add);
        else if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
    };
    children.forEach(add);
    return el;
}

export const i = (code: string, extra = "") => h("span", { class: `i ${extra}`.trim(), "aria-hidden": "true" }, code);

export function _10002_button(label: string, icon: string | null, onclick: (e: Event) => unknown, cls = ""): HTMLElement {
    return h("button", { type: "button", class: `btn ${cls}`.trim(), onclick }, icon ? i(icon) : null, label);
}

export function _10003_icon_button(icon: string, title: string, onclick: (e: Event) => unknown, cls = "sm"): HTMLElement {
    return h("button", { type: "button", class: `btn sq ${cls}`.trim(), title, "aria-label": title, onclick }, i(icon));
}

export function _10004_field(label: string, input: HTMLElement, hint?: string): HTMLElement {
    return h("label", { class: "field" }, h("span", null, label), input, hint ? h("small", null, hint) : null);
}

export function _10005_input(p: props = {}): HTMLInputElement {
    return h("input", { autocomplete: "off", spellcheck: false, ...p }) as HTMLInputElement;
}

export function _10006_select(options: [string, string][], value: string, onchange?: (v: string) => void): HTMLSelectElement {
    const el = h(
        "select",
        { onchange: onchange ? (e: Event) => onchange((e.target as HTMLSelectElement).value) : undefined },
        options.map(([v, label]) => h("option", { value: v, selected: v === value }, label)),
    ) as HTMLSelectElement;
    el.value = value;
    return el;
}

export function _10007_check(label: string, checked: boolean, onchange: (v: boolean) => void, hint?: string): HTMLElement {
    return h(
        "label",
        { class: "check" },
        h("input", { type: "checkbox", checked, onchange: (e: Event) => onchange((e.target as HTMLInputElement).checked) }),
        h("span", null, label, hint ? h("div", { class: "small muted" }, hint) : null),
    );
}

export function _10008_banner(kind: "bad" | "warn" | "ok" | "gold", text: child, icon: string = I.alert): HTMLElement {
    return h("div", { class: `banner ${kind}` }, i(icon, kind === "gold" ? "gold" : kind), h("div", null, text));
}

/** Runs an action with the button busy; errors become a toast. */
export async function _10009_busy(button: HTMLElement | null, action: () => Promise<unknown>): Promise<boolean> {
    const b = button as HTMLButtonElement | null;
    if (b) b.disabled = true;
    try {
        await action();
        return true;
    } catch (error) {
        _10010_toast(_35004_message_of(error), true);
        return false;
    } finally {
        if (b) b.disabled = false;
    }
}

export function _10010_toast(text: string, bad = false) {
    let box = document.querySelector(".toasts");
    if (!box) {
        box = h("div", { class: "toasts", role: "status" });
        document.body.append(box);
    }
    const t = h("div", { class: `toast ${bad ? "bad" : ""}` }, i(bad ? I.alert : I.check, bad ? "bad" : "gold"), text);
    box.append(t);
    setTimeout(() => t.remove(), bad ? 6000 : 3000);
}

export async function _10011_copy(text: string) {
    try {
        await navigator.clipboard.writeText(text);
        _10010_toast(`Copied ${text}`);
    } catch {
        _10010_toast("Could not copy", true);
    }
}

/** A modal dialog; `build` gets a close function. */
export function _10012_dialog(title: string, build: (close: () => void) => child): void {
    const d = h("dialog") as HTMLDialogElement;
    const close = () => {
        d.close();
        d.remove();
    };
    d.addEventListener("cancel", (e) => {
        e.preventDefault();
        close();
    });
    d.append(h("div", null, h("h2", { class: "gold" }, title), build(close)));
    document.body.append(d);
    d.showModal();
}

export function _10013_confirm(title: string, text: string, label: string, action: () => Promise<unknown>) {
    _10012_dialog(title, (close) => {
        const go = _10002_button(label, I.trash, async () => {
            if (await _10009_busy(go, action)) close();
        }, "gold");
        return [h("p", null, text), h("div", { class: "foot" }, _10002_button("Cancel", null, close), go)];
    });
}

// ---------------------------------------------------------------- navigation

export function _10014_current_page(): string {
    if (app.mode === "popup") return app.page;
    const first = location.pathname.split("/")[1] || "aliases";
    return first;
}

export function _10015_go(page: string) {
    if (app.mode === "popup") app.page = page;
    else history.pushState(null, "", `/${page === "aliases" ? "" : page}`);
    _10001_render();
}

function _10016_nav_link(p: { id: string; label: string; icon: string }, current: string) {
    return h(
        "a",
        {
            href: `/${p.id === "aliases" ? "" : p.id}`,
            class: p.id === current ? "on" : "",
            onclick: (e: Event) => {
                e.preventDefault();
                _10015_go(p.id);
            },
        },
        i(p.icon),
        h("span", null, p.label),
    );
}

function _10017_who(): string {
    const c = app.connection;
    if (!c) return "";
    if (c.kind === "cloudflare") return "Cloudflare Email Routing";
    return app.me?.user?.email ?? "Admin token";
}

function _10018_layout(current: string, content: child): HTMLElement {
    const pages = _20020_pages();
    const side = h(
        "aside",
        { class: "side" },
        h("div", { class: "brand" }, h("div", { class: "logo" }, i(I.flare)), "MAIL ALIAS"),
        h("nav", { class: "nav" }, pages.map((p) => _10016_nav_link(p, current))),
        h(
            "div",
            { class: "who" },
            h("div", { class: "small muted" }, app.connection?.kind === "worker" ? app.connection.url.replace(/^https?:\/\//, "") : "api.cloudflare.com"),
            h("div", { class: "small mono-break" }, _10017_who(), app.me?.role === "admin" && app.me.user ? h("span", { class: "chip gold", style: "margin-left:8px" }, "admin") : null),
            _10002_button("Sign out", I.out, () => _20007_disconnect(), "sm"),
        ),
    );
    const tab_pages = app.mode === "popup" ? pages.filter((p) => ["aliases", "inboxes", "keys", "settings"].includes(p.id)) : pages.slice(0, 5);
    const tabs = h("nav", { class: "tabs" }, tab_pages.map((p) => _10016_nav_link(p, current)));
    return h("div", { class: "app" }, side, h("main", { class: "main" }, content), tabs);
}

// ---------------------------------------------------------------- render

let root: HTMLElement;

export function _10019_mount(el: HTMLElement) {
    root = el;
    window.addEventListener("popstate", () => _10001_render());
}

export function _10001_render() {
    if (!root) return;
    const scroll = window.scrollY;
    const active = document.activeElement as HTMLInputElement | null;
    const focused = active?.id;
    const caret = focused && typeof active?.selectionStart === "number" ? [active.selectionStart, active.selectionEnd ?? active.selectionStart] : null;
    root.replaceChildren(_10020_view());
    if (focused) {
        const el = document.getElementById(focused) as HTMLInputElement | null;
        el?.focus();
        if (el && caret) el.setSelectionRange(caret[0]!, caret[1]!);
    }
    window.scrollTo(0, scroll);
}

function _10020_view(): HTMLElement {
    if (app.mode === "web") {
        const link = _10070_link_view();
        if (link) return link;
    }
    if (!app.connection) return _10030_login_view();
    const current = _10014_current_page();
    const known = _20020_pages().some((p) => p.id === current);
    const page = known ? current : "aliases";
    const pages: Record<string, () => child> = {
        aliases: _10040_aliases_page,
        inboxes: _10050_inboxes_page,
        domains: _10051_domains_page,
        accounts: _10052_accounts_page,
        keys: _10053_keys_page,
        import: _10055_import_page,
        account: _10056_account_page,
        settings: _10057_settings_page,
    };
    const body: child[] = [];
    if (app.error) body.push(_10008_banner("bad", app.error));
    body.push(pages[page]!());
    return _10018_layout(page, body);
}

// ---------------------------------------------------------------- sign-in

type login_state = { kind: "worker" | "cloudflare"; method: "account" | "token"; url: string; info: api.api_info | null; info_error: string | null };
const login: login_state = { kind: "worker", method: "account", url: "", info: null, info_error: null };

async function _10031_load_info(url: string) {
    login.url = url;
    login.info = null;
    login.info_error = null;
    try {
        login.info = await _40011_worker_info(url);
        if (!login.info.accounts.enabled) login.method = "token";
    } catch (error) {
        login.info_error = _35004_message_of(error);
    }
    _10001_render();
}

/** Account sign-in and sign-up on a Worker, through better-auth. */
async function _10032_account_session(url: string, act: (c: ReturnType<typeof _40030_auth_client>) => Promise<unknown>) {
    let token: string | null = null;
    const client = _40030_auth_client(url, null, (t) => (token = t));
    await act(client);
    if (!token) throw new Error("The Worker did not start a session");
    await _20006_connect({ kind: "worker", url, token, account: true });
}

declare const chrome: { runtime: { sendMessage<T>(m: unknown): Promise<T> } };

function _10030_login_view(): HTMLElement {
    if (app.mode === "web" && !login.url) {
        login.url = location.origin;
        void _10031_load_info(location.origin);
    }
    const seg = h(
        "div",
        { class: "seg" },
        h("button", { type: "button", class: login.kind === "worker" ? "on" : "", onclick: () => { login.kind = "worker"; _10001_render(); } }, i(I.server), "Worker"),
        h("button", { type: "button", class: login.kind === "cloudflare" ? "on" : "", onclick: () => { login.kind = "cloudflare"; _10001_render(); } }, i(I.cloud), "Email Routing"),
    );
    const card = h("div", { class: "card narrow" }, h("div", { class: "brand" }, h("div", { class: "logo" }, i(I.flare)), "MAIL ALIAS"), seg);
    if (login.kind === "cloudflare") card.append(..._10033_cloudflare_login());
    else card.append(..._10034_worker_login());
    return h("div", { class: "center" }, card);
}

function _10033_cloudflare_login(): HTMLElement[] {
    const token = _10005_input({ type: "password", id: "cf-token", placeholder: "Cloudflare API token" });
    const go = _10002_button("Connect", I.link, () =>
        _10009_busy(go, () => _20006_connect({ kind: "cloudflare", token: token.value.trim() })), "gold wide");
    return [
        h("p", { class: "muted small" }, "Each alias is an Email Routing rule in your Cloudflare account. The token needs Zone: Read, Email Routing Rules: Edit and Account: Email Routing Addresses: Read."),
        _10004_field("API token", token),
        go,
    ];
}

function _10034_worker_login(): HTMLElement[] {
    const out: HTMLElement[] = [];
    const url = _10005_input({ id: "worker-url", value: login.url, placeholder: "flare.example.com" });
    url.addEventListener("change", () => void _10031_load_info(url.value));
    out.push(_10004_field("Worker URL", url, login.info_error ?? (login.info ? `mail-alias ${login.info.version}` : "")));
    if (login.info?.accounts.enabled) {
        out.push(
            h(
                "div",
                { class: "seg" },
                h("button", { type: "button", class: login.method === "account" ? "on" : "", onclick: () => { login.method = "account"; _10001_render(); } }, i(I.user), "Account"),
                h("button", { type: "button", class: login.method === "token" ? "on" : "", onclick: () => { login.method = "token"; _10001_render(); } }, i(I.key), "Admin token"),
            ),
        );
    }
    if (login.method === "token" || !login.info?.accounts.enabled) {
        const token = _10005_input({ type: "password", id: "admin-token", placeholder: "ADMIN_TOKEN" });
        const go = _10002_button("Connect", I.link, () =>
            _10009_busy(go, () => _20006_connect({ kind: "worker", url: url.value, token: token.value.trim(), account: false })), "gold wide");
        out.push(_10004_field("Admin token", token), go);
        return out;
    }
    if (app.mode === "popup") {
        const go = _10002_button("Sign in in a window", I.user, () =>
            _10009_busy(go, async () => {
                const r = await chrome.runtime.sendMessage<{ success: boolean; message?: string }>({ command: "connect_worker_account", url: url.value });
                if (!r?.success) throw new Error(r?.message ?? "Sign-in failed");
                location.reload();
            }), "gold wide");
        out.push(h("p", { class: "muted small" }, "The Worker's panel opens; sign in there and allow the extension."), go);
        return out;
    }
    const email = _10005_input({ type: "email", id: "acc-email", autocomplete: "username", placeholder: "you@example.com" });
    const password = _10005_input({ type: "password", id: "acc-password", autocomplete: "current-password" });
    const sign_in = _10002_button("Sign in", I.lock, () =>
        _10009_busy(sign_in, () => _10032_account_session(url.value, (c) => _40031_unwrap(c.signIn.email({ email: email.value, password: password.value })))), "gold");
    const passkey = _10002_button("Passkey", I.finger, () =>
        _10009_busy(passkey, () => _10032_account_session(url.value, (c) => _40031_unwrap(c.signIn.passkey()))));
    const magic = _10002_button("Email link", I.send, () =>
        _10009_busy(magic, async () => {
            await _40031_unwrap(_40030_auth_client(url.value, null, () => {}).signIn.magicLink({ email: email.value, callbackURL: "/signed-in" }));
            _10010_toast("If the account exists, a sign-in link is on its way");
        }));
    const forgot = _10002_button("Forgot password", null, () =>
        _10009_busy(forgot, async () => {
            await _40031_unwrap(_40030_auth_client(url.value, null, () => {}).requestPasswordReset({ email: email.value, redirectTo: "/reset-password" }));
            _10010_toast("If the account exists, a reset link is on its way");
        }), "sm");
    out.push(_10004_field("Email", email), _10004_field("Password", password), h("div", { class: "row3" }, sign_in, passkey, magic), forgot);
    if (login.info?.accounts.public_signups) {
        const sign_up = _10002_button("Create account", I.plus, () =>
            _10009_busy(sign_up, async () => {
                const client = _40030_auth_client(url.value, null, () => {});
                await _40031_unwrap(client.signUp.email({ email: email.value, password: password.value, name: email.value.split("@")[0] ?? "" }));
                _10010_toast("Check your inbox to confirm the address");
            }), "sm");
        out.push(sign_up);
    }
    return out;
}

// ---------------------------------------------------------------- aliases

function _10040_aliases_page(): child {
    const worker = app.backend?.kind === "worker";
    const zone_options: [string, string][] = app.zones.map((z) => [z.id, z.name]);
    if (worker) zone_options.unshift(["", "All domains"]);
    const search = h(
        "label",
        { class: "search" },
        i(I.search),
        _10005_input({
            id: "alias-search",
            type: "search",
            placeholder: "Search aliases",
            value: app.query,
            oninput: (e: Event) => {
                app.query = (e.target as HTMLInputElement).value;
                _20002_changed();
            },
        }),
    );
    const shown = _20013_visible_aliases();
    const selecting = app.selected.size > 0;
    const head = h(
        "div",
        { class: "head" },
        h("h1", null, "Aliases ", h("span", { class: "muted" }, `${shown.length}`)),
        _10003_icon_button(I.reload, "Reload", () => _20010_load_all(), ""),
        _10002_button("New alias", I.plus, () => _10041_create_dialog(), "gold"),
    );
    const tools = h(
        "div",
        { class: "line" },
        search,
        zone_options.length > 1 || !worker ? _10006_select(zone_options, app.zone_id, (v) => void _20012_choose_zone(v)) : null,
        _10006_select(
            [["newest", "Newest"], ["oldest", "Oldest"], ["address", "A-Z"], ...(worker ? [["activity", "Recent mail"] as [string, string]] : [])],
            app.sort,
            (v) => {
                app.sort = v as sort_key;
                _20002_changed();
            },
        ),
    );
    const status = app.zone_status && !app.zone_status.ready
        ? _10008_banner("warn", ["Email Routing isn't ready on this domain. ", app.zone_status.setup_url ? h("a", { href: app.zone_status.setup_url, target: "_blank", rel: "noopener" }, "Set it up") : null])
        : null;
    const bulk = selecting
        ? h(
              "div",
              { class: "banner gold" },
              h("div", { class: "line", style: "flex:1" },
                  h("strong", null, `${app.selected.size} selected`),
                  _10002_button("Enable", I.on, () => _10043_bulk_run((a) => _20016_update_alias(a, { enabled: true })), "sm"),
                  _10002_button("Disable", I.off, () => _10043_bulk_run((a) => _20016_update_alias(a, { enabled: false })), "sm"),
                  _10002_button("Inbox", I.inbox, () => _10044_bulk_destination(), "sm"),
                  _10002_button("Delete", I.trash, () =>
                      _10013_confirm("Delete aliases", `Delete ${app.selected.size} aliases? Mail to them will bounce.`, "Delete", () => _10043_bulk_run(_20017_delete_alias)), "sm bad"),
                  _10002_button("Clear", I.x, () => { app.selected.clear(); _20002_changed(); }, "sm"),
              ),
          )
        : null;
    let list: HTMLElement;
    if (app.loading && app.aliases.length === 0) list = h("div", { class: "empty" }, i(I.reload, "spin"), "Loading");
    else if (shown.length === 0) {
        list = h("div", { class: "list" }, h("div", { class: "empty" }, i(I.at), app.query ? "No alias matches" : "No aliases yet", app.query ? null : _10002_button("New alias", I.plus, () => _10041_create_dialog(), "gold")));
    } else list = h("div", { class: "list" }, shown.map(_10042_alias_row));
    return [head, tools, status, bulk, list];
}

function _10042_alias_row(a: alias): HTMLElement {
    const picked = app.selected.has(a.id);
    const stats = a.stats
        ? h("div", { class: "stats" },
              h("span", { title: "Forwarded" }, i(I.inbox), ` ${a.stats.forwarded}`),
              h("span", { title: "Blocked" }, i(I.ban), ` ${a.stats.blocked}`),
              h("span", { title: "Sent from the alias" }, i(I.send), ` ${a.stats.sent}`),
              h("span", { title: "Last mail" }, _35002_time_ago(a.stats.last_email_at)))
        : null;
    return h(
        "div",
        { class: `item ${a.enabled ? "" : "off"}` },
        h("button", {
            type: "button",
            class: `pick ${picked ? "on" : ""}`,
            title: picked ? "Unselect" : "Select",
            "aria-label": picked ? "Unselect" : "Select",
            "aria-pressed": picked ? "true" : "false",
            onclick: () => {
                if (picked) app.selected.delete(a.id);
                else app.selected.add(a.id);
                _20002_changed();
            },
        }, picked ? i(I.check) : null),
        h(
            "div",
            { class: "body" },
            h("div", { class: "addr", title: a.address }, a.address, a.external ? h("span", { class: "chip", style: "margin-left:8px" }, "external") : null),
            h("div", { class: "sub" }, a.description ? `${a.description} \u00b7 ` : "", "\u2192 ", a.destination),
            stats,
        ),
        h(
            "div",
            { class: "acts" },
            _10003_icon_button(I.copy, "Copy", () => _10011_copy(a.address)),
            _10003_icon_button(a.enabled ? I.on : I.off, a.enabled ? "Disable" : "Enable", (e) =>
                _10009_busy(e.currentTarget as HTMLElement, () => _20016_update_alias(a, { enabled: !a.enabled })), a.enabled ? "sm gold" : "sm"),
            _10003_icon_button(I.pen, "Edit", () => _10045_edit_dialog(a)),
            _10003_icon_button(I.trash, "Delete", () =>
                _10013_confirm("Delete alias", `Delete ${a.address}? Mail to it will bounce.`, "Delete", () => _20017_delete_alias(a)), "sm bad"),
        ),
    );
}

async function _10043_bulk_run(action: (a: alias) => Promise<void>) {
    const errors = await _20018_bulk(action);
    if (errors.length) _10010_toast(`${errors.length} failed: ${errors[0]}`, true);
    else _10010_toast("Done");
}

function _10044_bulk_destination() {
    _10012_dialog("Change inbox", (close) => {
        const pick = _10046_destination_select(app.defaults.destination);
        const go = _10002_button("Apply", I.check, async () => {
            if (await _10009_busy(go, () => _10043_bulk_run((a) => _20016_update_alias(a, { destination: pick.value })))) close();
        }, "gold");
        return [_10004_field("Inbox", pick), h("div", { class: "foot" }, _10002_button("Cancel", null, close), go)];
    });
}

function _10046_destination_select(value?: string): HTMLSelectElement {
    const verified = app.destinations.filter((d) => d.verified);
    return _10006_select(verified.map((d) => [d.email, d.email]), value && verified.some((d) => d.email === value) ? value : (verified[0]?.email ?? ""));
}

/** The create dialog: domain, name format, prefix, inbox and note. */
export function _10041_create_dialog(on_created?: (a: alias) => void) {
    _10012_dialog("New alias", (close) => {
        const d: alias_defaults = { format: "characters", character_count: 6, word_count: 2, separator: "_", prefix_format: "none", ...app.defaults };
        const domains = app.domains.map((x) => x.domain);
        const domain = _10006_select(domains.map((x) => [x, x]), d.domain && domains.includes(d.domain) ? d.domain : (domains[0] ?? ""));
        const local = _10005_input({ id: "new-local", value: _20014_suggest_local_part(d), placeholder: "name" });
        const format = _10006_select(ALIAS_FORMATS.map((f) => [f, { characters: "Random characters", words: "Random words", domain: "Website name", custom: "Custom" }[f]]), d.format ?? "characters");
        const prefix = _10006_select(PREFIX_FORMATS.map((f) => [f, { none: "No prefix", domain_without_extension: "site", domain_with_extension: "site.com", full_domain: "www.site.com", custom: "Custom" }[f]]), d.prefix_format ?? "none");
        const custom_prefix = _10005_input({ value: d.custom_prefix ?? "", placeholder: "prefix" });
        const count = _10005_input({ type: "number", min: 3, max: 25, value: d.character_count ?? 6 });
        const words = _10005_input({ type: "number", min: 1, max: 5, value: d.word_count ?? 2 });
        const separator = _10006_select([["_", "_"], [".", "."], ["-", "-"], ["", "none"]], d.separator ?? "_");
        const destination = _10046_destination_select(d.destination);
        const description = _10005_input({ value: app.hostname ?? "", placeholder: "What it's for" });
        const current = (): alias_defaults => ({
            format: format.value as alias_format,
            prefix_format: prefix.value as prefix_format,
            custom_prefix: custom_prefix.value,
            character_count: Number(count.value) || 6,
            word_count: Number(words.value) || 2,
            separator: separator.value,
        });
        const regenerate = () => {
            const c = current();
            local.value = c.format === "custom" ? local.value : _20014_suggest_local_part(c);
            custom_prefix.parentElement!.classList.toggle("hidden", c.prefix_format !== "custom");
            count.parentElement!.classList.toggle("hidden", c.format !== "characters");
            words.parentElement!.classList.toggle("hidden", c.format !== "words");
        };
        for (const el of [format, prefix, custom_prefix, count, words, separator]) el.addEventListener("change", regenerate);
        const create = _10002_button("Create", I.plus, async () => {
            const ok = await _10009_busy(create, async () => {
                if (!destination.value) throw new Error("Add and confirm an inbox first");
                const made = await _20015_create_alias({ local: local.value, domain: domain.value, destination: destination.value, description: description.value });
                await _20009_save_defaults({ ...current(), domain: domain.value, destination: destination.value });
                if (app.settings.copy_alias) await navigator.clipboard.writeText(made.address).catch(() => {});
                _10010_toast(app.settings.copy_alias ? `Created and copied ${made.address}` : `Created ${made.address}`);
                on_created?.(made);
            });
            if (ok) close();
        }, "gold");
        const fields = h(
            "div",
            { class: "stack" },
            h("div", { class: "line", style: "flex-wrap:nowrap;align-items:flex-end" }, h("div", { style: "flex:1" }, _10004_field("Name", local)), h("button", { type: "button", class: "btn sq", style: "height:44px;width:44px", title: "New name", "aria-label": "New name", onclick: regenerate }, i(I.wand))),
            _10004_field("Domain", domain),
            h("div", { class: "grid2" }, _10004_field("Format", format), _10004_field("Prefix", prefix)),
            h("div", { class: "grid2" }, _10004_field("Characters", count), _10004_field("Words", words), _10004_field("Custom prefix", custom_prefix), _10004_field("Separator", separator)),
            _10004_field("Inbox", destination),
            _10004_field("Note", description),
        );
        queueMicrotask(regenerate);
        return [fields, h("div", { class: "foot" }, _10002_button("Cancel", null, close), create)];
    });
}

function _10045_edit_dialog(a: alias) {
    _10012_dialog("Edit alias", (close) => {
        const destination = _10046_destination_select(a.destination);
        const description = _10005_input({ value: a.description });
        let enabled = a.enabled;
        const save = _10002_button("Save", I.check, async () => {
            if (await _10009_busy(save, () => _20016_update_alias(a, { destination: destination.value, description: description.value, enabled }))) close();
        }, "gold");
        return [
            h("div", { class: "keybox" }, a.address),
            _10004_field("Inbox", destination),
            _10004_field("Note", description),
            _10007_check("Enabled", enabled, (v) => (enabled = v), "A disabled alias refuses its mail."),
            h("div", { class: "foot" }, _10002_button("Cancel", null, close), save),
        ];
    });
}

// ---------------------------------------------------------------- inboxes, domains, accounts, keys

function _10050_inboxes_page(): child {
    const m = app.backend?.management;
    const add = m
        ? _10002_button("Add inbox", I.plus, () =>
              _10012_dialog("Add inbox", (close) => {
                  const email = _10005_input({ type: "email", id: "new-inbox", placeholder: "you@example.com" });
                  const go = _10002_button("Add", I.plus, async () => {
                      const ok = await _10009_busy(go, async () => {
                          const d = await m.add_destination(email.value.trim());
                          app.destinations = [...app.destinations, d];
                          _10010_toast(d.verified ? "Inbox added" : "Confirmation email sent");
                          _20002_changed();
                      });
                      if (ok) close();
                  }, "gold");
                  return [_10004_field("Email", email, "Mail to aliases goes here once it is confirmed."), h("div", { class: "foot" }, _10002_button("Cancel", null, close), go)];
              }), "gold")
        : null;
    const rows = app.destinations.map((d) =>
        h(
            "div",
            { class: "item" },
            i(I.inbox, d.verified ? "gold" : "warn"),
            h("div", { class: "body" }, h("div", { class: "addr" }, d.email), h("div", { class: "sub" }, `${app.aliases.filter((a) => a.destination === d.email).length} aliases listed`)),
            h("span", { class: `chip ${d.verified ? "ok" : "warn"}` }, d.verified ? "confirmed" : "waiting"),
            m && !d.verified ? _10003_icon_button(I.send, "Send the link again", (e) => _10009_busy(e.currentTarget as HTMLElement, async () => { await m.resend_confirmation(d.id); _10010_toast("Sent"); })) : null,
            m ? _10003_icon_button(I.trash, "Remove", () => _10013_confirm("Remove inbox", `Remove ${d.email}?`, "Remove", async () => {
                await m.remove_destination(d.id);
                app.destinations = app.destinations.filter((x) => x.id !== d.id);
                _20002_changed();
            }), "sm bad") : null,
        ),
    );
    return [
        h("div", { class: "head" }, h("h1", null, "Inboxes"), add),
        app.backend?.kind === "cloudflare" ? h("p", { class: "muted small" }, "Destination addresses are managed in the Cloudflare dashboard (Email Routing, Destination addresses).") : null,
        rows.length ? h("div", { class: "list" }, rows) : h("div", { class: "list" }, h("div", { class: "empty" }, i(I.inbox), "No inboxes yet")),
    ];
}

function _10051_domains_page(): child {
    const m = app.backend!.management!;
    const admin = _20019_is_admin();
    const add = admin
        ? _10002_button("Add domain", I.plus, () =>
              _10012_dialog("Add domain", (close) => {
                  const name = _10005_input({ id: "new-domain", placeholder: "example.com" });
                  let shared = false;
                  const go = _10002_button("Add", I.plus, async () => {
                      if (await _10009_busy(go, async () => { await m.add_domain(name.value.trim(), shared); await _20010_load_all(); })) close();
                  }, "gold");
                  return [
                      _10004_field("Domain", name, "Point its Email Routing catch-all at this Worker in the Cloudflare dashboard."),
                      _10007_check("Shared", false, (v) => (shared = v), "Every account may create aliases on it."),
                      h("div", { class: "foot" }, _10002_button("Cancel", null, close), go),
                  ];
              }), "gold")
        : null;
    const rows = app.zones.map((z) =>
        h(
            "div",
            { class: "item" },
            i(I.globe, "gold"),
            h("div", { class: "body" }, h("div", { class: "addr" }, z.name)),
            z.shared ? h("span", { class: "chip gold" }, "shared") : h("span", { class: "chip" }, "admins"),
            admin ? _10003_icon_button(z.shared ? I.on : I.off, z.shared ? "Stop sharing" : "Share with accounts", (e) =>
                _10009_busy(e.currentTarget as HTMLElement, async () => { await m.set_domain_shared(z.id, !z.shared); await _20010_load_all(); }), z.shared ? "sm gold" : "sm") : null,
            admin ? _10003_icon_button(I.trash, "Remove", () => _10013_confirm("Remove domain", `Remove ${z.name}? Delete its aliases first.`, "Remove", async () => { await m.remove_domain(z.id); await _20010_load_all(); }), "sm bad") : null,
        ),
    );
    return [h("div", { class: "head" }, h("h1", null, "Domains"), add), rows.length ? h("div", { class: "list" }, rows) : h("div", { class: "list" }, h("div", { class: "empty" }, i(I.globe), "No domains yet"))];
}

const accounts_cache: { users: api.user[] | null } = { users: null };

function _10052_accounts_page(): child {
    const m = app.backend!.management!;
    if (!accounts_cache.users) {
        void m.list_users().then((u) => { accounts_cache.users = u; _20002_changed(); }).catch((e) => _10010_toast(_35004_message_of(e), true));
        return [h("div", { class: "head" }, h("h1", null, "Accounts")), h("div", { class: "empty" }, i(I.reload, "spin"), "Loading")];
    }
    const update = async (u: api.user, changes: api.update_user) => {
        const next = await m.update_user(u.id, changes);
        accounts_cache.users = accounts_cache.users!.map((x) => (x.id === u.id ? next : x));
        _20002_changed();
    };
    const rows = accounts_cache.users.map((u) =>
        h(
            "div",
            { class: "item" },
            i(I.user, u.banned ? "bad" : "gold"),
            h("div", { class: "body" }, h("div", { class: "addr" }, u.email), h("div", { class: "sub" }, `since ${new Date(u.created_at * 1000).toISOString().slice(0, 10)}`)),
            u.role === "admin" ? h("span", { class: "chip gold" }, "admin") : null,
            !u.email_verified ? h("span", { class: "chip warn" }, "unconfirmed") : null,
            u.banned ? h("span", { class: "chip bad" }, "suspended") : null,
            u.id !== app.me?.user?.id
                ? [
                      _10003_icon_button(I.shield, u.role === "admin" ? "Make user" : "Make admin", (e) => _10009_busy(e.currentTarget as HTMLElement, () => update(u, { role: u.role === "admin" ? "user" : "admin" })), u.role === "admin" ? "sm gold" : "sm"),
                      _10003_icon_button(I.ban, u.banned ? "Unsuspend" : "Suspend", (e) => _10009_busy(e.currentTarget as HTMLElement, () => update(u, { banned: !u.banned })), u.banned ? "sm bad" : "sm"),
                  ]
                : h("span", { class: "chip" }, "you"),
        ),
    );
    return [
        h("div", { class: "head" }, h("h1", null, "Accounts"), _10003_icon_button(I.reload, "Reload", () => { accounts_cache.users = null; _20002_changed(); }, "")),
        rows.length ? h("div", { class: "list" }, rows) : h("div", { class: "list" }, h("div", { class: "empty" }, i(I.users), "No accounts yet")),
    ];
}

const keys_cache: { keys: api.api_key[] | null } = { keys: null };

function _10053_keys_page(): child {
    const m = app.backend!.management!;
    if (!keys_cache.keys) {
        void m.list_api_keys().then((k) => { keys_cache.keys = k; _20002_changed(); }).catch((e) => _10010_toast(_35004_message_of(e), true));
        return [h("div", { class: "head" }, h("h1", null, "API keys")), h("div", { class: "empty" }, i(I.reload, "spin"), "Loading")];
    }
    const origin = app.connection?.kind === "worker" ? app.connection.url : "";
    const rows = keys_cache.keys.map((k) =>
        h(
            "div",
            { class: "item" },
            i(I.key, "gold"),
            h("div", { class: "body" },
                h("div", { class: "addr" }, k.name, h("span", { class: "muted" }, `  ${k.start}...`)),
                h("div", { class: "sub" }, `${k.format.format} on ${k.domain ?? "first domain"} \u2192 ${k.destination} \u00b7 used ${_35002_time_ago(k.last_used_at)}`)),
            _10003_icon_button(I.trash, "Delete", () => _10013_confirm("Delete key", `Delete ${k.name}? Tools using it stop working.`, "Delete", async () => {
                await m.delete_api_key(k.id);
                keys_cache.keys = keys_cache.keys!.filter((x) => x.id !== k.id);
                _20002_changed();
            }), "sm bad"),
        ),
    );
    return [
        h("div", { class: "head" }, h("h1", null, "API keys"), _10002_button("New key", I.plus, () => _10054_key_dialog(), "gold")),
        h("p", { class: "muted small" }, "Keys only create aliases, for password managers. In Bitwarden pick addy.io with server ", h("span", { class: "gold" }, `${origin}/api/addy`), " or SimpleLogin with ", h("span", { class: "gold" }, `${origin}/api/simplelogin`), "."),
        rows.length ? h("div", { class: "list" }, rows) : h("div", { class: "list" }, h("div", { class: "empty" }, i(I.key), "No keys yet")),
    ];
}

function _10054_key_dialog() {
    const m = app.backend!.management!;
    _10012_dialog("New API key", (close) => {
        const name = _10005_input({ id: "key-name", placeholder: "Bitwarden" });
        const destination = _10046_destination_select(app.defaults.destination);
        const domain = _10006_select([["", "First available"], ...app.domains.map((d) => [d.domain, d.domain] as [string, string])], "");
        const format = _10006_select([["characters", "Random characters"], ["words", "Random words"], ["domain", "Website name"]], "characters");
        const prefix = _10006_select([["none", "No prefix"], ["domain_without_extension", "site"], ["domain_with_extension", "site.com"], ["full_domain", "www.site.com"]], "none");
        const body = h("div", { class: "stack" }, _10004_field("Name", name), _10004_field("Inbox", destination), _10004_field("Domain", domain), h("div", { class: "grid2" }, _10004_field("Format", format), _10004_field("Prefix", prefix)));
        const go = _10002_button("Create", I.key, () =>
            _10009_busy(go, async () => {
                const made = await m.create_api_key({
                    name: name.value.trim(),
                    destination: destination.value,
                    domain: domain.value || null,
                    format: { format: format.value as "characters", prefix_format: prefix.value as "none" },
                });
                keys_cache.keys = [...(keys_cache.keys ?? []), made.api_key];
                _20002_changed();
                body.replaceChildren(
                    _10008_banner("gold", "Copy the key now. It is not shown again.", I.key),
                    h("div", { class: "keybox" }, made.key),
                );
                foot.replaceChildren(_10002_button("Copy", I.copy, () => _10011_copy(made.key)), _10002_button("Done", I.check, close, "gold"));
            }), "gold");
        const foot = h("div", { class: "foot" }, _10002_button("Cancel", null, close), go);
        return [body, foot];
    });
}

// ---------------------------------------------------------------- import

const import_state = { service: "addy" as "addy" | "simplelogin", aliases: [] as imported_alias[], running: false, done: 0, failed: 0 };

function _10055_import_page(): child {
    const token = _10005_input({ type: "password", id: "import-token", placeholder: "API key" });
    const base = _10005_input({ id: "import-base", placeholder: import_state.service === "addy" ? "https://app.addy.io" : "https://app.simplelogin.io" });
    const known = new Set(app.domains.map((d) => d.domain.toLowerCase()));
    const importable = import_state.aliases.filter((a) => known.has(a.domain.toLowerCase()));
    const fetch_button = _10002_button("Fetch aliases", I.import, () =>
        _10009_busy(fetch_button, async () => {
            const fetcher = import_state.service === "addy" ? _40040_fetch_addy : _40041_fetch_simplelogin;
            import_state.aliases = await fetcher(token.value.trim(), base.value.trim() || undefined);
            import_state.done = 0;
            import_state.failed = 0;
            _20002_changed();
        }), "gold");
    const destination = _10046_destination_select(app.defaults.destination);
    const run = _10002_button(`Import ${importable.length}`, I.import, () =>
        _10009_busy(run, async () => {
            import_state.running = true;
            for (const a of importable) {
                const zone = app.domains.find((d) => d.domain.toLowerCase() === a.domain.toLowerCase())!;
                try {
                    await app.backend!.create_alias({ zone_id: zone.zone_id, address: a.email.toLowerCase(), destination: destination.value, description: a.description || a.local_part, enabled: a.enabled, order: 0 });
                    import_state.done += 1;
                } catch {
                    import_state.failed += 1;
                }
                _20002_changed();
                await new Promise((r) => setTimeout(r, 250));
            }
            import_state.running = false;
            await _20010_load_all();
        }), "gold");
    return [
        h("div", { class: "head" }, h("h1", null, "Import")),
        h("div", { class: "card" },
            h("div", { class: "seg" },
                h("button", { type: "button", class: import_state.service === "addy" ? "on" : "", onclick: () => { import_state.service = "addy"; _20002_changed(); } }, "addy.io"),
                h("button", { type: "button", class: import_state.service === "simplelogin" ? "on" : "", onclick: () => { import_state.service = "simplelogin"; _20002_changed(); } }, "SimpleLogin")),
            _10004_field("API key", token), _10004_field("Server", base, "Leave empty for the hosted service."), fetch_button),
        import_state.aliases.length
            ? h("div", { class: "card" },
                  h("p", null, `${import_state.aliases.length} aliases found, ${importable.length} on your domains here.`),
                  _10004_field("Inbox for them", destination),
                  import_state.done || import_state.failed ? h("p", { class: "small" }, h("span", { class: "ok" }, `${import_state.done} imported`), " \u00b7 ", h("span", { class: "bad" }, `${import_state.failed} failed`)) : null,
                  run)
            : null,
    ];
}

// ---------------------------------------------------------------- account and settings

type passkey_row = { id: string; name?: string | null; createdAt: string | Date };
const account_cache: { passkeys: passkey_row[] | null } = { passkeys: null };

function _10056_account_page(): child {
    const c = app.connection;
    if (c?.kind !== "worker") return null;
    const client = _40030_auth_client(c.url, c.token, () => {});
    if (!account_cache.passkeys) {
        void _40031_unwrap(client.passkey.listUserPasskeys())
            .then((p) => { account_cache.passkeys = (p ?? []) as passkey_row[]; _20002_changed(); })
            .catch(() => { account_cache.passkeys = []; _20002_changed(); });
    }
    const current = _10005_input({ type: "password", autocomplete: "current-password" });
    const next = _10005_input({ type: "password", autocomplete: "new-password" });
    const change = _10002_button("Change password", I.lock, () =>
        _10009_busy(change, async () => {
            await _40031_unwrap(client.changePassword({ currentPassword: current.value, newPassword: next.value, revokeOtherSessions: true }));
            _10010_toast("Password changed; other sessions signed out");
        }), "gold");
    const add_key = _10002_button("Add passkey", I.finger, () =>
        _10009_busy(add_key, async () => {
            await _40031_unwrap(client.passkey.addPasskey({ name: navigator.platform || "passkey" }) as Promise<{ data: unknown; error: null }>);
            account_cache.passkeys = null;
            _20002_changed();
        }), "gold");
    const remove = _10002_button("Delete account", I.trash, () =>
        _10012_dialog("Delete account", (close) => {
            const password = _10005_input({ type: "password" });
            const go = _10002_button("Delete", I.trash, async () => {
                if (await _10009_busy(go, async () => { await _40031_unwrap(client.deleteUser({ password: password.value })); await _20007_disconnect(); })) close();
            }, "gold");
            return [h("p", null, "Your aliases and inboxes go with the account. Their addresses stay reserved for you."), _10004_field("Password", password), h("div", { class: "foot" }, _10002_button("Cancel", null, close), go)];
        }), "bad");
    const limits = app.me?.limits;
    return [
        h("div", { class: "head" }, h("h1", null, "Account")),
        h("div", { class: "card" }, h("div", { class: "addr" }, app.me?.user?.email ?? ""), limits ? h("p", { class: "muted small" }, `Up to ${limits.aliases} aliases, ${limits.destinations} inboxes and ${limits.sends_per_day} sent messages a day.`) : h("p", { class: "muted small" }, "Admin: no limits.")),
        h("div", { class: "card" }, h("h2", null, "Passkeys"),
            account_cache.passkeys === null ? h("p", { class: "muted" }, "Loading")
                : account_cache.passkeys.length === 0 ? h("p", { class: "muted" }, "No passkeys yet.")
                : h("div", { class: "list" }, account_cache.passkeys.map((p) => h("div", { class: "item" }, i(I.finger, "gold"),
                      h("div", { class: "body" }, h("div", { class: "addr" }, p.name || "passkey"), h("div", { class: "sub" }, `added ${new Date(p.createdAt).toISOString().slice(0, 10)}`)),
                      _10003_icon_button(I.trash, "Delete", (e) => _10009_busy(e.currentTarget as HTMLElement, async () => { await _40031_unwrap(client.passkey.deletePasskey({ id: p.id })); account_cache.passkeys = null; _20002_changed(); }), "sm bad")))),
            add_key),
        h("div", { class: "card" }, h("h2", null, "Password"), h("div", { class: "grid2" }, _10004_field("Current", current), _10004_field("New", next)), change),
        h("div", { class: "card" }, h("h2", { class: "bad" }, "Danger"), remove),
    ];
}

function _10057_settings_page(): child {
    const s = app.settings;
    return [
        h("div", { class: "head" }, h("h1", null, "Settings")),
        h("div", { class: "card" },
            _10007_check("Copy new aliases", s.copy_alias, (v) => void _20008_save_settings({ copy_alias: v }), "Puts each new alias on the clipboard."),
            app.mode === "popup" ? _10007_check("Button in email fields", s.show_create_button, (v) => void _20008_save_settings({ show_create_button: v }), "A create button inside email inputs on websites.") : null,
            app.backend?.kind === "cloudflare" ? _10007_check("Hide other rules", s.rule_filter, (v) => void _20008_save_settings({ rule_filter: v }), "Only show rules made with mail-alias.") : null,
        ),
        h("div", { class: "card" },
            h("h2", null, "Connection"),
            h("p", { class: "small mono-break" }, app.connection?.kind === "worker" ? `${app.connection.url} \u00b7 ${app.connection.account ? "account" : "admin token"}` : "Cloudflare Email Routing"),
            app.info ? h("p", { class: "small muted" }, `Worker mail-alias ${app.info.version}`) : null,
            _10002_button("Sign out", I.out, () => _20007_disconnect(), "bad"),
        ),
    ];
}

// ---------------------------------------------------------------- link pages (web)

const link_state: { done: boolean; message: string | null; error: string | null; started: string | null } = { done: false, message: null, error: null, started: null };

function _10071_link_card(title: string, body: child): HTMLElement {
    return h("div", { class: "center" }, h("div", { class: "card narrow" }, h("div", { class: "brand" }, h("div", { class: "logo" }, i(I.flare)), "MAIL ALIAS"), h("h1", null, title), body));
}

function _10072_once(key: string, action: () => Promise<string>) {
    if (link_state.started === key) return;
    link_state.started = key;
    action()
        .then((m) => { link_state.done = true; link_state.message = m; })
        .catch((e) => { link_state.error = _35004_message_of(e); })
        .finally(() => _10001_render());
}

function _10073_back_button(): HTMLElement {
    return _10002_button("Open the panel", I.back, () => { history.replaceState(null, "", "/"); link_state.started = null; _10001_render(); }, "gold");
}

/** Pages opened from emails and the extension: /verify-email, /verify-destination, /reset-password, /signed-in, /authorize. */
function _10070_link_view(): HTMLElement | null {
    const { path, params } = _35005_link_page();
    const token = params.get("token") ?? "";
    const origin = location.origin;
    const status = () => (link_state.error ? _10008_banner("bad", link_state.error) : link_state.done ? _10008_banner("ok", link_state.message, I.check) : h("p", { class: "muted" }, "Working"));
    if (path === "/verify-destination") {
        // A POST after a click, so link scanners can't confirm for someone.
        const go = _10002_button("Confirm this inbox", I.check, () =>
            _10009_busy(go, async () => {
                await _40001_http(`${origin}/api/verify-destination`, { method: "POST", json: { token } });
                link_state.done = true;
                link_state.message = "Inbox confirmed. Aliases deliver to it now.";
                _10001_render();
            }), "gold");
        return _10071_link_card("Confirm inbox", [link_state.done ? status() : go, _10073_back_button()]);
    }
    if (path === "/verify-email") {
        const go = _10002_button("Confirm my email", I.check, () =>
            _10009_busy(go, async () => {
                let session: string | null = null;
                await _40031_unwrap(_40030_auth_client(origin, null, (t) => (session = t)).verifyEmail({ query: { token } }));
                if (session) await _20006_connect({ kind: "worker", url: origin, token: session, account: true });
                link_state.done = true;
                link_state.message = "Email confirmed.";
                _10001_render();
            }), "gold");
        return _10071_link_card("Confirm email", [link_state.done ? status() : go, _10073_back_button()]);
    }
    if (path === "/reset-password") {
        const password = _10005_input({ type: "password", autocomplete: "new-password" });
        const go = _10002_button("Set password", I.lock, () =>
            _10009_busy(go, async () => {
                await _40031_unwrap(_40030_auth_client(origin, null, () => {}).resetPassword({ newPassword: password.value, token }));
                link_state.done = true;
                link_state.message = "Password set. Sign in with it now.";
                _10001_render();
            }), "gold");
        return _10071_link_card("New password", [link_state.done ? status() : [_10004_field("New password", password), go], _10073_back_button()]);
    }
    if (path === "/signed-in") {
        // After a magic link: the session cookie is traded for a bearer token once.
        _10072_once("signed-in", async () => {
            const r = await fetch(`${origin}/api/auth/get-session`, { credentials: "include" });
            const data = (await r.json()) as { session?: { token?: string } } | null;
            if (!data?.session?.token) throw new Error("The sign-in link didn't start a session");
            await _20006_connect({ kind: "worker", url: origin, token: data.session.token, account: true });
            history.replaceState(null, "", "/");
            return "Signed in";
        });
        return _10071_link_card("Signing in", [status()]);
    }
    if (path === "/authorize") {
        const redirect = params.get("redirect_uri") ?? "";
        const c = app.connection;
        if (!redirect) return _10071_link_card("Allow extension", _10008_banner("bad", "This link is missing its redirect."));
        if (!c || c.kind !== "worker" || !c.account) {
            return _10071_link_card("Allow extension", [_10008_banner("warn", "Sign in with your account first, then open the extension's sign-in again."), _10073_back_button()]);
        }
        const deny = _10002_button("Deny", I.x, () => location.replace(`${redirect}#error=access_denied`));
        const allow = _10002_button("Allow", I.check, () =>
            _10009_busy(allow, async () => {
                const r = await _40001_http<api.new_session>(`${c.url}/api/v1/sessions`, { method: "POST", json: { redirect_uri: redirect }, headers: { Authorization: `Bearer ${c.token}` } });
                location.replace(`${redirect}#token=${encodeURIComponent(r.token)}`);
            }), "gold");
        return _10071_link_card("Allow extension", [h("p", null, "The mail-alias extension asks to manage the aliases of ", h("span", { class: "gold" }, app.me?.user?.email ?? "your account"), ". It gets a session of its own."), h("div", { class: "foot" }, deny, allow)]);
    }
    return null;
}
