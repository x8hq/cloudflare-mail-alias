// Layer 1: the API keys page.

import type { prefix_format } from "../../../worker/src/parsing";
import type * as api from "../../../worker/src/types";
import { _35002_time_ago, _35004_message_of } from "../parsing";
import { _20002_changed, app } from "../state";
import { _10046_destination_select } from "./aliases";
import {
    I,
    _10002_button,
    _10003_icon_button,
    _10004_field,
    _10005_input,
    _10006_select,
    _10008_banner,
    _10009_busy,
    _10010_toast,
    _10011_copy,
    _10012_dialog,
    _10013_confirm,
    type child,
    h,
    i,
} from "./dom";

const keys_cache: { keys: api.api_key[] | null } = { keys: null };

export function _10053_keys_page(): child {
    const m = app.backend!.management!;
    if (!keys_cache.keys) {
        void m.list_api_keys().then((k) => { keys_cache.keys = k; _20002_changed(); }).catch((e) => _10010_toast(_35004_message_of(e), true));
        return [h("div", { class: "head" }, h("h1", null, "API Keys")), h("div", { class: "empty" }, i(I.reload, "spin"), "Loading")];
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
            _10003_icon_button(I.trash, "Delete", () => _10013_confirm("Delete Key", `Delete ${k.name}? Tools using it stop working.`, "Delete", async () => {
                await m.delete_api_key(k.id);
                keys_cache.keys = keys_cache.keys!.filter((x) => x.id !== k.id);
                _20002_changed();
            }), "sm bad"),
        ),
    );
    return [
        h("div", { class: "head" }, h("h1", null, "API Keys"), _10002_button("New Key", I.plus, () => _10054_key_dialog(), "gold")),
        h("p", { class: "muted small" }, "Keys only create aliases, for password managers. In Bitwarden pick addy.io with server ", h("span", { class: "gold" }, `${origin}/api/addy`), " or SimpleLogin with ", h("span", { class: "gold" }, `${origin}/api/simplelogin`), "."),
        rows.length ? h("div", { class: "list" }, rows) : h("div", { class: "list" }, h("div", { class: "empty" }, i(I.key), "No Keys Yet")),
    ];
}

function _10054_key_dialog() {
    const m = app.backend!.management!;
    _10012_dialog("New API Key", (close) => {
        const name = _10005_input({ id: "key-name", placeholder: "Bitwarden" });
        const destination = _10046_destination_select(app.defaults.destination);
        const domain = _10006_select([["", "First Available"], ...app.domains.map((d) => [d.domain, d.domain] as [string, string])], "");
        const format = _10006_select([["characters", "Random Characters"], ["words", "Random Words"], ["domain", "Website Name"]], "characters");
        const prefix = _10006_select([["none", "No Prefix"], ["domain_without_extension", "site"], ["domain_with_extension", "site.com"], ["full_domain", "www.site.com"]], "none");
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
