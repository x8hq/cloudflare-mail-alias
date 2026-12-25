// Layer 2: jobs. What a route, an incoming email or the daily timer asks for:
// mail handling, creating aliases with every check, confirmations, reports.

import { EmailMessage } from "cloudflare:email";

import {
    ALIAS_HEADER,
    ALIAS_LOCAL_PART_PATTERN,
    KEY_LENGTH,
    LISTED_PER_KIND,
    _30003_read_settings,
    _30010_normalize_address,
    _30011_split_address,
    _30014_parse_recipient,
    _30015_is_reserved,
    _30022_generate_local_part,
    _30030_parse_reverse_tag,
    _30031_readable_reverse,
    _30032_keyed_reverse,
    _30033_key_length_for,
    _30034_random_key,
    _30041_parse_message,
    _30042_serialize_message,
    _30043_get_header,
    _30044_get_headers,
    _30052_decode_words,
    _30060_parse_address_list,
    _30070_message_ids_in,
    _30071_referenced_ids,
    _30077_correspondents,
    _30078_rewrite_inbound,
    _30079_rewrite_outbound,
    _30080_is_looping,
    _30093_check_sender,
    _30094_replyable_contacts,
    _30100_one_line,
    _30103_format_report,
    _30110_seconds,
    _30111_chunks,
    _30112_error_code,
    _30113_is_unique_violation,
    type generate_options,
    type issue_kind,
    type parsed_message,
    type reverse_target,
} from "./parsing";
import {
    _50002_find_domain_by_name,
    _50004_first_domain,
    _50027_set_verification,
    _50028_verify_destination,
    _50031_record_verification_mail,
    _50032_count_verification_mails,
    _50041_find_alias,
    _50042_find_alias_by_address,
    _50043_alias_exists,
    _50044_count_aliases,
    _50045_insert_alias,
    _50049_record_outcome,
    _50060_find_retired,
    _50062_unretire,
    _50070_upsert_contacts,
    _50071_contact_keys,
    _50072_find_contact_by_email,
    _50073_find_contact_by_key,
    _50074_message_id_map,
    _50075_insert_message_id,
    _50076_count_send,
    _50080_insert_issue,
    _50081_unreported_issues,
    _50082_mark_reported,
    _50105_touch_api_key,
    _50110_cleanup,
    type alias_full,
    type api_key_row,
    type destination_row,
} from "./store";
import { _40001_sha256_hex, _40003_random_token, _40021_send_account_email } from "./tools";

// ---------------------------------------------------------------- errors and callers

export class api_exception extends Error {
    constructor(
        readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503,
        readonly code: string,
        message: string,
    ) {
        super(message);
    }
}

export function _20001_not_found(what: string): api_exception {
    return new api_exception(404, "not_found", `${what} not found`);
}

/** Whose rights a request has: the ADMIN_TOKEN, or an account. */
export type caller = { kind: "token" } | { kind: "user"; user: { id: string; role?: string | null; email?: string } };

export function _20002_is_admin(c: caller): boolean {
    return c.kind === "token" || c.user.role === "admin";
}

/** user_id of rows the caller owns (null: the token's own rows). */
export function _20003_owner_of(c: caller): string | null {
    return c.kind === "user" ? c.user.id : null;
}

export function _20004_require_admin(c: caller): void {
    if (!_20002_is_admin(c)) throw new api_exception(403, "forbidden", "Only admins can do this");
}

export function _20005_limits_for(env: Env, c: caller) {
    return _20002_is_admin(c) ? null : _30003_read_settings(env).limits;
}

// ---------------------------------------------------------------- aliases

