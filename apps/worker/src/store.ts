// Layer 5: store. Every D1 query lives here, as plain SQL. Our tables keep
// times as Unix seconds; better-auth's tables keep ISO text (see 0001_init.sql).

import { _30110_seconds, _30111_chunks, type issue_kind, type issue_row, type key_format } from "./parsing";

export type domain_row = { id: string; name: string; shared: number; created_at: number };

export type destination_row = {
    id: string;
    user_id: string | null;
    email: string;
    verified_at: number | null;
    verification_hash: string | null;
    verification_sent_at: number | null;
    created_at: number;
};

export type alias_row = {
    id: string;
    user_id: string | null;
    address: string;
    domain_id: string;
    destination_id: string;
    description: string;
    enabled: number;
    forwarded_count: number;
    blocked_count: number;
    sent_count: number;
    last_email_at: number | null;
    created_at: number;
};

/** An alias with its destination's email (and, for mail handling, its owner). */
export type alias_full = alias_row & {
    destination_email: string;
    destination_verified_at: number | null;
    user_role: string | null;
    user_banned: number | null;
};

export type user_row = {
    id: string;
    name: string;
    email: string;
    email_verified: number;
    role: string | null;
    banned: number | null;
    created_at: string;
};

export type api_key_row = {
    id: string;
    user_id: string | null;
    name: string;
    key_hash: string;
    start: string;
    destination_id: string;
    domain_id: string | null;
    format: string;
    last_used_at: number | null;
    created_at: number;
    destination_email: string;
    destination_verified_at: number | null;
    domain_name: string | null;
    user_role: string | null;
    user_banned: number | null;
};

/** Owner filter: user_id = ? or user_id IS NULL for the admin token. Use `IS` for both. */
const OWNER = "user_id IS ?";

const now = () => _30110_seconds(Date.now());

// ---------------------------------------------------------------- domains

export async function _50001_list_domains(db: D1Database, shared_only: boolean): Promise<domain_row[]> {
    const where = shared_only ? "WHERE shared = 1" : "";
    const { results } = await db.prepare(`SELECT * FROM domains ${where} ORDER BY name`).all<domain_row>();
    return results;
}

export function _50002_find_domain_by_name(db: D1Database, name: string) {
    return db.prepare("SELECT * FROM domains WHERE name = ?").bind(name).first<domain_row>();
}

export function _50003_find_domain(db: D1Database, id: string) {
    return db.prepare("SELECT * FROM domains WHERE id = ?").bind(id).first<domain_row>();
}

export function _50004_first_domain(db: D1Database, shared_only: boolean) {
    const where = shared_only ? "WHERE shared = 1" : "";
    return db.prepare(`SELECT * FROM domains ${where} ORDER BY created_at, rowid LIMIT 1`).first<domain_row>();
}

export async function _50005_insert_domain(db: D1Database, name: string, shared: boolean) {
    return (await db
        .prepare("INSERT INTO domains (id, name, shared, created_at) VALUES (?, ?, ?, ?) RETURNING *")
        .bind(crypto.randomUUID(), name, shared ? 1 : 0, now())
        .first<domain_row>())!;
}

export async function _50006_set_domain_shared(db: D1Database, id: string, shared: boolean) {
    await db.prepare("UPDATE domains SET shared = ? WHERE id = ?").bind(shared ? 1 : 0, id).run();
}

export async function _50007_delete_domain(db: D1Database, id: string) {
    await db.prepare("DELETE FROM domains WHERE id = ?").bind(id).run();
}

export async function _50008_domain_has_aliases(db: D1Database, id: string): Promise<boolean> {
    return !!(await db.prepare("SELECT 1 AS x FROM aliases WHERE domain_id = ? LIMIT 1").bind(id).first());
}

// ---------------------------------------------------------------- destinations

export async function _50020_list_destinations(db: D1Database, owner: string | null) {
    const { results } = await db
        .prepare(`SELECT * FROM destinations WHERE ${OWNER} ORDER BY email`)
        .bind(owner)
        .all<destination_row>();
    return results;
}

