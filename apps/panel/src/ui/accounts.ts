// Layer 1: the accounts page (admins only).

import type * as api from "../../../worker/src/types";
import { _35004_message_of } from "../parsing";
import { _20002_changed, app } from "../state";
import { I, _10003_icon_button, _10009_busy, _10010_toast, type child, h, i } from "./dom";

const accounts_cache: { users: api.user[] | null } = { users: null };

export function _10052_accounts_page(): child {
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
            u.role === "admin" ? h("span", { class: "chip gold" }, "Admin") : null,
            !u.email_verified ? h("span", { class: "chip warn" }, "Unconfirmed") : null,
            u.banned ? h("span", { class: "chip bad" }, "Suspended") : null,
            u.id !== app.me?.user?.id
                ? [
                      _10003_icon_button(I.shield, u.role === "admin" ? "Make User" : "Make Admin", (e) => _10009_busy(e.currentTarget as HTMLElement, () => update(u, { role: u.role === "admin" ? "user" : "admin" })), u.role === "admin" ? "sm gold" : "sm"),
                      _10003_icon_button(I.ban, u.banned ? "Unsuspend" : "Suspend", (e) => _10009_busy(e.currentTarget as HTMLElement, () => update(u, { banned: !u.banned })), u.banned ? "sm bad" : "sm"),
                  ]
                : h("span", { class: "chip" }, "You"),
        ),
    );
    return [
        h("div", { class: "head" }, h("h1", null, "Accounts"), _10003_icon_button(I.reload, "Reload", () => { accounts_cache.users = null; _20002_changed(); }, "")),
        rows.length ? h("div", { class: "list" }, rows) : h("div", { class: "list" }, h("div", { class: "empty" }, i(I.users), "No Accounts Yet")),
    ];
}