/** Creates an alias for the caller, with every check the API makes. */
export async function _20010_create_alias(
    env: Env,
    c: caller,
    input: { address: string; destination: destination_row; description?: string; enabled?: boolean },
): Promise<alias_full> {
    const db = env.DB;
    const address = _30010_normalize_address(input.address);
    const parts = _30011_split_address(address);
    if (!parts || !ALIAS_LOCAL_PART_PATTERN.test(parts.local)) {
        throw new api_exception(400, "invalid_address", "Alias names may use letters, digits, dots, underscores and hyphens");
    }
    const domain = await _50002_find_domain_by_name(db, parts.domain);
    if (!domain || (!domain.shared && !_20002_is_admin(c))) {
        throw new api_exception(400, "unknown_domain", `Domain ${parts.domain} is not available`);
    }
    if (!_20002_is_admin(c) && _30015_is_reserved(parts.local, _30003_read_settings(env).mail_from)) {
        throw new api_exception(400, "reserved", `${parts.local}@ is reserved for admins`);
    }
    if (await _50043_alias_exists(db, address)) {
        throw new api_exception(409, "already_exists", `Alias ${address} already exists`);
    }
    const owner = _20003_owner_of(c);
    const retired = await _50060_find_retired(db, address);
    if (retired && retired.user_id !== owner && !_20002_is_admin(c)) {
        throw new api_exception(409, "already_exists", `Alias ${address} was used before and can't be created again`);
    }
    const limits = _20005_limits_for(env, c);
    const limit_reached = () =>
        new api_exception(403, "limit_reached", `Accounts can have up to ${limits?.aliases} aliases`);
    if (limits && (await _50044_count_aliases(db, owner)) >= limits.aliases) throw limit_reached();
    const id = crypto.randomUUID();
    let inserted: boolean;
    try {
        inserted = await _50045_insert_alias(
            db,
            {
                id,
                owner,
                address,
                domain_id: domain.id,
                destination_id: input.destination.id,
                description: input.description ?? "",
                enabled: input.enabled ?? true,
            },
            limits?.aliases ?? null,
        );
    } catch (error) {
        if (_30113_is_unique_violation(error)) {
            throw new api_exception(409, "already_exists", `Alias ${address} already exists`);
        }
        throw error;
    }
    if (!inserted) throw limit_reached();
    if (retired) await _50062_unretire(db, address);
    return (await _50041_find_alias(db, owner, id))!;
}

const KEY_ATTEMPTS = 5;

/**
 * Creates an alias with an API key's settings. Generated addresses can be
 * taken, so it tries a few; "domain" addresses get random characters added.
 */
export async function _20011_create_for_key(
    env: Env,
    key: api_key_row,
    request: { domain?: string; description: string; hostname?: string },
): Promise<alias_full> {
    const c: caller = key.user_id
        ? { kind: "user", user: { id: key.user_id, role: key.user_role } }
        : { kind: "token" };
    if (key.destination_verified_at === null) {
        throw new api_exception(400, "unverified_destination", `${key.destination_email} isn't confirmed`);
    }
    const domain = await _20012_choose_domain(env, c, key.domain_name, request.domain);
    const destination: destination_row = {
        id: key.destination_id,
        user_id: key.user_id,
        email: key.destination_email,
        verified_at: key.destination_verified_at,
        verification_hash: null,
        verification_sent_at: null,
        created_at: 0,
    };
    const options: generate_options = { ...JSON.parse(key.format), hostname: request.hostname };
    if (options.format === "domain" && !request.hostname) options.format = "characters";
    for (let attempt = 0; attempt < KEY_ATTEMPTS; attempt += 1) {
        let local = _30022_generate_local_part(options);
        if (options.format === "domain" && attempt > 0) {
            local += `${options.separator ?? "_"}${_30022_generate_local_part({ format: "characters", character_count: 4 })}`;
        }
        try {
            const alias = await _20010_create_alias(env, c, {
                address: `${local}@${domain}`,
                destination,
                description: request.description.slice(0, 500),
            });
            await _50105_touch_api_key(env.DB, key.id);
            return alias;
        } catch (error) {
            const code = error instanceof api_exception ? error.code : "";
            if (code === "invalid_address" && options.prefix_format !== "none") {
                options.prefix_format = "none";
                if (options.format === "domain") options.format = "characters";
                continue;
            }
            if (code !== "already_exists" && code !== "reserved") throw error;
        }
    }
    throw new api_exception(409, "already_exists", "Could not find a free address; try again");
}

/** The domain asked for, else the key's, else the first the caller may use. */
export async function _20012_choose_domain(
    env: Env,
    c: caller,
    key_domain: string | null,
    requested: string | undefined,
): Promise<string> {
    if (requested?.trim()) return requested.trim().toLowerCase();
    if (key_domain) return key_domain;
    const first = await _50004_first_domain(env.DB, !_20002_is_admin(c));
    if (!first) throw new api_exception(400, "unknown_domain", "No domain is available for aliases");
    return first.name;
}

/** A new API key and what is stored of it. */
export async function _20013_new_api_key() {
    const key = `ma_${_40003_random_token()}`;
    return { key, key_hash: await _40001_sha256_hex(key), start: key.slice(0, 8) };
}

// ---------------------------------------------------------------- destination confirmation

