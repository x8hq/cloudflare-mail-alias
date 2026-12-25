// Layer 1: the pages opened from emails and the extension.

import type * as api from "../../../worker/src/types";
import { _35004_message_of, _35005_link_page, _35006_is_https_url } from "../parsing";
import { _20006_connect, app } from "../state";
import { _40001_http, _40030_auth_client, _40031_unwrap } from "../tools";
import { I, _10002_button, _10004_field, _10005_input, _10008_banner, _10009_busy, type child, h, i } from "./dom";
import { _10001_render } from "./render";

const link_state: { done: boolean; message: string | null; error: string | null; started: string | null } = { done: false, message: null, error: null, started: null };

function _10071_link_card(title: string, body: child): HTMLElement {
    return h("div", { class: "center" }, h("div", { class: "card narrow" }, h("div", { class: "brand" }, h("div", { class: "logo", "aria-hidden": "true" }), "Mail Alias"), h("h1", null, title), body));
}

function _10072_once(key: string, action: () => Promise<string>) {
    if (link_state.started === key) return;
    link_state.started = key;
    _10074_reset();
    action()
        .then((m) => { link_state.done = true; link_state.message = m; })
        .catch((e) => { link_state.error = _35004_message_of(e); })
        .finally(() => _10001_render());
}

/** Each page starts clean, without the result of the one before. */
function _10074_reset() {
    link_state.done = false;
    link_state.message = null;
    link_state.error = null;
}

function _10073_back_button(): HTMLElement {
    return _10002_button("Open the Panel", I.back, () => { history.replaceState(null, "", "/"); link_state.started = null; _10074_reset(); _10001_render(); }, "gold");
}

/** Pages opened from emails and the extension: /verify-email, /verify-destination, /reset-password, /signed-in, /authorize. */
export function _10070_link_view(): HTMLElement | null {
    const { path, params } = _35005_link_page();
    const token = params.get("token") ?? "";
    const origin = location.origin;
    const status = () => (link_state.error ? _10008_banner("bad", link_state.error) : link_state.done ? _10008_banner("ok", link_state.message, I.check) : h("p", { class: "muted" }, "Working"));
    if (path === "/verify-destination") {
        // A POST after a click, so link scanners can't confirm for someone.
        const go = _10002_button("Confirm This Inbox", I.check, () =>
            _10009_busy(go, async () => {
                await _40001_http(`${origin}/api/verify-destination`, { method: "POST", json: { token } });
                link_state.done = true;
                link_state.message = "Inbox confirmed. Aliases deliver to it now.";
                _10001_render();
            }), "gold");
        return _10071_link_card("Confirm Inbox", [link_state.done ? status() : go, _10073_back_button()]);
    }
    if (path === "/verify-email") {
        const go = _10002_button("Confirm My Email", I.check, () =>
            _10009_busy(go, async () => {
                let session: string | null = null;
                await _40031_unwrap(_40030_auth_client(origin, null, (t) => (session = t)).verifyEmail({ query: { token } }));
                if (session) await _20006_connect({ kind: "worker", url: origin, token: session, account: true });
                link_state.done = true;
                link_state.message = "Email confirmed.";
                _10001_render();
            }), "gold");
        return _10071_link_card("Confirm Email", [link_state.done ? status() : go, _10073_back_button()]);
    }
    if (path === "/reset-password") {
        const password = _10005_input({ type: "password", autocomplete: "new-password" });
        const go = _10002_button("Set Password", I.lock, () =>
            _10009_busy(go, async () => {
                await _40031_unwrap(_40030_auth_client(origin, null, () => {}).resetPassword({ newPassword: password.value, token }));
                link_state.done = true;
                link_state.message = "Password set. Sign in with it now.";
                _10001_render();
            }), "gold");
        return _10071_link_card("New Password", [link_state.done ? status() : [_10004_field("New Password", password), go], _10073_back_button()]);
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
        return _10071_link_card("Signing In", [status()]);
    }
    if (path === "/authorize") {
        const redirect = params.get("redirect_uri") ?? "";
        const c = app.connection;
        if (!redirect) return _10071_link_card("Allow Extension", _10008_banner("bad", "This link is missing its redirect."));
        if (!c || c.kind !== "worker" || !c.account) {
            return _10071_link_card("Allow Extension", [_10008_banner("warn", "Sign in with your account first, then open the extension's sign-in again."), _10073_back_button()]);
        }
        // Deny goes to the redirect too, so nothing is offered until the Worker knows it.
        _10072_once(`authorize ${redirect}`, async () => {
            if (!_35006_is_https_url(redirect)) throw new Error("This app may not use accounts of this Worker");
            await _40001_http(`${c.url}/api/v1/sessions/check`, { method: "POST", json: { redirect_uri: redirect }, headers: { Authorization: `Bearer ${c.token}` } });
            return "";
        });
        if (!link_state.done) return _10071_link_card("Allow Extension", [status(), _10073_back_button()]);
        const deny = _10002_button("Deny", I.x, () => location.replace(`${redirect}#error=access_denied`));
        const allow = _10002_button("Allow", I.check, () =>
            _10009_busy(allow, async () => {
                const r = await _40001_http<api.new_session>(`${c.url}/api/v1/sessions`, { method: "POST", json: { redirect_uri: redirect }, headers: { Authorization: `Bearer ${c.token}` } });
                location.replace(`${redirect}#token=${encodeURIComponent(r.token)}`);
            }), "gold");
        return _10071_link_card("Allow Extension", [h("p", null, "The mail-alias extension asks to manage the aliases of ", h("span", { class: "gold" }, app.me?.user?.email ?? "your account"), ". It gets a session of its own."), h("div", { class: "foot" }, deny, allow)]);
    }
    return null;
}
