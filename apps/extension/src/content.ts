// Content script: the create button inside email fields, and the alerts the
// background shows. Plain DOM in a closed shadow root, so page styles can't
// reach in and page scripts can't click it. The look: square, dark gold.

import { DEFAULT_SETTINGS, KEYS, type settings } from "../../panel/src/store";

type state = "idle" | "loading" | "ok" | "bad";

const EMAIL_INPUT = 'input[type="email"], input[autocomplete~="email" i]';
const MAX_SIZE = 28;
const MIN_SIZE = 20;
const RESULT_MS = 3000;
const LABEL = "Create alias for this site";

// Font Awesome 6 Free Solid (CC BY 4.0) paths, drawn as SVG: the page has no icon font.
const ICONS: Record<state, { box: string; path: string }> = {
    idle: { box: "0 0 512 512", path: "M256 64C150 64 64 150 64 256s86 192 192 192c17.7 0 32 14.3 32 32s-14.3 32-32 32C114.6 512 0 397.4 0 256S114.6 0 256 0S512 114.6 512 256l0 32c0 53-43 96-96 96c-29.3 0-55.6-13.2-73.2-33.9C320 371.1 289.5 384 256 384c-70.7 0-128-57.3-128-128s57.3-128 128-128c27.9 0 53.7 8.9 74.7 24.1c5.7-5 13.1-8.1 21.3-8.1c17.7 0 32 14.3 32 32l0 80 0 32c0 17.7 14.3 32 32 32s32-14.3 32-32l0-32c0-106-86-192-192-192zm64 192a64 64 0 1 0 -128 0 64 64 0 1 0 128 0z" },
    loading: { box: "0 0 512 512", path: "M222.7 32.1c5 16.9-4.6 34.8-21.5 39.8C121.8 95.6 64 169.1 64 256c0 106 86 192 192 192s192-86 192-192c0-86.9-57.8-160.4-137.1-184.1c-16.9-5-26.6-22.9-21.5-39.8s22.9-26.6 39.8-21.5C434.9 42.1 512 140 512 256c0 141.4-114.6 256-256 256S0 397.4 0 256C0 140 77.1 42.1 182.9 10.6c16.9-5 34.8 4.6 39.8 21.5z" },
    ok: { box: "0 0 448 512", path: "M438.6 105.4c12.5 12.5 12.5 32.8 0 45.3l-256 256c-12.5 12.5-32.8 12.5-45.3 0l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0L160 338.7 393.4 105.4c12.5-12.5 32.8-12.5 45.3 0z" },
    bad: { box: "0 0 512 512", path: "M256 32c14.2 0 27.3 7.5 34.5 19.8l216 368c7.3 12.4 7.3 27.7 .2 40.1S486.3 480 472 480L40 480c-14.3 0-27.6-7.7-34.7-20.1s-7-27.8 .2-40.1l216-368C228.7 39.5 241.8 32 256 32zm0 128c-13.3 0-24 10.7-24 24l0 112c0 13.3 10.7 24 24 24s24-10.7 24-24l0-112c0-13.3-10.7-24-24-24zm32 224a32 32 0 1 0 -64 0 32 32 0 1 0 64 0z" },
};

const HOST: Record<string, string> = {
    all: "initial",
    position: "fixed",
    "z-index": "2147483647",
    display: "block",
    margin: "0",
    padding: "0",
    border: "0",
    opacity: "1",
    visibility: "visible",
    transform: "none",
    filter: "none",
    "clip-path": "none",
    "pointer-events": "auto",
};

const STYLES = `
button { all: unset; box-sizing: border-box; display: grid; place-items: center; width: var(--size); height: var(--size);
  background: #D4AF37; color: #0C0C0E; cursor: pointer; border: 2px solid #D4AF37; }
button:hover { background: #F0CF68; border-color: #F0CF68; }
button:focus-visible { outline: 2px solid #F0CF68; outline-offset: 2px; }
button[data-state="loading"] { cursor: progress; }
button[data-state="ok"] { background: #7FBF7A; border-color: #7FBF7A; }
button[data-state="bad"] { background: #E0625A; border-color: #E0625A; }
svg { width: 60%; height: 60%; fill: currentColor; }
button[data-state="loading"] svg { animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.alerts { position: fixed; right: 16px; top: 16px; display: flex; flex-direction: column; gap: 8px; max-width: 360px; }
.alert { background: #141418; color: #ECE8DF; border: 2px solid #D4AF37; padding: 10px 14px;
  font: 400 14px/20px "Space Mono", ui-monospace, monospace; word-break: break-all; }
.alert[data-kind="bad"] { border-color: #E0625A; }
.alert[data-kind="ok"] { border-color: #7FBF7A; }
`;

function _71001_svg(icon: { box: string; path: string }): string {
    return `<svg viewBox="${icon.box}" aria-hidden="true"><path d="${icon.path}"/></svg>`;
}

function _71002_host(tag: string): { host: HTMLElement; root: ShadowRoot; set: (k: string, v: string) => void } {
    const host = document.createElement(tag);
    const set = (k: string, v: string) => host.style.setProperty(k, v, "important");
    for (const [k, v] of Object.entries(HOST)) set(k, v);
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = STYLES;
    root.append(style);
    return { host, root, set };
}

// ---------------------------------------------------------------- alerts