export const VERIFY_DESTINATION_PAGE = "/verify-destination";
export const LINK_LIFETIME_S = 24 * 60 * 60;
export const RESEND_INTERVAL_S = 60;
export const VERIFICATION_MAILS_PER_ACCOUNT = 10;
export const VERIFICATION_MAILS_PER_INBOX = 3;

/** Refuses another confirmation email when the account, or anyone, asked for too many today. */
export async function _20020_check_verification_mails(env: Env, c: caller, email: string) {
    const counts = await _50032_count_verification_mails(env.DB, _20003_owner_of(c) ?? "", email);
    if (counts.by_account >= VERIFICATION_MAILS_PER_ACCOUNT || counts.by_inbox >= VERIFICATION_MAILS_PER_INBOX) {
        throw new api_exception(429, "too_many", "Too many confirmation emails today. Try again tomorrow.");
    }
}

/** Stores a new token and mails its link. */
export async function _20021_send_destination_verification(
    env: Env,
    c: caller,
    destination: { id: string; email: string },
    origin: string,
) {
    await _50031_record_verification_mail(env.DB, _20003_owner_of(c), destination.email);
    const token = _40003_random_token();
    await _50027_set_verification(env.DB, destination.id, await _40001_sha256_hex(token));
    await _40021_send_account_email(env, {
        to: destination.email,
        subject: "Confirm This Inbox for mail-alias",
        text: `Someone added ${destination.email} as an inbox for their mail-alias account.\n\nIf this was you, confirm it within 24 hours: ${origin}${VERIFY_DESTINATION_PAGE}?token=${token}\n\nOtherwise ignore this email; nothing will be forwarded to you.`,
    });
}

export async function _20022_verify_destination(env: Env, token: string): Promise<boolean> {
    const not_before = _30110_seconds(Date.now()) - LINK_LIFETIME_S;
    return _50028_verify_destination(env.DB, await _40001_sha256_hex(token), not_before);
}

// ---------------------------------------------------------------- incoming mail

/** One reason for unknown and disabled aliases, so senders can't tell which exist. */
export const REJECT_REASON = "Address does not exist";
export const LOOP_REASON = "Mail loop detected";
/** Addresses of one message that get reverse addresses. */
export const MAX_CONTACTS_PER_MESSAGE = 50;

/** Whether the owner may send from the alias to anyone, not just its contacts. */
export function _20030_unrestricted(alias: alias_full): boolean {
    return alias.user_id === null || alias.user_role === "admin";
}

/** Records contacts; returns each one's key (keys sized to fit the alias). */
export async function _20031_remember_contacts(
    db: D1Database,
    alias: alias_full,
    emails: string[],
    replyable: Set<string>,
): Promise<Map<string, string>> {
    if (emails.length === 0) return new Map();
    const key_length = _30033_key_length_for(alias.address) || KEY_LENGTH;
    for (const chunk of _30111_chunks(emails, 15)) {
        for (let attempt = 1; ; attempt += 1) {
            const rows = chunk.map((email) => ({
                key: _30034_random_key(key_length),
                alias_id: alias.id,
                email,
                replyable: replyable.has(email),
            }));
            try {
                await _50070_upsert_contacts(db, rows, key_length);
                break;
            } catch (error) {
                // Keys are unique across all aliases: another contact may own one.
                if (attempt >= KEY_ATTEMPTS || !_30113_is_unique_violation(error, "reverse_contacts.key")) throw error;
            }
        }
    }
    return _50071_contact_keys(db, alias.id, emails);
}

/** The contact behind a reverse target, if the owner may write to it. */
export async function _20032_resolve_reverse(
    db: D1Database,
    alias: alias_full,
    target: reverse_target,
): Promise<string | null> {
    if (target.kind === "address") {
        if (_20030_unrestricted(alias)) return target.contact;
        const known = await _50072_find_contact_by_email(db, alias.id, target.contact.toLowerCase());
        return known?.replyable ? target.contact : null;
    }
    const row = await _50073_find_contact_by_key(db, alias.id, target.key);
    if (!row || (!_20030_unrestricted(alias) && !row.replyable)) return null;
    return row.email;
}

/** A body stream for EmailMessage (keeps 8-bit bodies intact). */
export function _20033_mime_stream(bytes: Uint8Array): ReadableStream {
    return new Response(bytes).body!;
}

