// Layer 1: the frame around the pages, and which page to show. Each page
// has its own file in ui/.

import { _20007_disconnect, _20020_pages, app } from "./state";
import { _10056_account_page } from "./ui/account";
import { _10052_accounts_page } from "./ui/accounts";
import { _10040_aliases_page } from "./ui/aliases";
import { I, _10002_button, _10008_banner, type child, h, i } from "./ui/dom";
import { _10051_domains_page } from "./ui/domains";
import { _10055_import_page } from "./ui/import";
import { _10050_inboxes_page } from "./ui/inboxes";
import { _10053_keys_page } from "./ui/keys";
import { _10070_link_view } from "./ui/link_pages";
import { _10058_split_tabs, _10059_more_page } from "./ui/more";
import { _10014_current_page, _10015_go } from "./ui/render";
import { _10057_settings_page } from "./ui/settings";
import { _10030_login_view } from "./ui/sign_in";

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
    return app.me?.user?.email ?? "Admin Token";
}

function _10018_layout(current: string, content: child): HTMLElement {
    const pages = _20020_pages();
    const side = h(
        "aside",
        { class: "side" },
        h("div", { class: "brand" }, h("div", { class: "logo", "aria-hidden": "true" }), "Mail Alias"),
        h("nav", { class: "nav" }, pages.map((p) => _10016_nav_link(p, current))),
        h(
            "div",
            { class: "who" },
            h("div", { class: "small muted" }, app.connection?.kind === "worker" ? app.connection.url.replace(/^https?:\/\//, "") : "api.cloudflare.com"),
            h("div", { class: "small mono-break" }, _10017_who(), app.me?.role === "admin" && app.me.user ? h("span", { class: "chip gold" }, "Admin") : null),
            _10002_button("Sign Out", I.out, () => _20007_disconnect()),
        ),
    );
    const split = _10058_split_tabs(pages);
    const tab_pages = app.mode === "popup" ? pages.filter((p) => ["aliases", "inboxes", "keys", "settings"].includes(p.id)) : split.tabs;
    const tabs = h("nav", { class: "tabs" }, tab_pages.map((p) => _10016_nav_link(p, current)));
    if (app.mode === "web" && split.more.length) {
        const in_more = split.more.some((p) => p.id === current);
        tabs.append(_10016_nav_link({ id: "more", label: "More", icon: I.more }, in_more ? "more" : current));
    }
    return h("div", { class: "app" }, side, h("main", { class: "main" }, content), tabs);
}

export function _10020_view(): HTMLElement {
    if (app.mode === "web") {
        const link = _10070_link_view();
        if (link) return link;
    }
    if (!app.connection) return _10030_login_view();
    const current = _10014_current_page();
    const known = current === "more" || _20020_pages().some((p) => p.id === current);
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
        more: () => _10059_more_page(_20020_pages()),
    };
    const body: child[] = [];
    if (app.error) body.push(_10008_banner("bad", app.error));
    body.push(pages[page]!());
    return _10018_layout(page, body);
}
