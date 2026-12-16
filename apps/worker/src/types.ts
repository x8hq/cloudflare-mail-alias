// The HTTP API contract, shared with the panel and the extension (type-only
// imports). Keys are snake_case; times are Unix seconds.

import type { key_format } from "./parsing";

export const API_VERSION = 1;

export type api_info = {
    name: "mail-alias";
    version: string;
    api_version: number;
    accounts: { enabled: boolean; public_signups: boolean };
};

export type api_error = { error: { code: string; message: string } };

export type role = "admin" | "user";

export type limits = { aliases: number; destinations: number; sends_per_day: number };

export type me = {
    role: role;
    /** The signed-in account; null with the ADMIN_TOKEN. */
    user: { id: string; email: string; name: string } | null;
    /** Limits for this caller; null for admins. */
    limits: limits | null;
};

export type domain = { id: string; name: string; shared: boolean; created_at: number };

export type destination = { id: string; email: string; verified: boolean; created_at: number };

export type alias = {
    id: string;
    address: string;
    domain_id: string;
    destination: string;
    description: string;
    enabled: boolean;
    created_at: number;
    forwarded_count: number;
    blocked_count: number;
    sent_count: number;
    last_email_at: number | null;
};

export type user = {
    id: string;
    email: string;
    name: string;
    role: role;
    email_verified: boolean;
    banned: boolean;
    created_at: number;
};

export type create_domain = { name: string; shared?: boolean };
export type update_domain = { shared?: boolean };
export type create_destination = { email: string };
export type create_alias = { address: string; destination: string; description?: string; enabled?: boolean };
export type update_alias = Partial<Pick<alias, "destination" | "description" | "enabled">>;
export type update_user = { role?: role; banned?: boolean };

export type api_key = {
    id: string;
    name: string;
    start: string;
    destination: string;
    domain: string | null;
    format: key_format;
    created_at: number;
    last_used_at: number | null;
};
export type create_api_key = Pick<api_key, "name" | "destination" | "domain" | "format">;
export type new_api_key = { api_key: api_key; key: string };

export type create_session = { redirect_uri: string };
export type new_session = { token: string };
