// Layer 5: store. What the panel keeps on the device: the connection, the
// settings and the defaults for new aliases. localStorage on the web,
// chrome.storage.local in the extension (the background reads it too).

import type { address_format } from "../../worker/src/parsing";

export const KEYS = {
    connection: "mail_alias_connection",
    settings: "mail_alias_settings",
    alias_defaults: "mail_alias_defaults",
    zone: "mail_alias_zone",
} as const;

export type connection =
    | { kind: "cloudflare"; token: string }
    | { kind: "worker"; url: string; token: string; account: boolean };

export type settings = {
    /** Copy a new alias to the clipboard. */
    copy_alias: boolean;
    /** Extension: a create button inside email fields. */
    show_create_button: boolean;
    /** Email Routing: hide rules that weren't made with mail-alias. */
    rule_filter: boolean;
};

export const DEFAULT_SETTINGS: settings = { copy_alias: true, show_create_button: false, rule_filter: true };

export type alias_defaults = address_format & { domain?: string; destination?: string; custom_prefix?: string };

export type storage = {
    get<T>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
    remove(key: string): Promise<void>;
};

declare const chrome: {
    storage: {
        local: {
            get(key: string): Promise<Record<string, unknown>>;
            set(items: Record<string, unknown>): Promise<void>;
            remove(key: string): Promise<void>;
        };
    };
};

export function _50001_web_storage(): storage {
    return {
        get: async <T>(key: string) => {
            try {
                const raw = localStorage.getItem(key);
                return raw === null ? undefined : (JSON.parse(raw) as T);
            } catch {
                return undefined;
            }
        },
        set: async (key, value) => {
            try {
                localStorage.setItem(key, JSON.stringify(value));
            } catch {
                // Storage full or blocked: the panel still works for this visit.
            }
        },
        remove: async (key) => {
            try {
                localStorage.removeItem(key);
            } catch {
                // Nothing to do.
            }
        },
    };
}

export function _50002_extension_storage(): storage {
    return {
        get: async <T>(key: string) => (await chrome.storage.local.get(key))[key] as T | undefined,
        set: (key, value) => chrome.storage.local.set({ [key]: value }),
        remove: (key) => chrome.storage.local.remove(key),
    };
}

export async function _50003_load_settings(s: storage): Promise<settings> {
    return { ...DEFAULT_SETTINGS, ...(await s.get<Partial<settings>>(KEYS.settings)) };
}
