// Layer 1: the inboxes page.

import { _20002_changed, app } from "../state";
import {
    I,
    _10002_button,
    _10003_icon_button,
    _10004_field,
    _10005_input,
    _10009_busy,
    _10010_toast,
    _10012_dialog,
    _10013_confirm,
    type child,
    h,
    i,
} from "./dom";

export function _10050_inboxes_page(): child {
    const m = app.backend?.management;
    const add = m
        ? _10002_button("Add Inbox", I.plus, () =>
              _10012_dialog("Add Inbox", (close) => {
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
            h("span", { class: `chip ${d.verified ? "ok" : "warn"}` }, d.verified ? "Confirmed" : "Waiting"),
            m && !d.verified ? _10003_icon_button(I.send, "Send the Link Again", (e) => _10009_busy(e.currentTarget as HTMLElement, async () => { await m.resend_confirmation(d.id); _10010_toast("Sent"); })) : null,
            m ? _10003_icon_button(I.trash, "Remove", () => _10013_confirm("Remove Inbox", `Remove ${d.email}?`, "Remove", async () => {
                await m.remove_destination(d.id);
                app.destinations = app.destinations.filter((x) => x.id !== d.id);
                _20002_changed();
            }), "sm bad") : null,
        ),
    );
    return [
        h("div", { class: "head" }, h("h1", null, "Inboxes"), add),
        app.backend?.kind === "cloudflare" ? h("p", { class: "muted small" }, "Destination addresses are managed in the Cloudflare dashboard (Email Routing, Destination addresses).") : null,
        rows.length ? h("div", { class: "list" }, rows) : h("div", { class: "list" }, h("div", { class: "empty" }, i(I.inbox), "No Inboxes Yet")),
    ];
}
