// Layer 3: parsing for the panel. Pure helpers: URLs, times, sorting and
// filtering. Address generation itself is shared with the Worker
// (apps/worker/src/parsing.ts).

import type { alias } from "./tools";

/**
 * What the user typed, as the Worker's base URL: adds https://, drops paths.
 * Plain http only for localhost.
 */
export function _35001_normalize_worker_url(input: string): string {
    const trimmed = input.trim();
    const has_scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
    const scheme = /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(trimmed) ? "http" : "https";
    const url = new URL(has_scheme ? trimmed : `${scheme}://${trimmed}`);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
        throw new Error("The Worker URL must use https");
    }
    return url.origin;
}

/** "3 min ago", "2 d ago", or a date. */
export function _35002_time_ago(seconds: number | null): string {
    if (!seconds) return "never";
    const diff = Math.max(0, Date.now() / 1000 - seconds);
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
    if (diff < 30 * 86400) return `${Math.floor(diff / 86400)} d ago`;
    return new Date(seconds * 1000).toISOString().slice(0, 10);
}

export type sort_key = "newest" | "oldest" | "address" | "activity";

/** Aliases matching the search, sorted. */
export function _35003_filter_aliases(
    list: alias[],
    query: string,
    sort: sort_key,
    hide_external: boolean,
): alias[] {
    const q = query.trim().toLowerCase();
    const out = list.filter(
        (a) =>
            (!hide_external || !a.external) &&
            (!q || a.address.includes(q) || a.description.toLowerCase().includes(q) || a.destination.includes(q)),
    );
    const by: Record<sort_key, (x: alias, y: alias) => number> = {
        newest: (x, y) => y.order - x.order,
        oldest: (x, y) => x.order - y.order,
        address: (x, y) => x.address.localeCompare(y.address),
        activity: (x, y) => (y.stats?.last_email_at ?? 0) - (x.stats?.last_email_at ?? 0),
    };
    return out.sort(by[sort]);
}

/** The error message of anything thrown. */
export function _35004_message_of(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** The page path the panel was opened on, and its query. */
export function _35005_link_page(): { path: string; params: URLSearchParams } {
    return { path: location.pathname, params: new URLSearchParams(location.search) };
}

/** Whether `value` is an https URL (never javascript: or the like). */
export function _35006_is_https_url(value: string): boolean {
    try {
        return new URL(value).protocol === "https:";
    } catch {
        return false;
    }
}
