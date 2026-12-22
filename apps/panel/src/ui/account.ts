// Layer 1: the page of the signed-in account.

import { _20002_changed, _20007_disconnect, app } from "../state";
import { _40030_auth_client, _40031_unwrap } from "../tools";
import {
    I,
    _10002_button,
    _10003_icon_button,
    _10004_field,
    _10005_input,
    _10009_busy,
    _10010_toast,
    _10012_dialog,
    type child,
    h,
    i,
} from "./dom";

type passkey_row = { id: string; name?: string | null; createdAt: string | Date };

const account_cache: { passkeys: passkey_row[] | null } = { passkeys: null };

export function _10056_account_page(): child {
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