/** Records an issue for the daily summary; never throws. */
export async function _20034_record_issue(
    db: D1Database,
    alias: alias_full,
    kind: issue_kind,
    reason: string,
    message: ForwardableEmailMessage,
    parsed: parsed_message | null,
) {
    try {
        const header = (name: string) =>
            (parsed ? _30043_get_header(parsed.headers, name) : message.headers.get(name)) ?? "";
        let sender = message.from;
        let subject = header("Subject");
        try {
            sender = _30060_parse_address_list(header("From"))[0]?.address || message.from;
            subject = _30052_decode_words(subject);
        } catch {
            // Keep what there is.
        }
        await _50080_insert_issue(db, {
            alias_id: alias.id,
            destination: alias.destination_email,
            kind,
            sender: _30100_one_line(sender, 200),
            subject: _30100_one_line(subject, 200),
            reason: _30100_one_line(reason, 500),
        });
    } catch (error) {
        console.error(`Could not record a delivery issue: ${String(error)}`);
    }
}

/** Re-sends mail to the owner with reverse addresses; forwards unchanged as a fallback. */
export async function _20035_deliver_to_owner(
    message: ForwardableEmailMessage,
    env: Env,
    alias: alias_full,
    parsed: parsed_message,
) {
    const db = env.DB;
    const destination = alias.destination_email;
    const plain_forward = () => message.forward(destination, new Headers({ [ALIAS_HEADER]: alias.address }));
    // Bounces (no sender) are forwarded as they are, so they can't loop.
    if (!env.EMAIL || !message.from) {
        await plain_forward();
        return;
    }
    try {
        const contacts = _30077_correspondents(parsed.headers, message.from)
            .filter((a) => a !== alias.address)
            .slice(0, MAX_CONTACTS_PER_MESSAGE);
        const keys = await _20031_remember_contacts(db, alias, contacts, _30094_replyable_contacts(parsed, destination));
        const rewritten = await _30078_rewrite_inbound(parsed, {
            alias: alias.address,
            envelope_from: message.from,
            to_reverse: async (contact) => {
                const key = keys.get(contact.toLowerCase());
                if (!key) return null;
                return _30031_readable_reverse(alias.address, contact) ?? _30032_keyed_reverse(alias.address, key);
            },
            message_id: `<${_30034_random_key(24)}@${_30011_split_address(alias.address)!.domain}>`,
            message_ids: await _50074_message_id_map(db, alias.id, _30071_referenced_ids(parsed.headers), "id"),
        });
        await env.EMAIL.send(
            new EmailMessage(alias.address, destination, _20033_mime_stream(_30042_serialize_message(rewritten))),
        );
    } catch (error) {
        const reason = _30112_error_code(error);
        console.error(`Re-sending failed (${reason}), forwarding instead`);
        await plain_forward();
        await _20034_record_issue(db, alias, "forwarded", reason, message, parsed);
    }
}

/** Sends the owner's message to a contact, from the alias. */
export async function _20036_send_as_alias(
    message: ForwardableEmailMessage,
    env: Env,
    alias: alias_full,
    parsed: parsed_message,
    target: reverse_target,
): Promise<boolean> {
    const db = env.DB;
    if (!env.EMAIL) {
        message.setReject("Sending from aliases is not set up on this mail-alias Worker");
        return false;
    }
    const contact = await _20032_resolve_reverse(db, alias, target);
    if (!contact) {
        message.setReject(
            _20030_unrestricted(alias) ? "Unknown reverse address" : "You can only reply to people who have emailed this alias",
        );
        return false;
    }
    if (!_20030_unrestricted(alias)) {
        const sent = await _50076_count_send(db, alias.user_id!);
        if (sent > _30003_read_settings(env).limits.sends_per_day) {
            message.setReject("You have reached today's sending limit");
            return false;
        }
    }
    const alias_domain = _30011_split_address(alias.address)!.domain;
    const message_id = `<${_30034_random_key(24)}@${alias_domain}>`;
    const rewritten = await _30079_rewrite_outbound(parsed, {
        alias: alias.address,
        from_reverse: async (address) => {
            const r = _30014_parse_recipient(address);
            if (r?.address !== alias.address || !r.tag) return null;
            const reverse = _30030_parse_reverse_tag(r.tag);
            return reverse ? _20032_resolve_reverse(db, alias, reverse) : null;
        },
        message_id,
        message_ids: await _50074_message_id_map(db, alias.id, _30071_referenced_ids(parsed.headers), "original"),
    });
    try {
        await env.EMAIL.send(
            new EmailMessage(alias.address, contact, _20033_mime_stream(_30042_serialize_message(rewritten))),
        );
        const [original] = _30070_message_ids_in(_30044_get_headers(parsed.headers, "Message-ID").join(" "));
        if (original) await _50075_insert_message_id(db, message_id, alias.id, original);
        return true;
    } catch (error) {
        console.error(`Sending as ${alias.address} failed: ${_30112_error_code(error)}`);
        message.setReject(`Could not send from ${alias.address} (${_30112_error_code(error)})`);
        return false;
    }
}

