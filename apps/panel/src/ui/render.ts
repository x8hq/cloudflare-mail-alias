// Layer 1: drawing the page again from `app`, and moving between pages.

import { app } from "../state";

export function _10014_current_page(): string {
    if (app.mode === "popup") return app.page;
    const first = location.pathname.split("/")[1] || "aliases";
    return first;
}

export function _10015_go(page: string) {
    if (app.mode === "popup") app.page = page;
    else history.pushState(null, "", `/${page === "aliases" ? "" : page}`);
    _10001_render();
}

let root: HTMLElement;
let view: () => HTMLElement;

/** Remember where the panel goes and the function that builds what it shows. */
export function _10019_mount(el: HTMLElement, build: () => HTMLElement) {
    root = el;
    view = build;
    window.addEventListener("popstate", () => _10001_render());
}

export function _10001_render() {
    if (!root) return;
    const scroll = window.scrollY;
    const active = document.activeElement as HTMLInputElement | null;
    const focused = active?.id;
    const caret = focused && typeof active?.selectionStart === "number" ? [active.selectionStart, active.selectionEnd ?? active.selectionStart] : null;
    root.replaceChildren(view());
    if (focused) {
        const el = document.getElementById(focused) as HTMLInputElement | null;
        el?.focus();
        if (el && caret) el.setSelectionRange(caret[0]!, caret[1]!);
    }
    window.scrollTo(0, scroll);
}