export function _50021_find_destination_by_email(db: D1Database, owner: string | null, email: string) {
    return db
        .prepare(`SELECT * FROM destinations WHERE email = ? AND ${OWNER}`)
        .bind(email, owner)
        .first<destination_row>();
}

export function _50022_find_destination(db: D1Database, owner: string | null, id: string) {
    return db
        .prepare(`SELECT * FROM destinations WHERE id = ? AND ${OWNER}`)
        .bind(id, owner)
        .first<destination_row>();
}

export async function _50023_any_destination_on_domain(db: D1Database, domain: string) {
    return !!(await db
        .prepare("SELECT 1 AS x FROM destinations WHERE email LIKE ? LIMIT 1")
        .bind(`%@${domain}`)
        .first());
}

export async function _50024_count_destinations(db: D1Database, owner: string | null) {
    const row = await db
        .prepare(`SELECT count(*) AS n FROM destinations WHERE ${OWNER}`)
        .bind(owner)
        .first<{ n: number }>();
    return row?.n ?? 0;
}

export async function _50025_insert_destination(
    db: D1Database,
    owner: string | null,
    email: string,
    verified: boolean,
) {
    const t = now();
    return (await db
        .prepare(
            "INSERT INTO destinations (id, user_id, email, verified_at, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *",
        )
        .bind(crypto.randomUUID(), owner, email, verified ? t : null, t)
        .first<destination_row>())!;
}

/** The account's own verified email as a destination (insert or mark verified). */
export async function _50026_upsert_verified_destination(db: D1Database, owner: string, email: string) {
    const t = now();
    await db
        .prepare(
            `INSERT INTO destinations (id, user_id, email, verified_at, created_at) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (user_id, email) DO UPDATE SET verified_at = excluded.verified_at, verification_hash = NULL`,
        )
        .bind(crypto.randomUUID(), owner, email, t, t)
        .run();
}

export async function _50027_set_verification(db: D1Database, id: string, hash: string) {
    await db
        .prepare("UPDATE destinations SET verification_hash = ?, verification_sent_at = ? WHERE id = ?")
        .bind(hash, now(), id)
        .run();
}

/** Marks the destination with this hash verified if the link is fresh; true if one was. */
export async function _50028_verify_destination(db: D1Database, hash: string, not_before: number) {
    const row = await db
        .prepare(
            `UPDATE destinations SET verified_at = ?, verification_hash = NULL
             WHERE verification_hash = ? AND verification_sent_at > ? RETURNING id`,
        )
        .bind(now(), hash, not_before)
        .first();
    return !!row;
}

export async function _50029_destination_in_use(db: D1Database, id: string) {
    const alias = await db.prepare("SELECT 1 AS x FROM aliases WHERE destination_id = ? LIMIT 1").bind(id).first();
    if (alias) return "aliases";
    const key = await db.prepare("SELECT 1 AS x FROM api_keys WHERE destination_id = ? LIMIT 1").bind(id).first();
    return key ? "api_keys" : null;
}

export async function _50030_delete_destination(db: D1Database, id: string) {
    await db.prepare("DELETE FROM destinations WHERE id = ?").bind(id).run();
}

export async function _50031_record_verification_mail(db: D1Database, owner: string | null, email: string) {
    await db
        .prepare("INSERT INTO verification_mails (id, user_id, email, created_at) VALUES (?, ?, ?, ?)")
        .bind(crypto.randomUUID(), owner, email, now())
        .run();
}

/** Confirmation emails in the last day: by this account, and to this inbox. */
export async function _50032_count_verification_mails(db: D1Database, owner: string | null, email: string) {
    const since = now() - 24 * 60 * 60;
    const [by_account, by_inbox] = await db.batch<{ n: number }>([
        db.prepare("SELECT count(*) AS n FROM verification_mails WHERE user_id IS ? AND created_at > ?").bind(owner, since),
        db.prepare("SELECT count(*) AS n FROM verification_mails WHERE email = ? AND created_at > ?").bind(email, since),
    ]);
    return { by_account: by_account?.results[0]?.n ?? 0, by_inbox: by_inbox?.results[0]?.n ?? 0 };
}

