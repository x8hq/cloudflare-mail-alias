// Layer 1: the domains page.

import { _20010_load_all, _20019_is_admin, app } from "../state";
import {
    I,
    _10002_button,
    _10003_icon_button,
    _10004_field,
    _10005_input,
    _10007_check,
    _10009_busy,
    _10012_dialog,
    _10013_confirm,
    type child,
    h,
    i,
} from "./dom";

export function _10051_domains_page(): child {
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
