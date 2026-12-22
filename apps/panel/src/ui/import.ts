// Layer 1: the import page (addy.io and SimpleLogin).

import { _20002_changed, _20010_load_all, app } from "../state";
import { _40040_fetch_addy, _40041_fetch_simplelogin, type imported_alias } from "../tools";
import { _10046_destination_select } from "./aliases";
import { I, _10002_button, _10004_field, _10005_input, _10009_busy, type child, h } from "./dom";

const import_state = { service: "addy" as "addy" | "simplelogin", aliases: [] as imported_alias[], running: false, done: 0, failed: 0 };

export function _10055_import_page(): child {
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