// ---------------------------------------------------------------- aliases

const ALIAS_FULL = `
    SELECT a.*, d.email AS destination_email, d.verified_at AS destination_verified_at,
        u.role AS user_role, u.banned AS user_banned
    FROM aliases a
    JOIN destinations d ON d.id = a.destination_id
    LEFT JOIN user u ON u.id = a.user_id`;

export async function _50040_list_aliases(db: D1Database, owner: string | null, domain_id?: string) {
    const domain = domain_id ? "AND a.domain_id = ?" : "";
    const binds: unknown[] = domain_id ? [owner, domain_id] : [owner];
    const { results } = await db
        .prepare(`${ALIAS_FULL} WHERE a.user_id IS ? ${domain} ORDER BY a.created_at DESC, a.rowid DESC`)
        .bind(...binds)
        .all<alias_full>();
    return results;
}

export function _50041_find_alias(db: D1Database, owner: string | null, id: string) {
    return db.prepare(`${ALIAS_FULL} WHERE a.id = ? AND a.user_id IS ?`).bind(id, owner).first<alias_full>();
}

export function _50042_find_alias_by_address(db: D1Database, address: string) {
    return db.prepare(`${ALIAS_FULL} WHERE a.address = ?`).bind(address).first<alias_full>();
}

export async function _50043_alias_exists(db: D1Database, address: string) {
    return !!(await db.prepare("SELECT 1 AS x FROM aliases WHERE address = ?").bind(address).first());
}

export async function _50044_count_aliases(db: D1Database, owner: string | null) {
    const row = await db.prepare(`SELECT count(*) AS n FROM aliases WHERE ${OWNER}`).bind(owner).first<{ n: number }>();
    return row?.n ?? 0;
}

/** Inserts an alias in one statement, only while the owner is below `max` (null: no limit). */
export async function _50045_insert_alias(
    db: D1Database,
    alias: {
        id: string;
        owner: string | null;
        address: string;
        domain_id: string;
        destination_id: string;
        description: string;
        enabled: boolean;
    },
    max: number | null,
): Promise<boolean> {
    const limit = max === null ? "" : "WHERE (SELECT count(*) FROM aliases WHERE user_id IS ?) < ?";
    const binds: unknown[] = [
        alias.id,
        alias.owner,
        alias.address,
        alias.domain_id,
        alias.destination_id,
        alias.description,
        alias.enabled ? 1 : 0,
        now(),
    ];
    if (max !== null) binds.push(alias.owner, max);
    const result = await db
        .prepare(
            `INSERT INTO aliases (id, user_id, address, domain_id, destination_id, description, enabled, created_at)
             SELECT ?, ?, ?, ?, ?, ?, ?, ? ${limit}`,
        )
        .bind(...binds)
        .run();
    return result.meta.changes > 0;
}