const alerts = _71002_host("mail-alias-alerts");
const alert_box = document.createElement("div");
alert_box.className = "alerts";
alerts.root.append(alert_box);
alerts.set("top", "0");
alerts.set("right", "0");

export function _71010_show_alert(a: { id: number; kind: string; text: string; timeout?: number }) {
    if (!alerts.host.isConnected) document.documentElement.append(alerts.host);
    const el = document.createElement("div");
    el.className = "alert";
    el.dataset.kind = a.kind;
    el.dataset.id = String(a.id);
    el.setAttribute("role", "status");
    el.textContent = a.text;
    alert_box.append(el);
    if (a.timeout) setTimeout(() => el.remove(), a.timeout);
}

export function _71011_dismiss_alert(id: number) {
    alert_box.querySelector(`[data-id="${id}"]`)?.remove();
}

// ---------------------------------------------------------------- create button

/** Sets an input's value so framework-controlled inputs pick it up. */
function _71020_fill_input(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
}

function _71021_quick_create() {
    let s: settings = { ...DEFAULT_SETTINGS };
    let target: HTMLInputElement | null = null;
    let st: state = "idle";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const { host, root, set } = _71002_host("mail-alias-create");
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", LABEL);
    root.append(button);

    const set_state = (next: state, title = LABEL) => {
        st = next;
        button.dataset.state = next;
        button.title = title;
        button.innerHTML = _71001_svg(ICONS[next]);
    };
    set_state("idle");

    const position = () => {
        frame = 0;
        if (!target) return;
        const r = target.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return hide();
        const size = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.floor((r.height - 8) / 4) * 4));
        const inset = Math.max(4, (r.height - size) / 2);
        button.style.setProperty("--size", `${size}px`);
        set("top", `${r.top + (r.height - size) / 2}px`);
        set("left", `${r.right - size - inset}px`);
    };
    const schedule = () => {
        if (!frame) frame = requestAnimationFrame(position);
    };
    const show = (input: HTMLInputElement) => {
        target = input;
        if (!host.isConnected) document.documentElement.append(host);
        position();
        window.addEventListener("scroll", schedule, { capture: true, passive: true });
        window.addEventListener("resize", schedule, { passive: true });
    };
    function hide() {
        target = null;
        host.remove();
        window.removeEventListener("scroll", schedule, { capture: true });
        window.removeEventListener("resize", schedule);
    }
    const on_focus_in = (e: FocusEvent) => {
        const el = e.target;
        if (el instanceof HTMLInputElement && el.matches(EMAIL_INPUT) && !el.readOnly) show(el);
    };
    const on_focus_out = (e: FocusEvent) => {
        if (e.target === target && e.relatedTarget !== host) hide();
    };
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("blur", (e) => {
        if (e.relatedTarget !== target) hide();
    });
    button.addEventListener("click", async (e) => {
        // Only a real click by the user creates aliases.
        if (!e.isTrusted || st === "loading" || !target) return;
        const input = target;
        clearTimeout(timer);
        set_state("loading");
        let r: { success: boolean; alias?: string; message?: string };
        try {
            r = await chrome.runtime.sendMessage({ command: "create_alias" });
        } catch (error) {
            r = { success: false, message: String(error) };
        }
        if (r?.success && r.alias) {
            _71020_fill_input(input, r.alias);
            if (s.copy_alias) navigator.clipboard.writeText(r.alias).catch(() => {});
            set_state("ok", r.alias);
        } else {
            set_state("bad", r?.message ?? "Failed");
            _71010_show_alert({ id: Date.now(), kind: "bad", text: r?.message ?? "Failed", timeout: 5000 });
        }
        timer = setTimeout(() => set_state("idle"), RESULT_MS);
    });

    const enable = () => {
        document.addEventListener("focusin", on_focus_in, true);
        document.addEventListener("focusout", on_focus_out, true);
        const a = document.activeElement;
        if (a instanceof HTMLInputElement && a.matches(EMAIL_INPUT)) show(a);
    };
    const disable = () => {
        document.removeEventListener("focusin", on_focus_in, true);
        document.removeEventListener("focusout", on_focus_out, true);
        hide();
    };
    const apply = (next: settings) => {
        const was = s.show_create_button;
        s = next;
        if (s.show_create_button && !was) enable();
        else if (!s.show_create_button && was) disable();
    };
    void chrome.storage.local.get(KEYS.settings).then((r) => apply({ ...DEFAULT_SETTINGS, ...(r[KEYS.settings] as Partial<settings>) }));
    chrome.storage.onChanged.addListener((changes, area) => {
        const c = changes[KEYS.settings];
        if (area === "local" && c) apply({ ...DEFAULT_SETTINGS, ...(c.newValue as Partial<settings>) });
    });
}

// ---------------------------------------------------------------- wiring

declare global {
    interface Window {
        mail_alias_loaded?: boolean;
    }
}

if (!window.mail_alias_loaded) {
    window.mail_alias_loaded = true;
    _71021_quick_create();
    chrome.runtime.onMessage.addListener((message, _sender, respond) => {
        switch (message?.command) {
            case "ping":
                respond(true);
                break;
            case "copy_text":
                navigator.clipboard.writeText(message.text).then(() => respond(true), () => respond(false));
                return true;
            case "show_alert":
                _71010_show_alert(message.alert);
                respond(true);
                break;
            case "dismiss_alert":
                _71011_dismiss_alert(message.id);
                respond(true);
                break;
        }
        return undefined;
    });
}
