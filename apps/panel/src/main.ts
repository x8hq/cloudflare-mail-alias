// The web panel, served by the Worker.

import { app, _20001_on_change, _20005_start } from "./state";
import { _50001_web_storage } from "./store";
import { _10020_view } from "./ui";
import { _10041_create_dialog } from "./ui/aliases";
import { _10001_render, _10019_mount } from "./ui/render";

_10019_mount(document.getElementById("root")!, _10020_view);
_20001_on_change(_10001_render);
_10001_render();
void _20005_start(_50001_web_storage(), "web");

if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
}

// Shared to the installed panel (share_target): open "New alias" for that site.
const shared = new URLSearchParams(location.search);
const shared_url = shared.get("url") ?? shared.get("text")?.match(/https?:\/\/\S+/)?.[0];
if (shared_url) {
    history.replaceState(null, "", "/");
    try {
        app.hostname = new URL(shared_url).hostname;
        const wait = setInterval(() => {
            if (!app.loading && app.backend && app.domains.length) {
                clearInterval(wait);
                _10041_create_dialog();
            }
        }, 200);
        setTimeout(() => clearInterval(wait), 15000);
    } catch {
        // Not a URL.
    }
}