/** The email() handler: the Worker is the catch-all target of every domain. */
export async function _20037_handle_email(
    message: ForwardableEmailMessage,
    env: Env,
    ctx: ExecutionContext,
): Promise<void> {
    const recipient = _30014_parse_recipient(message.to);
    const alias = recipient ? await _50042_find_alias_by_address(env.DB, recipient.address) : null;
    if (!recipient || !alias) {
        message.setReject(REJECT_REASON);
        return;
    }
    let parsed: parsed_message | null = null;
    try {
        parsed = _30041_parse_message(new Uint8Array(await new Response(message.raw).arrayBuffer()));
        await _20038_handle_alias_mail(message, env, ctx, recipient, alias, parsed);
    } catch (error) {
        console.error(`Handling mail for ${alias.address} failed: ${_30112_error_code(error)}`);
        await _20034_record_issue(env.DB, alias, "undelivered", _30112_error_code(error), message, parsed);
        throw error;
    }
}

export async function _20038_handle_alias_mail(
    message: ForwardableEmailMessage,
    env: Env,
    ctx: ExecutionContext,
    recipient: { address: string; tag: string | null },
    alias: alias_full,
    parsed: parsed_message,
) {
    const db = env.DB;
    const target = recipient.tag ? _30030_parse_reverse_tag(recipient.tag) : null;
    // Suspended accounts and unconfirmed inboxes get nothing, like disabled aliases.
    const active = !!alias.enabled && !alias.user_banned && alias.destination_verified_at !== null;

    if (target) {
        const sender = _30093_check_sender(parsed.headers, message.from, alias.destination_email, message.to);
        if (sender.owner && !sender.authenticated) {
            // Header names only, to diagnose setups. The sender isn't told.
            const names = parsed.headers.map((h) => h.name).join(", ");
            console.warn(`Not sending as ${alias.address}: ${sender.reason}. Headers: ${names}`);
        }
        if (sender.owner && sender.authenticated) {
            if (!active) {
                message.setReject("This alias is disabled");
                return;
            }
            if (await _20036_send_as_alias(message, env, alias, parsed, target)) {
                ctx.waitUntil(_50049_record_outcome(db, alias.id, "sent"));
            }
            return;
        }
    }
    if (!active) {
        ctx.waitUntil(_50049_record_outcome(db, alias.id, "blocked"));
        message.setReject(REJECT_REASON);
        return;
    }
    if (_30080_is_looping(parsed, alias.address)) {
        console.warn(`Refused mail for ${alias.address}: mail loop detected`);
        ctx.waitUntil(_50049_record_outcome(db, alias.id, "blocked"));
        message.setReject(LOOP_REASON);
        return;
    }
    await _20035_deliver_to_owner(message, env, alias, parsed);
    ctx.waitUntil(_50049_record_outcome(db, alias.id, "forwarded"));
}

// ---------------------------------------------------------------- daily timer

export const ISSUE_RETENTION_DAYS = 30;

/** Mails each inbox with issues since its last summary a new one. */
export async function _20040_send_delivery_reports(env: Env, at = new Date()) {
    const before = _30110_seconds(at);
    const rows = await _50081_unreported_issues(env.DB, before, LISTED_PER_KIND);
    if (rows.length === 0) return;
    if (!env.EMAIL) {
        console.warn("Delivery issues to report, but the EMAIL binding is not set up");
        return;
    }
    const by_inbox = new Map<string, typeof rows>();
    for (const row of rows) by_inbox.set(row.destination, [...(by_inbox.get(row.destination) ?? []), row]);
    for (const [destination, inbox_rows] of by_inbox) {
        try {
            await _40021_send_account_email(env, { to: destination, ..._30103_format_report(inbox_rows) });
        } catch (error) {
            console.error(`Could not send a delivery summary: ${String(error)}`);
            continue;
        }
        await _50082_mark_reported(env.DB, destination, before);
    }
}

export async function _20041_cleanup(env: Env, at = new Date()) {
    await _50110_cleanup(env.DB, at, ISSUE_RETENTION_DAYS);
}
