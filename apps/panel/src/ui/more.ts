// Layer 1: the pages that don't fit the bottom tabs of a phone.

import { type child, h, i, I } from "./dom";
import { _10015_go } from "./render";

type page = { id: string; label: string; icon: string };

/** Bottom tabs on phones: five fit, so more than five pages share a More tab. */
const TABS = 5;
const FIRST = ["aliases", "inboxes", "domains", "keys"];

/** The pages with a tab of their own, and the ones under More. */
export function _10058_split_tabs(pages: page[]): { tabs: page[]; more: page[] } {
    if (pages.length <= TABS) return { tabs: pages, more: [] };
    return { tabs: pages.filter((p) => FIRST.includes(p.id)), more: pages.filter((p) => !FIRST.includes(p.id)) };
}

export function _10059_more_page(pages: page[]): child {
    const rows = _10058_split_tabs(pages).more.map((p) =>
        h(
            "a",
            {
                class: "item",
                href: `/${p.id}`,
                onclick: (e: Event) => {
                    e.preventDefault();
                    _10015_go(p.id);
                },
            },
            i(p.icon, "gold"),
            h("div", { class: "body" }, h("div", { class: "addr" }, p.label)),
            i(I.next, "muted"),
        ),
    );
    return [h("div", { class: "head" }, h("h1", null, "More")), h("div", { class: "list" }, rows)];
}