export async function _50046_update_alias(
    db: D1Database,
    id: string,
    changes: { destination_id?: string; description?: string; enabled?: boolean },
) {
    const sets: string[] = [];
    const binds: unknown[] = [];
    if (changes.destination_id !== undefined) {
        sets.push("destination_id = ?");
        binds.push(changes.destination_id);
    }
    if (changes.description !== undefined) {
        sets.push("description = ?");
        binds.push(changes.description);
    }
    if (changes.enabled !== undefined) {
        sets.push("enabled = ?");
        binds.push(changes.enabled ? 1 : 0);
    }
    if (sets.length === 0) return;
    await db.prepare(`UPDATE aliases SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, id).run();
}

export async function _50047_delete_alias(db: D1Database, owner: string | null, id: string) {
    return db
        .prepare(`DELETE FROM aliases WHERE id = ? AND ${OWNER} RETURNING address, user_id`)
        .bind(id, owner)
        .first<{ address: string; user_id: string | null }>();
}

export async function _50048_owned_addresses(db: D1Database, owner: string) {
    const { results } = await db
        .prepare("SELECT address, user_id FROM aliases WHERE user_id = ?")
        .bind(owner)
        .all<{ address: string; user_id: string | null }>();
    return results;
}

export type outcome = "forwarded" | "blocked" | "sent";

export function _50049_record_outcome(db: D1Database, id: string, outcome: outcome) {
    const column = { forwarded: "forwarded_count", blocked: "blocked_count", sent: "sent_count" }[outcome];
    return db
        .prepare(`UPDATE aliases SET ${column} = ${column} + 1, last_email_at = ? WHERE id = ?`)
        .bind(now(), id)
        .run();
}

// ---------------------------------------------------------------- retired addresses

export function _50060_find_retired(db: D1Database, address: string) {
    return db
        .prepare("SELECT * FROM retired_addresses WHERE address = ?")
        .bind(address)
        .first<{ address: string; user_id: string | null }>();
}

export async function _50061_retire_addresses(db: D1Database, rows: { address: string; user_id: string | null }[]) {
    if (rows.length === 0) return;
    const t = now();
    const statement = db.prepare(
        `INSERT INTO retired_addresses (address, user_id, created_at) VALUES (?, ?, ?)
         ON CONFLICT (address) DO UPDATE SET user_id = excluded.user_id, created_at = excluded.created_at`,
    );
    for (const chunk of _30111_chunks(rows, 50)) {
        await db.batch(chunk.map((r) => statement.bind(r.address, r.user_id, t)));
    }
}

export async function _50062_unretire(db: D1Database, address: string) {
    await db.prepare("DELETE FROM retired_addresses WHERE address = ?").bind(address).run();
}

// ---------------------------------------------------------------- reverse contacts and threads

/**
 * Stores contacts (insert or update), keeping keys unique across all aliases.
 * Once replyable, always replyable; a key longer than `key_length` is replaced.
 */
export async function _50070_upsert_contacts(
    db: D1Database,
    rows: { key: string; alias_id: string; email: string; replyable: boolean }[],
    key_length: number,
) {
    const t = now();
    const statement = db.prepare(
        `INSERT INTO reverse_contacts (key, alias_id, email, replyable, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (alias_id, email) DO UPDATE SET
            replyable = max(replyable, excluded.replyable),
            key = CASE WHEN length(key) > ? THEN excluded.key ELSE key END`,
    );
    await db.batch(rows.map((r) => statement.bind(r.key, r.alias_id, r.email, r.replyable ? 1 : 0, t, key_length)));
}

export async function _50071_contact_keys(db: D1Database, alias_id: string, emails: string[]) {
    const keys = new Map<string, string>();
    for (const chunk of _30111_chunks(emails, 90)) {
        const marks = chunk.map(() => "?").join(", ");
        const { results } = await db
            .prepare(`SELECT email, key FROM reverse_contacts WHERE alias_id = ? AND email IN (${marks})`)
            .bind(alias_id, ...chunk)
            .all<{ email: string; key: string }>();
        for (const r of results) keys.set(r.email, r.key);
    }
    return keys;
}

export function _50072_find_contact_by_email(db: D1Database, alias_id: string, email: string) {
    return db
        .prepare("SELECT * FROM reverse_contacts WHERE alias_id = ? AND email = ?")
        .bind(alias_id, email)
        .first<{ key: string; email: string; replyable: number }>();
}

export function _50073_find_contact_by_key(db: D1Database, alias_id: string, key: string) {
    return db
        .prepare("SELECT * FROM reverse_contacts WHERE alias_id = ? AND key = ?")
        .bind(alias_id, key)
        .first<{ key: string; email: string; replyable: number }>();
}

/** Message-ID map: by "id" (what contacts saw -> original) or by "original" (-> what they saw). */
export async function _50074_message_id_map(db: D1Database, alias_id: string, ids: string[], by: "id" | "original") {
    const map = new Map<string, string>();
    const column = by === "id" ? "id" : "original";
    for (const chunk of _30111_chunks([...new Set(ids)], 90)) {
        const marks = chunk.map(() => "?").join(", ");
        const { results } = await db
            .prepare(`SELECT id, original FROM message_ids WHERE alias_id = ? AND ${column} IN (${marks})`)
            .bind(alias_id, ...chunk)
            .all<{ id: string; original: string }>();
        for (const r of results) {
            if (by === "id") map.set(r.id, r.original);
            else map.set(r.original, r.id);
        }
    }
    return map;
}

export async function _50075_insert_message_id(db: D1Database, id: string, alias_id: string, original: string) {
    await db
        .prepare("INSERT INTO message_ids (id, alias_id, original, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
        .bind(id, alias_id, original, now())
        .run();
}

/** Counts one message toward today's limit; returns the new count. */
export async function _50076_count_send(db: D1Database, user_id: string): Promise<number> {
    const day = new Date().toISOString().slice(0, 10);
    const row = await db
        .prepare(
            `INSERT INTO send_usage (user_id, day, count) VALUES (?, ?, 1)
             ON CONFLICT (user_id, day) DO UPDATE SET count = count + 1 RETURNING count`,
        )
        .bind(user_id, day)
        .first<{ count: number }>();
    return row?.count ?? 0;
}

// ---------------------------------------------------------------- delivery issues

export async function _50080_insert_issue(
    db: D1Database,
    issue: { alias_id: string; destination: string; kind: issue_kind; sender: string; subject: string; reason: string },
) {
    await db
        .prepare(
            `INSERT INTO delivery_issues (id, alias_id, kind, destination, sender, subject, reason, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(crypto.randomUUID(), issue.alias_id, issue.kind, issue.destination, issue.sender, issue.subject, issue.reason, now())
        .run();
}

/** The newest few unreported issues per inbox and kind, with each total. */
export async function _50081_unreported_issues(db: D1Database, before: number, per_kind: number) {
    const { results } = await db
        .prepare(
            `SELECT * FROM (
                SELECT i.destination, i.kind, a.address AS alias, i.sender, i.subject, i.reason,
                    i.created_at, COUNT(*) OVER (PARTITION BY i.destination, i.kind) AS total,
                    ROW_NUMBER() OVER (PARTITION BY i.destination, i.kind
                        ORDER BY i.created_at DESC, i.rowid DESC) AS n
                FROM delivery_issues i JOIN aliases a ON a.id = i.alias_id
                WHERE i.reported_at IS NULL AND i.created_at < ?
            ) WHERE n <= ? ORDER BY destination, created_at DESC`,
        )
        .bind(before, per_kind)
        .all<issue_row>();
    return results;
}

export async function _50082_mark_reported(db: D1Database, destination: string, before: number) {
    await db
        .prepare(
            "UPDATE delivery_issues SET reported_at = ? WHERE reported_at IS NULL AND created_at < ? AND destination = ?",
        )
        .bind(now(), before, destination)
        .run();
}

// ---------------------------------------------------------------- users

export async function _50090_list_users(db: D1Database) {
    const { results } = await db
        .prepare("SELECT id, name, email, email_verified, role, banned, created_at FROM user ORDER BY created_at")
        .all<user_row>();
    return results;
}

export function _50091_find_user(db: D1Database, id: string) {
    return db
        .prepare("SELECT id, name, email, email_verified, role, banned, created_at FROM user WHERE id = ?")
        .bind(id)
        .first<user_row>();
}

export async function _50092_find_user_by_email(db: D1Database, email: string) {
    return db.prepare("SELECT id FROM user WHERE email = ?").bind(email).first<{ id: string }>();
}

export async function _50093_update_user(db: D1Database, id: string, changes: { role?: string; banned?: boolean }) {
    const t = new Date().toISOString();
    if (changes.role !== undefined) {
        await db.prepare("UPDATE user SET role = ?, updated_at = ? WHERE id = ?").bind(changes.role, t, id).run();
    }
    if (changes.banned !== undefined) {
        await db.prepare("UPDATE user SET banned = ?, updated_at = ? WHERE id = ?").bind(changes.banned ? 1 : 0, t, id).run();
    }
}

export async function _50094_delete_sessions(db: D1Database, user_id: string) {
    await db.prepare("DELETE FROM session WHERE user_id = ?").bind(user_id).run();
}

export async function _50095_delete_session_token(db: D1Database, token: string) {
    await db.prepare("DELETE FROM session WHERE token = ?").bind(token).run();
}

// ---------------------------------------------------------------- API keys

const KEY_FULL = `
    SELECT k.*, d.email AS destination_email, d.verified_at AS destination_verified_at,
        m.name AS domain_name, u.role AS user_role, u.banned AS user_banned
    FROM api_keys k
    JOIN destinations d ON d.id = k.destination_id
    LEFT JOIN domains m ON m.id = k.domain_id
    LEFT JOIN user u ON u.id = k.user_id`;

export async function _50100_list_api_keys(db: D1Database, owner: string | null) {
    const { results } = await db
        .prepare(`${KEY_FULL} WHERE k.user_id IS ? ORDER BY k.created_at, k.rowid`)
        .bind(owner)
        .all<api_key_row>();
    return results;
}

export function _50101_find_api_key(db: D1Database, id: string) {
    return db.prepare(`${KEY_FULL} WHERE k.id = ?`).bind(id).first<api_key_row>();
}

export function _50102_find_api_key_by_hash(db: D1Database, hash: string) {
    return db.prepare(`${KEY_FULL} WHERE k.key_hash = ?`).bind(hash).first<api_key_row>();
}

/** Inserts a key while the owner has fewer than `max`; false at the limit. */
export async function _50103_insert_api_key(
    db: D1Database,
    key: {
        id: string;
        owner: string | null;
        name: string;
        key_hash: string;
        start: string;
        destination_id: string;
        domain_id: string | null;
        format: key_format;
    },
    max: number,
) {
    const result = await db
        .prepare(
            `INSERT INTO api_keys (id, user_id, name, key_hash, start, destination_id, domain_id, format, created_at)
             SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
             WHERE (SELECT count(*) FROM api_keys WHERE user_id IS ?) < ?`,
        )
        .bind(
            key.id,
            key.owner,
            key.name,
            key.key_hash,
            key.start,
            key.destination_id,
            key.domain_id,
            JSON.stringify(key.format),
            now(),
            key.owner,
            max,
        )
        .run();
    return result.meta.changes > 0;
}

export async function _50104_delete_api_key(db: D1Database, owner: string | null, id: string) {
    const row = await db.prepare(`DELETE FROM api_keys WHERE id = ? AND ${OWNER} RETURNING id`).bind(id, owner).first();
    return !!row;
}

export async function _50105_touch_api_key(db: D1Database, id: string) {
    await db.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(now(), id).run();
}

// ---------------------------------------------------------------- housekeeping

/** Daily cleanup of rows that only matter for a while. */
export async function _50110_cleanup(db: D1Database, at: Date, issue_retention_days: number) {
    const t = _30110_seconds(at);
    const day = 24 * 60 * 60;
    const iso = at.toISOString();
    const yesterday_iso = new Date(at.getTime() - day * 1000).toISOString();
    const yesterday_ms = at.getTime() - day * 1000;
    await db.batch([
        db.prepare("DELETE FROM verification WHERE expires_at < ?").bind(iso),
        db.prepare("DELETE FROM session WHERE expires_at < ?").bind(iso),
        db.prepare("DELETE FROM rate_limit WHERE last_request < ?").bind(yesterday_ms),
        db.prepare("DELETE FROM user WHERE email_verified = 0 AND created_at < ?").bind(yesterday_iso),
        db.prepare("DELETE FROM verification_mails WHERE created_at < ?").bind(t - day),
        db.prepare("DELETE FROM message_ids WHERE created_at < ?").bind(t - 365 * day),
        db.prepare("DELETE FROM delivery_issues WHERE created_at < ?").bind(t - issue_retention_days * day),
        db.prepare("DELETE FROM send_usage WHERE day < ?").bind(yesterday_iso.slice(0, 10)),
    ]);
}
