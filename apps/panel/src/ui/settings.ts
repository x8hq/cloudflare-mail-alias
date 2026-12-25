// Layer 1: the settings page.

import { _20007_disconnect, _20008_save_settings, app } from "../state";
import type { alias } from "../tools";
import { I, _10002_button, _10007_check, type child, h } from "./dom";

export function _10057_settings_page(): child {
    const s = app.settings;
    return [
        h("div", { class: "head" }, h("h1", null, "Settings")),
        h("div", { class: "card" },
            _10007_check("Copy New Aliases", s.copy_alias, (v) => void _20008_save_settings({ copy_alias: v }), "Puts each new alias on the clipboard."),
            app.mode === "popup" ? _10007_check("Button in Email Fields", s.show_create_button, (v) => void _20008_save_settings({ show_create_button: v }), "A create button inside email inputs on websites.") : null,
            app.backend?.kind === "cloudflare" ? _10007_check("Hide Other Rules", s.rule_filter, (v) => void _20008_save_settings({ rule_filter: v }), "Only show rules made with mail-alias.") : null,
        ),
        h("div", { class: "card" },
            h("h2", null, "Connection"),
            h("p", { class: "small mono-break" }, app.connection?.kind === "worker" ? `${app.connection.url} \u00b7 ${app.connection.account ? "Account" : "Admin Token"}` : "Cloudflare Email Routing"),
            app.info ? h("p", { class: "small muted" }, `Worker mail-alias ${app.info.version}`) : null,
            _10002_button("Sign Out", I.out, () => _20007_disconnect(), "bad"),
        ),
    ];
}
