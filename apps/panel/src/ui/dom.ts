// Layer 1: icons and DOM helpers: `h()` builds elements, the rest are the
// controls, toasts and dialogs every page uses. Icons are Font Awesome escapes.

import { _35004_message_of } from "../parsing";

export const I = {
    at: "\uf1fa",
    plus: "+",
    trash: "\uf1f8",
    pen: "\uf304",
    copy: "\uf0c5",
    search: "\uf002",
    gear: "\uf013",
    globe: "\uf0ac",
    inbox: "\uf01c",
    users: "\uf0c0",
    key: "\uf084",
    user: "\uf007",
    out: "\uf2f5",
    check: "\uf00c",
    x: "\uf00d",
    on: "\uf205",
    off: "\uf204",
    import: "\uf56f",
    shield: "\uf3ed",
    reload: "\uf2f9",
    alert: "\uf06a",
    finger: "\uf577",
    link: "\uf0c1",
    send: "\uf1d8",
    ban: "\uf05e",
    cloud: "\uf0c2",
    server: "\uf233",
    chart: "\ue473",
    back: "\uf060",
    next: "\uf054",
    more: "\uf141",
    wand: "\ue2ca",
    lock: "\uf023",
} as const;

export type child = Node | string | number | null | undefined | false | child[];

type props = Record<string, unknown> & { class?: string };

export function h(tag: string, p: props | null = null, ...children: child[]): HTMLElement {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(p ?? {})) {
        if (value === undefined || value === null || value === false) continue;
        if (key.startsWith("on") && typeof value === "function") {
            el.addEventListener(key.slice(2), value as EventListener);
        } else if (key === "class") el.className = String(value);
        else if (key in el && key !== "list") (el as unknown as Record<string, unknown>)[key] = value;
        else el.setAttribute(key, value === true ? "" : String(value));
    }
    const add = (c: child) => {
        if (Array.isArray(c)) c.forEach(add);
        else if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
    };
    children.forEach(add);
    return el;
}

export const i = (code: string, extra = "") => h("span", { class: `i ${extra}`.trim(), "aria-hidden": "true" }, code);

export function _10002_button(label: string, icon: string | null, onclick: (e: Event) => unknown, cls = ""): HTMLElement {
    return h("button", { type: "button", class: `btn ${cls}`.trim(), onclick }, icon ? i(icon) : null, label);
}

export function _10003_icon_button(icon: string, title: string, onclick: (e: Event) => unknown, cls = "sm"): HTMLElement {
    return h("button", { type: "button", class: `btn sq ${cls}`.trim(), title, "aria-label": title, onclick }, i(icon));
}

export function _10004_field(label: string, input: HTMLElement, hint?: string): HTMLElement {
    return h("label", { class: "field" }, h("span", null, label), input, hint ? h("small", null, hint) : null);
}

export function _10005_input(p: props = {}): HTMLInputElement {
    return h("input", { autocomplete: "off", spellcheck: false, ...p }) as HTMLInputElement;
}

export function _10006_select(options: [string, string][], value: string, onchange?: (v: string) => void): HTMLSelectElement {
    const el = h(
        "select",
        { onchange: onchange ? (e: Event) => onchange((e.target as HTMLSelectElement).value) : undefined },
        options.map(([v, label]) => h("option", { value: v, selected: v === value }, label)),
    ) as HTMLSelectElement;
    el.value = value;
    return el;
}

export function _10007_check(label: string, checked: boolean, onchange: (v: boolean) => void, hint?: string): HTMLElement {
    return h(
        "label",
        { class: "check" },
        h("input", { type: "checkbox", checked, onchange: (e: Event) => onchange((e.target as HTMLInputElement).checked) }),
        h("span", null, label, hint ? h("div", { class: "small muted" }, hint) : null),
    );
}

export function _10008_banner(kind: "bad" | "warn" | "ok" | "gold", text: child, icon: string = I.alert): HTMLElement {
    return h("div", { class: `banner ${kind}` }, i(icon, kind === "gold" ? "gold" : kind), h("div", null, text));
}

/** Runs an action with the button busy; errors become a toast. */
export async function _10009_busy(button: HTMLElement | null, action: () => Promise<unknown>): Promise<boolean> {
    const b = button as HTMLButtonElement | null;
    if (b) b.disabled = true;
    try {
        await action();
        return true;
    } catch (error) {
        _10010_toast(_35004_message_of(error), true);
        return false;
    } finally {
        if (b) b.disabled = false;
    }
}

export function _10010_toast(text: string, bad = false) {
    let box = document.querySelector(".toasts");
    if (!box) {
        box = h("div", { class: "toasts", role: "status" });
        document.body.append(box);
    }
    const t = h("div", { class: `toast ${bad ? "bad" : ""}` }, i(bad ? I.alert : I.check, bad ? "bad" : "gold"), text);
    box.append(t);
    setTimeout(() => t.remove(), bad ? 6000 : 3000);
}

export async function _10011_copy(text: string) {
    try {
        await navigator.clipboard.writeText(text);
        _10010_toast(`Copied ${text}`);
    } catch {
        _10010_toast("Could not copy", true);
    }
}

/** A modal dialog; `build` gets a close function. */
export function _10012_dialog(title: string, build: (close: () => void) => child): void {
    const d = h("dialog") as HTMLDialogElement;
    const close = () => {
        d.close();
        d.remove();
    };
    d.addEventListener("cancel", (e) => {
        e.preventDefault();
        close();
    });
    d.append(h("div", null, h("h2", { class: "gold" }, title), build(close)));
    document.body.append(d);
    d.showModal();
}

export function _10013_confirm(title: string, text: string, label: string, action: () => Promise<unknown>) {
    _10012_dialog(title, (close) => {
        const go = _10002_button(label, I.trash, async () => {
            if (await _10009_busy(go, action)) close();
        }, "gold");
        return [h("p", null, text), h("div", { class: "foot" }, _10002_button("Cancel", null, close), go)];
    });
}
