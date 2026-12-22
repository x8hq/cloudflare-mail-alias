// Layer 1: the aliases page and its dialogs.

import { ALIAS_FORMATS, PREFIX_FORMATS, type alias_format, type prefix_format } from "../../../worker/src/parsing";
import { _35002_time_ago, type sort_key } from "../parsing";
import {
    _20002_changed,
    _20009_save_defaults,
    _20010_load_all,
    _20012_choose_zone,
    _20013_visible_aliases,
    _20014_suggest_local_part,
    _20015_create_alias,
    _20016_update_alias,
    _20017_delete_alias,
    _20018_bulk,
    app,
} from "../state";
import type { alias_defaults } from "../store";
import type { alias } from "../tools";
import {
    I,
    _10002_button,
    _10003_icon_button,
    _10004_field,
    _10005_input,
    _10006_select,
    _10007_check,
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

export function _10040_aliases_page(): child {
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

export function _10046_destination_select(value?: string): HTMLSelectElement {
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
