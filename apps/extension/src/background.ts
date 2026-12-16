// Extension background: the context menu, the create button's requests and
// the account sign-in through the Worker's /authorize page.

import { _30022_generate_local_part } from "../../worker/src/parsing";
import { _35001_normalize_worker_url } from "../../panel/src/parsing";
import { KEYS, type alias_defaults, type connection } from "../../panel/src/store";
import { _40010_worker_backend, _40012_verify_worker, _40020_cloudflare_backend } from "../../panel/src/tools";

export type tab_message =
    | { command: "copy_text"; text: string }
    | { command: "show_alert"; alert: { id: number; kind: "info" | "ok" | "bad"; text: string; timeout?: number } }
    | { command: "dismiss_alert"; id: number };

const MENU_ID = "mail-alias-create";

async function _70001_send_tab(tab_id: number, message: tab_message): Promise<unknown> {
    return chrome.tabs.sendMessage(tab_id, message).catch(() => false);
}

/** Tabs opened before install have no content script yet; activeTab lets us add it. */
async function _70002_ensure_content_script(tab_id: number) {
    const ready = await chrome.tabs.sendMessage(tab_id, { command: "ping" }).then(() => true).catch(() => false);
    if (ready) return;
    const files = chrome.runtime.getManifest().content_scripts?.[0]?.js ?? [];
    await chrome.scripting.executeScript({ target: { tabId: tab_id }, files });
}

/** Creates an alias for `hostname` with the popup's saved defaults. */
export async function _70003_create_for_site(hostname: string): Promise<string> {
    const stored = await chrome.storage.local.get([KEYS.connection, KEYS.alias_defaults, KEYS.zone]);
    const c = stored[KEYS.connection] as connection | undefined;
    const d = (stored[KEYS.alias_defaults] as alias_defaults | undefined) ?? {};
    if (!c) throw new Error("Open mail alias and connect first");
    if (!d.destination) throw new Error("Create one alias in the popup first, to pick an inbox and domain");
    if (d.format === "custom" || d.prefix_format === "custom") throw new Error("Custom names can only be made in the popup");
    const backend = c.kind === "worker" ? _40010_worker_backend(c.url, c.token) : _40020_cloudflare_backend(c.token);
    const domains = await backend.list_domains();
    const zone = stored[KEYS.zone] as string | undefined;
    const domain = domains.find((x) => x.domain === d.domain) ?? domains.find((x) => x.zone_id === zone) ?? domains[0];
    if (!domain) throw new Error("No domain is available for aliases");
    const alias = await backend.create_alias({
        zone_id: domain.zone_id,
        address: `${_30022_generate_local_part({ ...d, hostname })}@${domain.domain}`,
        destination: d.destination,
        description: hostname,
    });
    return alias.address;
}

/** Signs in to a Worker with an account; the Worker's panel hands out a session. */
export async function _70004_connect_account(input: string): Promise<void> {
    const url = _35001_normalize_worker_url(input);
    const authorize = new URL("/authorize", url);
    authorize.searchParams.set("redirect_uri", chrome.identity.getRedirectURL());
    const result = await chrome.identity.launchWebAuthFlow({ url: authorize.toString(), interactive: true });
    const params = new URLSearchParams(result ? new URL(result).hash.slice(1) : "");
    const token = params.get("token");
    if (!token) throw new Error(!result || params.get("error") === "access_denied" ? "Sign-in was cancelled" : "The Worker didn't return a session");
    const error = await _40012_verify_worker(url, token);
    if (error) throw new Error(error);
    const c: connection = { kind: "worker", url, token, account: true };
    await chrome.storage.local.set({ [KEYS.connection]: c });
    await chrome.storage.local.remove(KEYS.zone);
}

const message_of = (e: unknown) => (e instanceof Error ? e.message : String(e));

chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({
        id: MENU_ID,
        title: "Create alias for this site",
        contexts: ["page", "editable"],
        documentUrlPatterns: ["https://*/*"],
    });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== MENU_ID || !info.pageUrl || tab?.id === undefined) return;
    const tab_id = tab.id;
    const loading = Date.now();
    await _70002_ensure_content_script(tab_id).catch(() => {});
    await _70001_send_tab(tab_id, { command: "show_alert", alert: { id: loading, kind: "info", text: "Creating alias" } });
    try {
        const address = await _70003_create_for_site(new URL(info.pageUrl).hostname);
        await _70001_send_tab(tab_id, { command: "dismiss_alert", id: loading });
        const copied = (await _70001_send_tab(tab_id, { command: "copy_text", text: address })) === true;
        await _70001_send_tab(tab_id, {
            command: "show_alert",
            alert: { id: Date.now(), kind: "ok", text: copied ? `${address} created and copied` : `${address} created`, timeout: 5000 },
        });
    } catch (error) {
        await _70001_send_tab(tab_id, { command: "dismiss_alert", id: loading });
        await _70001_send_tab(tab_id, { command: "show_alert", alert: { id: Date.now(), kind: "bad", text: message_of(error) } });
    }
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.command === "create_alias") {
        // The hostname comes from the sender, never from the page's message.
        const hostname = sender.url ? new URL(sender.url).hostname : undefined;
        if (!sender.tab || !hostname) {
            respond({ success: false, message: "Unknown page" });
            return;
        }
        _70003_create_for_site(hostname)
            .then((alias) => respond({ success: true, alias }))
            .catch((e) => respond({ success: false, message: message_of(e) }));
        return true;
    }
    if (message?.command === "connect_worker_account") {
        // Only the popup (an extension page, never a tab) may ask.
        if (sender.id !== chrome.runtime.id || sender.tab || typeof message.url !== "string") {
            respond({ success: false, message: "Not allowed" });
            return;
        }
        _70004_connect_account(message.url)
            .then(() => respond({ success: true }))
            .catch((e) => respond({ success: false, message: message_of(e) }));
        return true;
    }
    return undefined;
});
