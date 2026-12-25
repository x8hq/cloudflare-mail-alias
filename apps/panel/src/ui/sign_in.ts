// Layer 1: the sign-in page.

import type * as api from "../../../worker/src/types";
import { _35004_message_of } from "../parsing";
import { _20006_connect, app } from "../state";
import { _40011_worker_info, _40030_auth_client, _40031_unwrap, type alias } from "../tools";
import { I, _10002_button, _10004_field, _10005_input, _10009_busy, _10010_toast, h, i } from "./dom";
import { _10001_render } from "./render";

type login_state = { kind: "worker" | "cloudflare"; method: "account" | "token"; url: string; info: api.api_info | null; info_error: string | null };

const login: login_state = { kind: "worker", method: "account", url: "", info: null, info_error: null };

async function _10031_load_info(url: string) {
    login.url = url;
    login.info = null;
    login.info_error = null;
    try {
        login.info = await _40011_worker_info(url);
        if (!login.info.accounts.enabled) login.method = "token";
    } catch (error) {
        login.info_error = _35004_message_of(error);
    }
    _10001_render();
}

/** Account sign-in and sign-up on a Worker, through better-auth. */
async function _10032_account_session(url: string, act: (c: ReturnType<typeof _40030_auth_client>) => Promise<unknown>) {
    let token: string | null = null;
    const client = _40030_auth_client(url, null, (t) => (token = t));
    await act(client);
    if (!token) throw new Error("The Worker did not start a session");
    await _20006_connect({ kind: "worker", url, token, account: true });
}

declare const chrome: { runtime: { sendMessage<T>(m: unknown): Promise<T> } };

export function _10030_login_view(): HTMLElement {
    if (app.mode === "web" && !login.url) {
        login.url = location.origin;
        void _10031_load_info(location.origin);
    }
    const seg = h(
        "div",
        { class: "seg" },
        h("button", { type: "button", class: login.kind === "worker" ? "on" : "", onclick: () => { login.kind = "worker"; _10001_render(); } }, i(I.server), "Worker"),
        h("button", { type: "button", class: login.kind === "cloudflare" ? "on" : "", onclick: () => { login.kind = "cloudflare"; _10001_render(); } }, i(I.cloud), "Email Routing"),
    );
    const card = h("div", { class: "card narrow" }, h("div", { class: "brand" }, h("div", { class: "logo", "aria-hidden": "true" }), "Mail Alias"), seg);
    if (login.kind === "cloudflare") card.append(..._10033_cloudflare_login());
    else card.append(..._10034_worker_login());
    return h("div", { class: "center" }, card);
}

function _10033_cloudflare_login(): HTMLElement[] {
    const token = _10005_input({ type: "password", id: "cf-token", placeholder: "Cloudflare API Token" });
    const go = _10002_button("Connect", I.link, () =>
        _10009_busy(go, () => _20006_connect({ kind: "cloudflare", token: token.value.trim() })), "gold wide");
    return [
        h("p", { class: "muted small" }, "Each alias is an Email Routing rule in your Cloudflare account. The token needs Zone: Read, Email Routing Rules: Edit and Account: Email Routing Addresses: Read."),
        _10004_field("API Token", token),
        go,
    ];
}

function _10034_worker_login(): HTMLElement[] {
    const out: HTMLElement[] = [];
    const url = _10005_input({ id: "worker-url", value: login.url, placeholder: "flare.example.com" });
    url.addEventListener("change", () => void _10031_load_info(url.value));
    out.push(_10004_field("Worker URL", url, login.info_error ?? (login.info ? `mail-alias ${login.info.version}` : "")));
    if (login.info?.accounts.enabled) {
        out.push(
            h(
                "div",
                { class: "seg" },
                h("button", { type: "button", class: login.method === "account" ? "on" : "", onclick: () => { login.method = "account"; _10001_render(); } }, i(I.user), "Account"),
                h("button", { type: "button", class: login.method === "token" ? "on" : "", onclick: () => { login.method = "token"; _10001_render(); } }, i(I.key), "Admin Token"),
            ),
        );
    }
    if (login.method === "token" || !login.info?.accounts.enabled) {
        const token = _10005_input({ type: "password", id: "admin-token", placeholder: "ADMIN_TOKEN" });
        const go = _10002_button("Connect", I.link, () =>
            _10009_busy(go, () => _20006_connect({ kind: "worker", url: url.value, token: token.value.trim(), account: false })), "gold wide");
        out.push(_10004_field("Admin Token", token), go);
        return out;
    }
    if (app.mode === "popup") {
        const go = _10002_button("Sign In in a Window", I.user, () =>
            _10009_busy(go, async () => {
                const r = await chrome.runtime.sendMessage<{ success: boolean; message?: string }>({ command: "connect_worker_account", url: url.value });
                if (!r?.success) throw new Error(r?.message ?? "Sign-in failed");
                location.reload();
            }), "gold wide");
        out.push(h("p", { class: "muted small" }, "The Worker's panel opens; sign in there and allow the extension."), go);
        return out;
    }
    const email = _10005_input({ type: "email", id: "acc-email", autocomplete: "username", placeholder: "you@example.com" });
    const password = _10005_input({ type: "password", id: "acc-password", autocomplete: "current-password" });
    const sign_in = _10002_button("Sign In", I.lock, () =>
        _10009_busy(sign_in, () => _10032_account_session(url.value, (c) => _40031_unwrap(c.signIn.email({ email: email.value, password: password.value })))), "gold");
    const passkey = _10002_button("Passkey", I.finger, () =>
        _10009_busy(passkey, () => _10032_account_session(url.value, (c) => _40031_unwrap(c.signIn.passkey()))));
    const magic = _10002_button("Email Link", I.send, () =>
        _10009_busy(magic, async () => {
            await _40031_unwrap(_40030_auth_client(url.value, null, () => {}).signIn.magicLink({ email: email.value, callbackURL: "/signed-in" }));
            _10010_toast("If the account exists, a sign-in link is on its way");
        }));
    const forgot = _10002_button("Forgot Password", I.key, () =>
        _10009_busy(forgot, async () => {
            await _40031_unwrap(_40030_auth_client(url.value, null, () => {}).requestPasswordReset({ email: email.value, redirectTo: "/reset-password" }));
            _10010_toast("If the account exists, a reset link is on its way");
        }));
    const more = h("div", { class: "row2" }, forgot);
    out.push(_10004_field("Email", email), _10004_field("Password", password), h("div", { class: "actions" }, h("div", { class: "row3" }, sign_in, passkey, magic), more));
    if (login.info?.accounts.public_signups) {
        const sign_up = _10002_button("Create Account", I.plus, () =>
            _10009_busy(sign_up, async () => {
                const client = _40030_auth_client(url.value, null, () => {});
                await _40031_unwrap(client.signUp.email({ email: email.value, password: password.value, name: email.value.split("@")[0] ?? "" }));
                _10010_toast("Check your inbox to confirm the address");
            }));
        more.append(sign_up);
    }
    return out;
}
