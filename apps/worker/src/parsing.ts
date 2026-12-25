// Layer 3: parsing. Pure functions with no I/O: settings, addresses, alias
// names, reverse addresses, MIME headers, header rewriting, sender checks and
// the delivery summary text.

import { generate as random_words } from "random-words";
import { parse as parse_domain } from "tldts";

// ---------------------------------------------------------------- settings

export type limits = { aliases: number; destinations: number; sends_per_day: number };

export type settings = {
    public_signups: boolean;
    admin_emails: Set<string>;
    mail_from: string | null;
    trusted_origins: string[];
    extension_ids: Set<string>;
    limits: limits;
};

/** Split a comma-separated variable into trimmed, non-empty items. */
export function _30001_split_list(value: string | undefined): string[] {
    return (value ?? "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
}

/** A non-negative whole number from a variable, or the fallback. */
export function _30002_read_limit(value: string | undefined, fallback: number): number {
    const parsed = Number.parseInt(value ?? "", 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/** The variables settings are read from (a subset of the Worker's Env). */
export type settings_env = Partial<
    Record<
        | "AUTH_PUBLIC_SIGNUPS"
        | "ADMIN_EMAILS"
        | "MAIL_FROM"
        | "AUTH_TRUSTED_ORIGINS"
        | "AUTH_EXTENSION_IDS"
        | "MAX_ALIASES_PER_USER"
        | "MAX_DESTINATIONS_PER_USER"
        | "MAX_DAILY_SENDS_PER_USER",
        string
    >
>;

/** Deployment settings from the Worker's variables. */
export function _30003_read_settings(env: settings_env): settings {
    return {
        public_signups: env.AUTH_PUBLIC_SIGNUPS === "true",
        admin_emails: new Set(_30001_split_list(env.ADMIN_EMAILS).map((e) => e.toLowerCase())),
        mail_from: env.MAIL_FROM?.trim() || null,
        trusted_origins: _30001_split_list(env.AUTH_TRUSTED_ORIGINS),
        extension_ids: new Set(_30001_split_list(env.AUTH_EXTENSION_IDS)),
        limits: {
            aliases: _30002_read_limit(env.MAX_ALIASES_PER_USER, 100),
            destinations: _30002_read_limit(env.MAX_DESTINATIONS_PER_USER, 5),
            sends_per_day: _30002_read_limit(env.MAX_DAILY_SENDS_PER_USER, 50),
        },
    };
}

// ---------------------------------------------------------------- addresses

/** Lowercase hostname: labels of letters, digits and inner hyphens. */
export const DOMAIN_PATTERN =
    /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Alias local parts: letters, digits, dots, underscores, hyphens. "+" is for subaddressing. */
export const ALIAS_LOCAL_PART_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;

/** Mailboxes accounts can't create on shared domains (domain control checks, our own sender). */
export const RESERVED_LOCAL_PARTS = new Set([
    "abuse",
    "admin",
    "administrator",
    "hostmaster",
    "mailer-daemon",
    "mail-alias",
    "no-reply",
    "noreply",
    "postmaster",
    "root",
    "security",
    "ssladmin",
    "ssladministrator",
    "sslwebmaster",
    "webmaster",
]);

export function _30010_normalize_address(address: string): string {
    return address.trim().toLowerCase();
}

export function _30011_split_address(address: string): { local: string; domain: string } | null {
    const at = address.lastIndexOf("@");
    if (at <= 0 || at === address.length - 1) return null;
    return { local: address.slice(0, at), domain: address.slice(at + 1) };
}

/** The domain of an address, lowercase; empty when there is none. */
export function _30012_domain_of(address: string): string {
    return _30011_split_address(address.toLowerCase())?.domain ?? "";
}

/** Whether `domain` is `parent` or one of its subdomains. */
export function _30013_is_same_or_sub(domain: string, parent: string): boolean {
    return !!domain && !!parent && (domain === parent || domain.endsWith(`.${parent}`));
}

/** Split a recipient into the alias address and the subaddress tag (original case). */
export function _30014_parse_recipient(
    recipient: string,
): { address: string; tag: string | null } | null {
    const parts = _30011_split_address(recipient.trim());
    if (!parts) return null;
    const plus = parts.local.indexOf("+");
    const local = plus > 0 ? parts.local.slice(0, plus) : parts.local;
    return {
        address: _30010_normalize_address(`${local}@${parts.domain}`),
        tag: plus > 0 ? parts.local.slice(plus + 1) : null,
    };
}

/** Whether accounts may not create aliases with this local part. */
export function _30015_is_reserved(local: string, mail_from: string | null): boolean {
    const sender = mail_from ? _30060_parse_address_list(mail_from)[0] : undefined;
    const sender_local = sender ? _30011_split_address(sender.address)?.local.toLowerCase() : "";
    return RESERVED_LOCAL_PARTS.has(local) || (!!sender_local && local === sender_local);
}

// ---------------------------------------------------------------- alias names

export const ALIAS_FORMATS = ["characters", "words", "domain", "custom"] as const;
export type alias_format = (typeof ALIAS_FORMATS)[number];

export const PREFIX_FORMATS = [
    "none",
    "domain_without_extension",
    "domain_with_extension",
    "full_domain",
    "custom",
] as const;
export type prefix_format = (typeof PREFIX_FORMATS)[number];

/** How generated addresses are made up. */
export type address_format = {
    format?: alias_format;
    character_count?: number;
    word_count?: number;
    separator?: string;
    prefix_format?: prefix_format;
};

/** An API key's format: nobody types a custom name or prefix. */
export type key_format = Omit<address_format, "format" | "prefix_format"> & {
    format: Exclude<alias_format, "custom">;
    prefix_format?: Exclude<prefix_format, "custom">;
};

export type generate_options = address_format & { custom_prefix?: string; hostname?: string };

const CHARSET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function _30020_random_string(length: number, charset = CHARSET): string {
    if (charset.length === 0) return "";
    const values = crypto.getRandomValues(new Uint32Array(length));
    let out = "";
    for (const value of values) out += charset[value % charset.length];
    return out;
}

/** The prefix taken from a website hostname. */
export function _30021_hostname_prefix(hostname: string, format: prefix_format): string {
    const parsed = parse_domain(hostname);
    if (format === "domain_without_extension") return parsed.domainWithoutSuffix ?? "";
    if (format === "domain_with_extension") return parsed.domain ?? "";
    if (format === "full_domain") return parsed.hostname ?? hostname;
    return "";
}

/** The local part of a new alias. */
export function _30022_generate_local_part({
    format = "characters",
    character_count = 5,
    word_count = 2,
    separator = "_",
    prefix_format = "none",
    custom_prefix,
    hostname,
}: generate_options): string {
    let prefix = "";
    if (prefix_format === "custom" && custom_prefix) prefix = custom_prefix.trim();
    else if (hostname) prefix = _30021_hostname_prefix(hostname, prefix_format);
    if (prefix !== "" && format !== "domain") prefix = `${prefix}${separator}`;
    switch (format) {
        case "characters":
            return `${prefix}${_30020_random_string(character_count)}`.toLowerCase();
        case "words":
            return `${prefix}${random_words({ exactly: word_count, join: separator })}`.toLowerCase();
        case "domain":
            return prefix.toLowerCase();
        default:
            throw new Error("Invalid alias format");
    }
}

/** The first hostname in text, such as "Website: example.com. Generated by Bitwarden." */
export function _30023_hostname_in(text: string): string | undefined {
    return /(?:^|[\s(:/])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63})(?=$|[\s).,:/])/i
        .exec(text)?.[1]
        ?.toLowerCase();
}

// ---------------------------------------------------------------- reverse addresses
//
//   alias+bob=shop.com@example.com   readable form, for bob@shop.com
//   alias+=k3x9q2m7p4@example.com    short form with a stored key, used when the
//                                    readable form exceeds 64 characters

export const MAX_LOCAL_PART = 64;
export const KEY_LENGTH = 10;
const MIN_KEY_LENGTH = 6;

export type reverse_target = { kind: "address"; contact: string } | { kind: "key"; key: string };

/** Read the subaddress tag (after the alias's "+"); null for plain subaddresses. */
export function _30030_parse_reverse_tag(tag: string): reverse_target | null {
    if (tag.startsWith("=")) {
        const key = tag.slice(1).toLowerCase();
        return /^[a-z0-9]{6,32}$/.test(key) ? { kind: "key", key } : null;
    }
    const at = tag.lastIndexOf("=");
    if (at <= 0 || at === tag.length - 1) return null;
    const local = tag.slice(0, at);
    const domain = tag.slice(at + 1).toLowerCase();
    if (!/^[a-z0-9.-]+\.(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(domain)) return null;
    return { kind: "address", contact: `${local}@${domain}` };
}

/** The readable reverse address, or null if too long or not read back the same. */
export function _30031_readable_reverse(alias: string, contact: string): string | null {
    const a = _30011_split_address(alias);
    const c = _30011_split_address(contact);
    if (!a || !c) return null;
    const tag = `${c.local}=${c.domain.toLowerCase()}`;
    const local = `${a.local}+${tag}`;
    if (local.length > MAX_LOCAL_PART) return null;
    const back = _30030_parse_reverse_tag(tag);
    if (back?.kind !== "address" || back.contact.toLowerCase() !== contact.toLowerCase()) {
        return null;
    }
    return `${local}@${a.domain}`;
}

export function _30032_keyed_reverse(alias: string, key: string): string | null {
    const parts = _30011_split_address(alias);
    if (!parts) return null;
    const local = `${parts.local}+=${key}`;
    return local.length > MAX_LOCAL_PART ? null : `${local}@${parts.domain}`;
}

/** The key length that keeps alias+=<key>@domain within 64 characters; 0 if none fits. */
export function _30033_key_length_for(alias: string): number {
    const parts = _30011_split_address(alias);
    if (!parts) return 0;
    const room = MAX_LOCAL_PART - parts.local.length - 2;
    return room < MIN_KEY_LENGTH ? 0 : Math.min(room, KEY_LENGTH);
}

export function _30034_random_key(length = KEY_LENGTH): string {
    return _30020_random_string(length);
}

// ---------------------------------------------------------------- MIME
//
// Just enough RFC 5322 to rewrite headers while the body passes through as
// bytes (8-bit and binary bodies survive).

export type header = { name: string; value: string };
export type parsed_message = { headers: header[]; body: Uint8Array };
export type mailbox = { name: string; address: string };

const CRLF = "\r\n";

/** Where the header block ends (CRLF or bare LF). */
export function _30040_header_end(bytes: Uint8Array): { end: number; body_start: number } {
    for (let i = 0; i < bytes.length - 1; i += 1) {
        if (bytes[i] !== 10) continue;
        const end = i > 0 && bytes[i - 1] === 13 ? i - 1 : i;
        if (bytes[i + 1] === 10) return { end, body_start: i + 2 };
        if (bytes[i + 1] === 13 && bytes[i + 2] === 10) return { end, body_start: i + 3 };
    }
    return { end: bytes.length, body_start: bytes.length };
}

export function _30041_parse_message(bytes: Uint8Array): parsed_message {
    const { end, body_start } = _30040_header_end(bytes);
    const text = new TextDecoder().decode(bytes.subarray(0, end));
    const headers: header[] = [];
    for (const line of text.split(/\r?\n/)) {
        // A stray CR is not a line break, and the Email Service rejects it.
        const clean = line.replace(/\r/g, " ");
        const last = headers.at(-1);
        if (/^[ \t]/.test(clean) && last) {
            last.value += `${CRLF}${clean}`;
            continue;
        }
        const colon = clean.indexOf(":");
        if (colon <= 0) continue;
        headers.push({
            name: clean.slice(0, colon).trim(),
            value: clean.slice(colon + 1).trimStart(),
        });
    }
    return { headers, body: bytes.subarray(body_start) };
}

export function _30042_serialize_message({ headers, body }: parsed_message): Uint8Array {
    const head = new TextEncoder().encode(
        headers.map((h) => `${h.name}: ${h.value}`).join(CRLF) + CRLF + CRLF,
    );
    const out = new Uint8Array(head.length + body.length);
    out.set(head);
    out.set(body, head.length);
    return out;
}

export function _30043_get_header(headers: header[], name: string): string | undefined {
    const lower = name.toLowerCase();
    return headers.find((h) => h.name.toLowerCase() === lower)?.value;
}

export function _30044_get_headers(headers: header[], name: string): string[] {
    const lower = name.toLowerCase();
    return headers.filter((h) => h.name.toLowerCase() === lower).map((h) => h.value);
}

export function _30045_unfold(value: string): string {
    return value.replace(/\r?\n[ \t]+/g, " ");
}

const ENCODED_WORD = /=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi;

/** Bytes of one RFC 2047 encoded word; null if its base64 is broken. */
export function _30050_word_bytes(encoding: string, text: string): Uint8Array | null {
    let raw: string;
    if (encoding.toUpperCase() === "B") {
        try {
            raw = atob(text);
        } catch {
            return null;
        }
    } else {
        raw = text
            .replace(/_/g, " ")
            .replace(/=([0-9A-F]{2})/gi, (_, hex: string) =>
                String.fromCharCode(Number.parseInt(hex, 16)),
            );
    }
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function _30051_decode_bytes(charset: string, parts: Uint8Array[]): string {
    const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let offset = 0;
    for (const part of parts) {
        bytes.set(part, offset);
        offset += part.length;
    }
    try {
        return new TextDecoder(charset).decode(bytes);
    } catch {
        return new TextDecoder().decode(bytes);
    }
}

/**
 * Decode encoded words. Adjacent words with one charset are decoded together:
 * a character may be split across them.
 */
export function _30052_decode_words(value: string): string {
    let out = "";
    let last = 0;
    let group: { charset: string; bytes: Uint8Array[] } | null = null;
    const flush = () => {
        if (group) out += _30051_decode_bytes(group.charset, group.bytes);
        group = null;
    };
    for (const match of value.matchAll(ENCODED_WORD)) {
        const gap = value.slice(last, match.index);
        if (!(group !== null && gap.trim() === "")) {
            flush();
            out += gap;
        }
        last = match.index + match[0].length;
        const charset = (match[1] ?? "").toLowerCase();
        const bytes = _30050_word_bytes(match[2] ?? "", match[3] ?? "");
        if (!bytes) {
            flush();
            out += match[0];
            continue;
        }
        const current = group as { charset: string; bytes: Uint8Array[] } | null;
        if (current && current.charset === charset) current.bytes.push(bytes);
        else {
            flush();
            group = { charset, bytes: [bytes] };
        }
    }
    flush();
    return out + value.slice(last);
}

/** Quote a display name, encoding it when it isn't plain ASCII. */
export function _30053_encode_display_name(name: string): string {
    if (/^[\x20-\x7e]*$/.test(name)) return `"${name.replace(/(["\\])/g, "\\$1")}"`;
    const bytes = new TextEncoder().encode(name);
    return `=?UTF-8?B?${btoa(String.fromCharCode(...bytes))}?=`;
}

export function _30054_format_mailbox({ name, address }: mailbox): string {
    return name ? `${_30053_encode_display_name(name)} <${address}>` : address;
}

/** Parse `"Doe, Jane" <jane@x.com>, bob@y.com`; groups flattened, comments dropped. */
export function _30060_parse_address_list(value: string): mailbox[] {
    const input = _30045_unfold(value);
    const parts: string[] = [];
    let current = "";
    let quoted = false;
    let angle = 0;
    let comment = 0;
    for (let i = 0; i < input.length; i += 1) {
        const c = input[i]!;
        if (quoted) {
            current += c;
            if (c === "\\") current += input[++i] ?? "";
            else if (c === '"') quoted = false;
        } else if (comment > 0) {
            if (c === "(") comment += 1;
            else if (c === ")") comment -= 1;
        } else if (c === '"') {
            quoted = true;
            current += c;
        } else if (c === "(") {
            comment = 1;
        } else if (c === "<") {
            angle += 1;
            current += c;
        } else if (c === ">") {
            angle = Math.max(0, angle - 1);
            current += c;
        } else if ((c === "," || c === ";") && angle === 0) {
            parts.push(current);
            current = "";
        } else if (c === ":" && angle === 0) {
            current = "";
        } else {
            current += c;
        }
    }
    parts.push(current);
    const out: mailbox[] = [];
    for (const part of parts) {
        const text = part.trim();
        if (!text) continue;
        const match = /^(.*)<([^<>]*)>$/.exec(text);
        const address = (match ? match[2]! : text).trim();
        if (!address.includes("@")) continue;
        const raw_name = match ? match[1]!.trim() : "";
        const name = _30052_decode_words(
            raw_name.replace(/^"(.*)"$/, "$1").replace(/\\(.)/g, "$1"),
        ).trim();
        out.push({ name, address });
    }
    return out;
}

/** All mailboxes in every header of this name. */
export function _30061_mailboxes(headers: header[], name: string): mailbox[] {
    return _30044_get_headers(headers, name).flatMap(_30060_parse_address_list);
}

// ---------------------------------------------------------------- header rewriting
//
// Only allowlisted headers survive: what mail clients need to show and thread
// a message. Traces, signatures, authentication results and vendor headers go.

export const ALIAS_HEADER = "X-Mail-Alias";

const PASS_THROUGH = new Set([
    "subject",
    "date",
    "message-id",
    "in-reply-to",
    "references",
    "mime-version",
    "content-type",
    "content-transfer-encoding",
    "content-disposition",
    "content-language",
    "content-id",
    "content-description",
    "thread-index",
    "thread-topic",
    "importance",
    "priority",
]);

const PASS_THROUGH_INBOUND = new Set([
    "list-id",
    "list-unsubscribe",
    "list-unsubscribe-post",
    "list-help",
    "list-subscribe",
    "list-post",
    "list-owner",
    "list-archive",
    "auto-submitted",
    "precedence",
]);

const LIST_URI_HEADERS = new Set([
    "list-unsubscribe",
    "list-subscribe",
    "list-post",
    "list-help",
    "list-owner",
    "list-archive",
]);

const MESSAGE_ID = /<[^<>\s]+>/g;
const LABEL_SUFFIX = /\s*\([^()]*\bat\b[^()]*\)$/;

export function _30070_message_ids_in(value: string): string[] {
    return value.match(MESSAGE_ID) ?? [];
}

/** Every ID In-Reply-To and References point at. */
export function _30071_referenced_ids(headers: header[]): string[] {
    return [
        ..._30044_get_headers(headers, "In-Reply-To"),
        ..._30044_get_headers(headers, "References"),
    ].flatMap(_30070_message_ids_in);
}

/** Keep only the http(s) entries of a list header; null if none remain. */
export function _30072_without_mailto(value: string): string | null {
    const entries = value.match(/<[^<>]*>/g);
    if (!entries) return value;
    const kept = entries.filter((entry) => !/^<\s*mailto:/i.test(entry));
    return kept.length > 0 ? kept.join(", ") : null;
}

export function _30073_pass_through(
    headers: header[],
    options: { extra?: Set<string>; ids?: Map<string, string> } = {},
): header[] {
    return headers.flatMap((h) => {
        const name = h.name.toLowerCase();
        if (!PASS_THROUGH.has(name) && !options.extra?.has(name)) return [];
        if (LIST_URI_HEADERS.has(name)) {
            const value = _30072_without_mailto(h.value);
            return value === null ? [] : [{ name: h.name, value }];
        }
        const ids = options.ids;
        if (ids && (name === "in-reply-to" || name === "references")) {
            return [{ name: h.name, value: h.value.replace(MESSAGE_ID, (id) => ids.get(id) ?? id) }];
        }
        return [h];
    });
}

export async function _30074_map_address_header(
    headers: header[],
    name: string,
    map: (m: mailbox) => Promise<mailbox | null>,
): Promise<header | null> {
    const mapped = (await Promise.all(_30061_mailboxes(headers, name).map(map))).filter(
        (m): m is mailbox => m !== null,
    );
    if (mapped.length === 0) return null;
    return { name, value: mapped.map(_30054_format_mailbox).join(", ") };
}

/** "Bob (bob at shop.com)": who wrote, without a clickable real address. */
export function _30075_contact_label({ name, address }: mailbox): string {
    const readable = address.replace("@", " at ");
    return name ? `${name} (${readable})` : readable;
}

/** The From of a message, or the envelope sender without one. */
export function _30076_sender_of(headers: header[], envelope_from: string): mailbox {
    return (
        _30061_mailboxes(headers, "From")[0] ?? {
            name: "",
            address: envelope_from || "unknown@invalid",
        }
    );
}

/** From, Reply-To, To and Cc addresses, lowercase, each once. */
export function _30077_correspondents(headers: header[], envelope_from: string): string[] {
    const all = [
        _30076_sender_of(headers, envelope_from).address,
        ...["Reply-To", "To", "Cc"].flatMap((n) => _30061_mailboxes(headers, n).map((m) => m.address)),
    ];
    return [...new Set(all.map((a) => a.toLowerCase()))];
}

/**
 * Incoming mail for the owner: senders and other recipients become reverse
 * addresses, so replies go out through the alias.
 */
export async function _30078_rewrite_inbound(
    message: parsed_message,
    options: {
        alias: string;
        envelope_from: string;
        to_reverse: (contact: string) => Promise<string | null>;
        /** Used when the message has none: the Email Service refuses mail without one. */
        message_id: string;
        message_ids?: Map<string, string>;
    },
): Promise<parsed_message> {
    const { headers } = message;
    const alias = options.alias.toLowerCase();
    const reverse = async (m: mailbox): Promise<mailbox | null> => {
        if (m.address.toLowerCase() === alias) return m;
        const address = await options.to_reverse(m.address);
        return address ? { name: _30075_contact_label(m), address } : null;
    };
    const sender = _30076_sender_of(headers, options.envelope_from);
    const from = (await reverse(sender)) ?? {
        name: _30075_contact_label(sender),
        address: options.alias,
    };
    const out: header[] = [{ name: "From", value: _30054_format_mailbox(from) }];
    for (const name of ["Reply-To", "To", "Cc"]) {
        const h = await _30074_map_address_header(headers, name, reverse);
        if (h) out.push(h);
    }
    const has_id = !!_30043_get_header(headers, "Message-ID")?.trim();
    if (!has_id) out.push({ name: "Message-ID", value: options.message_id });
    out.push(
        ..._30073_pass_through(headers, { extra: PASS_THROUGH_INBOUND, ids: options.message_ids }).filter(
            (h) => has_id || h.name.toLowerCase() !== "message-id",
        ),
    );
    for (const value of _30044_get_headers(headers, ALIAS_HEADER)) out.push({ name: ALIAS_HEADER, value });
    out.push({ name: ALIAS_HEADER, value: options.alias });
    return { headers: out, body: message.body };
}

/**
 * Mail the owner sends through a reverse address: it comes from the alias,
 * and reverse addresses in To/Cc turn back into the contacts' addresses.
 */
export async function _30079_rewrite_outbound(
    message: parsed_message,
    options: {
        alias: string;
        from_reverse: (address: string) => Promise<string | null>;
        message_id: string;
        message_ids?: Map<string, string>;
    },
): Promise<parsed_message> {
    const { headers } = message;
    const resolve = async (m: mailbox): Promise<mailbox> => {
        const contact = await options.from_reverse(m.address);
        return contact ? { name: m.name.replace(LABEL_SUFFIX, ""), address: contact } : m;
    };
    const out: header[] = [{ name: "From", value: options.alias }];
    for (const name of ["To", "Cc"]) {
        const h = await _30074_map_address_header(headers, name, resolve);
        if (h) out.push(h);
    }
    out.push({ name: "Message-ID", value: options.message_id });
    out.push(
        ..._30073_pass_through(headers, { ids: options.message_ids }).filter(
            (h) => h.name.toLowerCase() !== "message-id",
        ),
    );
    return { headers: out, body: message.body };
}

/** Aliases a message may pass through, one forwarding to the next. */
export const MAX_ALIAS_HOPS = 5;

/** Whether delivering to `alias` would go in circles. */
export function _30080_is_looping(message: parsed_message, alias: string): boolean {
    const hops = _30044_get_headers(message.headers, ALIAS_HEADER).map(_30010_normalize_address);
    return hops.includes(alias) || hops.length >= MAX_ALIAS_HOPS;
}

// ---------------------------------------------------------------- sender checks

/** The authserv-id Cloudflare Email Routing uses in Authentication-Results. */
export const CLOUDFLARE_AUTHSERV_ID = "mx.cloudflare.net";

export type auth_result = { method: string; result: string; properties: Map<string, string> };

/** Remove RFC 5322 comments outside quoted strings. */
export function _30090_strip_comments(value: string): string {
    let out = "";
    let depth = 0;
    let quoted = false;
    for (let i = 0; i < value.length; i += 1) {
        const c = value[i]!;
        if (c === "\\" && (quoted || depth > 0)) {
            if (depth === 0) out += c + (value[i + 1] ?? "");
            i += 1;
        } else if (c === '"' && depth === 0) {
            quoted = !quoted;
            out += c;
        } else if (c === "(" && !quoted) depth += 1;
        else if (c === ")" && !quoted && depth > 0) depth -= 1;
        else if (depth === 0) out += c;
    }
    return out;
}

/** Cloudflare's results; only the topmost Authentication-Results header counts. */
export function _30091_cloudflare_auth_results(headers: header[]): auth_result[] | null {
    const [topmost] = _30044_get_headers(headers, "Authentication-Results");
    if (!topmost) return null;
    const [authserv, ...results] = _30090_strip_comments(_30045_unfold(topmost)).split(";");
    if (authserv?.trim().split(/\s+/)[0]?.toLowerCase() !== CLOUDFLARE_AUTHSERV_ID) return null;
    return results.flatMap((text) => {
        const [first, ...rest] = text.trim().split(/\s+/);
        const match = /^([a-z0-9-]+)=([a-z]+)$/i.exec(first ?? "");
        if (!match) return [];
        const properties = new Map<string, string>();
        for (const token of rest) {
            const eq = token.indexOf("=");
            if (eq > 0) properties.set(token.slice(0, eq).toLowerCase(), token.slice(eq + 1).toLowerCase());
        }
        return [{ method: match[1]!.toLowerCase(), result: match[2]!.toLowerCase(), properties }];
    });
}

/** The From domain Cloudflare authenticated (aligned DMARC or SPF pass); else null. */
export function _30092_authenticated_from_domain(headers: header[]): string | null {
    const [from] = _30061_mailboxes(headers, "From");
    const results = _30091_cloudflare_auth_results(headers);
    if (!from || !results) return null;
    const domain = _30012_domain_of(from.address);
    const dmarc = results.find((r) => r.method === "dmarc");
    if (dmarc?.result === "pass" && dmarc.properties.get("header.from") === domain) return domain;
    const spf = results.find((r) => r.method === "spf");
    const mail_from = spf?.properties.get("smtp.mailfrom");
    const spf_domain = mail_from ? _30012_domain_of(mail_from) || mail_from : "";
    if (spf?.result === "pass" && _30013_is_same_or_sub(spf_domain, domain)) return domain;
    return null;
}

export type sender_check =
    | { owner: false }
    | { owner: true; authenticated: false; reason: string }
    | { owner: true; authenticated: true };

/** Whether the alias owner really sent this message to `recipient` (a reverse address). */
export function _30093_check_sender(
    headers: header[],
    envelope_from: string,
    owner_email: string,
    recipient: string,
): sender_check {
    const [from] = _30061_mailboxes(headers, "From");
    if (!from || from.address.toLowerCase() !== owner_email.toLowerCase()) return { owner: false };
    const owner_domain = _30012_domain_of(owner_email);
    const dmarc = _30091_cloudflare_auth_results(headers)?.find((r) => r.method === "dmarc");
    if (!dmarc) return { owner: true, authenticated: false, reason: "no Cloudflare DMARC result" };
    if (dmarc.result !== "pass") {
        return { owner: true, authenticated: false, reason: `DMARC ${dmarc.result}` };
    }
    if (dmarc.properties.get("header.from") !== owner_domain) {
        return { owner: true, authenticated: false, reason: "DMARC result for another domain" };
    }
    if (!_30013_is_same_or_sub(_30012_domain_of(envelope_from), owner_domain)) {
        return { owner: true, authenticated: false, reason: "envelope sender on another domain" };
    }
    // DKIM signs To and Cc: a replayed message doesn't name another reverse address.
    const named = ["To", "Cc"]
        .flatMap((n) => _30061_mailboxes(headers, n))
        .some((m) => m.address.toLowerCase() === recipient.toLowerCase());
    if (!named) return { owner: true, authenticated: false, reason: "recipient not in To or Cc" };
    return { owner: true, authenticated: true };
}

/**
 * The people the owner may reply to: the authenticated sender and a Reply-To
 * on that domain. Others in To/Cc only get reverse addresses for reply-all.
 */
export function _30094_replyable_contacts(message: parsed_message, owner_email: string): Set<string> {
    const domain = _30092_authenticated_from_domain(message.headers);
    const out = new Set<string>();
    if (!domain) return out;
    const from = _30076_sender_of(message.headers, "").address.toLowerCase();
    if (from === owner_email.toLowerCase()) return out;
    out.add(from);
    for (const m of _30061_mailboxes(message.headers, "Reply-To")) {
        const address = m.address.toLowerCase();
        if (_30013_is_same_or_sub(_30012_domain_of(address), domain)) out.add(address);
    }
    return out;
}

// ---------------------------------------------------------------- delivery summary

export type issue_kind = "forwarded" | "undelivered";

export type issue_row = {
    destination: string;
    kind: issue_kind;
    alias: string;
    sender: string;
    subject: string;
    reason: string;
    created_at: number;
    total: number;
};

/** Messages listed per kind in one summary; the rest are only counted. */
export const LISTED_PER_KIND = 20;

/** One line of untrusted header text, at most `max` characters. */
export function _30100_one_line(value: string, max: number): string {
    const line = value.replace(/[\s\p{Cc}]+/gu, " ").trim();
    return line.length > max ? `${line.slice(0, max - 3)}...` : line;
}

export function _30101_plural(count: number, word: string): string {
    return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function _30102_utc(seconds: number): string {
    return `${new Date(seconds * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

const SECTIONS: Record<issue_kind, { title: string; text: string }> = {
    undelivered: { title: "Not delivered", text: "These messages did not reach you." },
    forwarded: {
        title: "Forwarded unchanged",
        text:
            "mail-alias could not rewrite these, so they reached you as sent: they show the " +
            "sender's real address, and a reply goes out from your own address, not the alias.",
    },
};

/** The summary for one inbox; rows hold at most LISTED_PER_KIND per kind, newest first. */
export function _30103_format_report(rows: issue_row[]): { subject: string; text: string } {
    const counts: Record<issue_kind, number> = { undelivered: 0, forwarded: 0 };
    for (const row of rows) counts[row.kind] = row.total;
    const subject = [
        counts.undelivered && `${_30101_plural(counts.undelivered, "message")} not delivered`,
        counts.forwarded && `${_30101_plural(counts.forwarded, "message")} forwarded unchanged`,
    ]
        .filter(Boolean)
        .join(", ");
    const lines = ["Since the last summary, mail-alias could not handle some mail as usual.", ""];
    for (const kind of ["undelivered", "forwarded"] as const) {
        const listed = rows.filter((r) => r.kind === kind);
        if (listed.length === 0) continue;
        lines.push(`${SECTIONS[kind].title} (${counts[kind]})`, SECTIONS[kind].text, "");
        for (const r of listed) {
            lines.push(
                `- ${_30102_utc(r.created_at)}, to ${r.alias}, from ${r.sender || "(no sender)"}`,
                `  Subject: ${r.subject || "(none)"}`,
                `  Reason: ${r.reason}`,
            );
        }
        if (counts[kind] > listed.length) lines.push(`- and ${counts[kind] - listed.length} more`);
        lines.push("");
    }
    lines.push("If the same reason keeps coming up, the Worker's email setup may need a look.");
    return { subject: `mail-alias: ${subject}`, text: lines.join("\n") };
}

// ---------------------------------------------------------------- small helpers

export function _30110_seconds(date: Date | number): number {
    return Math.floor((typeof date === "number" ? date : date.getTime()) / 1000);
}

export function _30111_chunks<T>(items: T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
}

/** "E_CODE: message" from an error. */
export function _30112_error_code(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    if (error && typeof error === "object" && "code" in error) return `${String(error.code)}: ${message}`;
    return message;
}

/** Whether an error (or one it wraps) is a failed UNIQUE constraint. */
export function _30113_is_unique_violation(error: unknown, column?: string): boolean {
    for (let e: unknown = error; e instanceof Error; e = e.cause) {
        if (e.message.includes(`UNIQUE constraint failed${column ? `: ${column}` : ""}`)) return true;
    }
    return false;
}
