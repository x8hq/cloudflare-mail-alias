// The extension popup: the same panel, kept in chrome.storage.

import { app, _20001_on_change, _20005_start } from "./state";
import { _50002_extension_storage } from "./store";
import { _10020_view } from "./ui";
import { _10001_render, _10019_mount } from "./ui/render";

declare const chrome: { tabs: { query(q: object): Promise<{ url?: string }[]> } };

document.body.classList.add("popup");
_10019_mount(document.getElementById("root")!, _10020_view);
_20001_on_change(_10001_render);
app.mode = "popup";

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
try {
    const url = tab?.url ? new URL(tab.url) : null;
    if (url?.protocol === "https:" || url?.protocol === "http:") app.hostname = url.hostname;
} catch {
    // Not a web page.
}
_10001_render();
await _20005_start(_50002_extension_storage(), "popup");
